"""Internal HTTP API for the Device Health Prognostics Python service.

Run with:
    C:\\ProgramData\\anaconda3\\python.exe python-service/service.py

Endpoints (see docs/CONTRACT.md):
    GET  /health
    GET  /collect
    GET  /processes?limit=10
    POST /analyze
    POST /train
"""

from __future__ import annotations

import json
import os
import platform
import signal
import sys
import threading
import traceback
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Dict, List
from urllib.parse import parse_qs, urlsplit

import pandas as pd
import psutil
import sklearn

from collector import DeviceCollector
from ml import InsufficientDataError, MLManager
from processing import _clean

HOST = "127.0.0.1"
PORT = int(os.environ.get("PYTHON_PORT", "8001"))
MAX_BODY_BYTES = 10 * 1024 * 1024  # 10 MB, enough for thousands of stored rows
REQUEST_TIMEOUT_SECONDS = 30

COLLECTOR = DeviceCollector()
ML = MLManager()


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _log(message: str) -> None:
    print(f"[{_utc_now()}] {message}", flush=True)


class ServiceHandler(BaseHTTPRequestHandler):
    server_version = "DeviceHealthPython/1.0"
    protocol_version = "HTTP/1.1"

    def setup(self) -> None:
        super().setup()
        self.connection.settimeout(REQUEST_TIMEOUT_SECONDS)

    def log_message(self, format: str, *args: Any) -> None:
        _log(f"{self.address_string()} - {format % args}")

    def _send_json(self, status: int, payload: Any) -> None:
        body = json.dumps(_clean(payload), allow_nan=False, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def _error(self, status: int, message: str, **extra: Any) -> None:
        payload: Dict[str, Any] = {"error": message}
        payload.update(extra)
        self._send_json(status, payload)

    def _read_json_body(self) -> Dict[str, Any]:
        raw_length = self.headers.get("Content-Length")
        if raw_length is None:
            return {}
        try:
            length = int(raw_length)
        except ValueError:
            raise ValueError("Invalid Content-Length header.")
        if length < 0:
            raise ValueError("Invalid Content-Length header.")
        if length > MAX_BODY_BYTES:
            raise OverflowError(
                f"Request body exceeds the {MAX_BODY_BYTES} byte limit."
            )
        raw = self.rfile.read(length) if length else b""
        if not raw:
            return {}
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, ValueError) as exc:
            raise ValueError(f"Invalid JSON body: {exc}")
        if not isinstance(parsed, dict):
            raise ValueError("Request body must be a JSON object.")
        return parsed

    def _route(self) -> str:
        path = urlsplit(self.path).path
        return "/" if path in ("", "/") else path.rstrip("/")

    def _query(self) -> Dict[str, List[str]]:
        return parse_qs(urlsplit(self.path).query, keep_blank_values=True)

    def do_GET(self) -> None:
        route = self._route()
        try:
            if route == "/health":
                payload: Dict[str, Any] = {
                    "status": "ok",
                    "python_version": platform.python_version(),
                    "packages": {
                        "psutil": getattr(psutil, "__version__", "unknown"),
                        "pandas": getattr(pd, "__version__", "unknown"),
                        "sklearn": getattr(sklearn, "__version__", "unknown"),
                    },
                }
                payload.update(ML.status())
                self._send_json(200, payload)
            elif route == "/collect":
                try:
                    self._send_json(200, COLLECTOR.collect())
                except Exception as exc:  # noqa: BLE001
                    _log(f"Collection failed: {exc}\n{traceback.format_exc()}")
                    self._error(503, f"Collection failed: {exc}")
            elif route == "/processes":
                params = self._query()
                raw_limit = params.get("limit", ["10"])[0]
                try:
                    limit = int(raw_limit)
                except (TypeError, ValueError):
                    self._error(400, "Query parameter 'limit' must be an integer.")
                    return
                if limit < 1 or limit > 100:
                    self._error(400, "Query parameter 'limit' must be between 1 and 100.")
                    return
                self._send_json(200, {
                    "timestamp": _utc_now(),
                    "processes": COLLECTOR.get_processes(limit),
                })
            else:
                self._error(404, f"Not found: {route}")
        except Exception as exc:  # noqa: BLE001
            _log(f"GET {route} error: {exc}\n{traceback.format_exc()}")
            self._error(500, f"Internal server error: {exc}")

    def do_POST(self) -> None:
        route = self._route()
        try:
            try:
                body = self._read_json_body()
            except OverflowError as exc:
                self._error(413, str(exc))
                return
            except ValueError as exc:
                self._error(400, str(exc))
                return

            if route == "/analyze":
                current = body.get("current")
                history = body.get("history", [])
                if current is None:
                    self._error(400, "Missing required field 'current'.")
                    return
                if history is None:
                    history = []
                if not isinstance(history, list):
                    self._error(400, "'history' must be an array of reading objects.")
                    return
                try:
                    self._send_json(200, ML.analyze(current, history))
                except ValueError as exc:
                    self._error(400, str(exc))
            elif route == "/train":
                rows = body.get("rows")
                contamination = body.get("contamination", 0.1)
                allow_reference = body.get("allow_reference_dataset", True)
                try:
                    self._send_json(200, ML.train(rows, contamination, allow_reference))
                except InsufficientDataError as exc:
                    self._error(
                        400, str(exc),
                        sample_count=exc.sample_count, required=exc.required,
                    )
                except ValueError as exc:
                    self._error(400, str(exc))
            else:
                self._error(404, f"Not found: {route}")
        except Exception as exc:  # noqa: BLE001
            _log(f"POST {route} error: {exc}\n{traceback.format_exc()}")
            self._error(500, f"Internal server error: {exc}")

    def _method_not_allowed(self) -> None:
        self._error(405, f"Method {self.command} is not allowed for {self._route()}")

    do_PUT = _method_not_allowed
    do_DELETE = _method_not_allowed
    do_PATCH = _method_not_allowed
    do_OPTIONS = _method_not_allowed
    do_HEAD = _method_not_allowed


def create_server(host: str = HOST, port: int = PORT) -> ThreadingHTTPServer:
    server = ThreadingHTTPServer((host, port), ServiceHandler)
    server.daemon_threads = True
    server.request_queue_size = 32
    return server


def main() -> None:
    server = create_server()
    _log(f"Python service listening on http://{HOST}:{PORT} (models: {ML.model_dir})")

    def shutdown_handler(signum: int, _frame: Any) -> None:
        _log(f"Received signal {signum}; shutting down.")
        threading.Thread(target=server.shutdown, daemon=True).start()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            signal.signal(sig, shutdown_handler)
        except (ValueError, OSError):
            pass

    try:
        server.serve_forever(poll_interval=0.2)
    finally:
        server.server_close()
        _log("Python service stopped.")


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit(0)
