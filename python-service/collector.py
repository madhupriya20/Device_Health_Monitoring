"""Real-time device telemetry collector built on psutil.

Persistent previous disk/network/busy_time counters and monotonic timestamps
are kept between polls so each ``collect()`` computes real per-second deltas.
Missing sensors are reported as null plus an entry in ``unavailable_sensors``;
no sensor value is ever fabricated.
"""

from __future__ import annotations

import math
import platform
import socket
import threading
import time
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import psutil

from processing import clean_number, compute_engineered_features

GB = 1024.0 * 1024.0 * 1024.0

# Preferred temperature chip/label keywords, in priority order.
TEMP_SOURCE_KEYWORDS = (
    "coretemp", "k10temp", "zenpower", "tctl", "tdie", "cpu", "package",
    "acpitz", "system", "core", "thermal",
)


def _utc_iso(timestamp: Optional[float] = None) -> str:
    if timestamp is None:
        return datetime.now(timezone.utc).isoformat()
    return datetime.fromtimestamp(timestamp, tz=timezone.utc).isoformat()


class DeviceCollector:
    """Collects a contract-compliant ``Reading`` from the local machine."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        # First psutil cpu_percent(interval=None) call always returns 0.0;
        # seed the internal per-CPU counters now so subsequent polls are real.
        try:
            psutil.cpu_percent(interval=None, percpu=True)
        except (OSError, RuntimeError, AttributeError):
            pass
        self._prev_disk: Optional[Any] = None
        self._prev_disk_ts: Optional[float] = None
        self._prev_net: Optional[Any] = None
        self._prev_net_ts: Optional[float] = None
        # Incremental process sampler: on hosts where opening every process
        # handle is slow (e.g. Windows with endpoint protection), a bounded
        # rotating slice is refreshed each poll while a cached shortlist of
        # top consumers is kept hot. All values come from real psutil handles.
        self._proc_handles: Dict[int, Any] = {}
        self._proc_cache: Dict[int, Dict[str, Any]] = {}
        self._proc_cursor: int = 0

    # ------------------------------------------------------------------ helpers
    @staticmethod
    def _measure(
        value: Any, minimum: float = 0.0, maximum: Optional[float] = None,
        digits: int = 2,
    ) -> Optional[float]:
        return clean_number(value, minimum, maximum, digits)

    @staticmethod
    def _safe(callable_obj, *args, **kwargs) -> Tuple[Any, Optional[str]]:
        """Call a psutil accessor, returning (result, error_name) safely."""
        try:
            return callable_obj(*args, **kwargs), None
        except (
            psutil.AccessDenied, psutil.NoSuchProcess, psutil.ZombieProcess,
            NotImplementedError, OSError, RuntimeError, ValueError, AttributeError,
        ) as exc:
            return None, type(exc).__name__

    @classmethod
    def _safe_psutil(cls, name: str, *args, **kwargs) -> Tuple[Any, Optional[str]]:
        """Look up and invoke a psutil function even when absent on this platform."""
        func = getattr(psutil, name, None)
        if func is None:
            return None, "AttributeError"
        return cls._safe(func, *args, **kwargs)

    def _delta_rate(
        self,
        current: Any,
        previous: Any,
        elapsed: float,
        fields: Tuple[str, ...],
        max_bps: float = 1e11,
    ) -> Dict[str, Optional[float]]:
        """Compute bytes/sec rates for ``fields``, invalidating on counter reset."""
        result: Dict[str, Optional[float]] = {field: None for field in fields}
        if current is None or previous is None or elapsed <= 0.001:
            return result
        for field in fields:
            now = getattr(current, field, None)
            before = getattr(previous, field, None)
            now_num = clean_number(now, 0.0)
            before_num = clean_number(before, 0.0)
            if now_num is None or before_num is None or now_num < before_num:
                return {field: None for field in fields}
            result[field] = self._measure((now_num - before_num) / elapsed, 0.0, max_bps)
        return result

    def _disk_metrics(self, unavailable: List[str]) -> Dict[str, Optional[float]]:
        now = time.monotonic()
        counters, error = self._safe_psutil("disk_io_counters")
        with self._lock:
            previous = self._prev_disk
            prev_ts = self._prev_disk_ts
            self._prev_disk = counters
            self._prev_disk_ts = now

        if error:
            unavailable.append("disk_io")
        elapsed = (now - prev_ts) if prev_ts is not None else 0.0
        rates = self._delta_rate(counters, previous, elapsed, ("read_bytes", "write_bytes"))
        out: Dict[str, Optional[float]] = {
            "disk_read_bps": rates["read_bytes"],
            "disk_write_bps": rates["write_bytes"],
            "disk_activity": None,
        }

        busy_now = clean_number(getattr(counters, "busy_time", None), 0.0) if counters else None
        busy_prev = clean_number(getattr(previous, "busy_time", None), 0.0) if previous else None
        if busy_now is None:
            if not error:
                unavailable.append("disk_activity")
        elif busy_now is not None and busy_prev is not None and elapsed > 0.001:
            if busy_now >= busy_prev:
                # psutil busy_time is in milliseconds on Windows/Linux:
                # delta_ms / (elapsed_s * 1000) * 100 = delta_ms / (elapsed_s * 10)
                out["disk_activity"] = self._measure(
                    (busy_now - busy_prev) / (elapsed * 10.0), 0.0, 100.0
                )
            # A decrease signals a counter reset; leave disk_activity as null.
        return out

    def _network_metrics(self, unavailable: List[str]) -> Dict[str, Any]:
        now = time.monotonic()
        counters, error = self._safe_psutil("net_io_counters")
        with self._lock:
            previous = self._prev_net
            prev_ts = self._prev_net_ts
            self._prev_net = counters
            self._prev_net_ts = now

        if error:
            unavailable.append("network_io")
        elapsed = (now - prev_ts) if prev_ts is not None else 0.0
        rates = self._delta_rate(counters, previous, elapsed, ("bytes_sent", "bytes_recv"))

        # Cheap interface-based connectivity check (no blocking network I/O).
        connected: Optional[bool] = None
        addrs, addr_err = self._safe_psutil("net_if_addrs")
        stats, stats_err = self._safe_psutil("net_if_stats")
        if addr_err or stats_err:
            unavailable.append("network_connectivity")
        elif isinstance(addrs, dict) and isinstance(stats, dict):
            connected = False
            for iface, entries in addrs.items():
                info = stats.get(iface)
                if info is None or not getattr(info, "isup", False):
                    continue
                for entry in entries:
                    if entry.family != socket.AF_INET:
                        continue
                    ip = getattr(entry, "address", "") or ""
                    if ip and not ip.startswith("127."):
                        connected = True
                        break
                if connected:
                    break

        return {
            "net_upload_bps": rates["bytes_sent"],
            "net_download_bps": rates["bytes_recv"],
            "network_connected": connected,
        }

    @staticmethod
    def _temperature(unavailable: List[str]) -> Tuple[Optional[float], Optional[str]]:
        sensors, error = DeviceCollector._safe_psutil("sensors_temperatures")
        if error or not isinstance(sensors, dict):
            unavailable.append("temperature")
            return None, None

        candidates: List[Tuple[int, str, str, float]] = []
        for source, entries in sensors.items():
            if not entries:
                continue
            source_l = str(source).lower()
            for entry in entries:
                current = clean_number(getattr(entry, "current", None), -50.0, 150.0, 2)
                if current is None or current <= 0:
                    continue
                label = str(getattr(entry, "label", "") or "").strip()
                haystack = source_l + " " + label.lower()
                rank = next(
                    (idx for idx, kw in enumerate(TEMP_SOURCE_KEYWORDS) if kw in haystack),
                    len(TEMP_SOURCE_KEYWORDS),
                )
                candidates.append((rank, str(source), label, current))
        if not candidates:
            unavailable.append("temperature")
            return None, None
        candidates.sort(key=lambda item: (item[0], item[1], item[2]))
        _, source, label, value = candidates[0]
        return value, (f"{source} / {label}" if label else source)

    @staticmethod
    def _battery_health(unavailable: List[str], battery_available: bool) -> Optional[float]:
        """Read design/full capacity on Linux when exposed; otherwise null."""
        if not battery_available:
            return None
        if platform.system() != "Linux":
            # Windows/macOS do not expose design vs full charge capacity via psutil.
            unavailable.append("battery_health")
            return None
        try:
            import glob
            import os

            for base in glob.glob("/sys/class/power_supply/BAT*"):
                for full_name, design_name in (
                    ("energy_full", "energy_full_design"),
                    ("charge_full", "charge_full_design"),
                ):
                    full_path = os.path.join(base, full_name)
                    design_path = os.path.join(base, design_name)
                    if not (os.path.exists(full_path) and os.path.exists(design_path)):
                        continue
                    with open(full_path, "r", encoding="utf-8") as handle:
                        full = float(handle.read().strip())
                    with open(design_path, "r", encoding="utf-8") as handle:
                        design = float(handle.read().strip())
                    if design > 0 and math.isfinite(full) and math.isfinite(design):
                        return clean_number(full / design * 100.0, 0.0, 100.0, 2)
        except (OSError, ValueError, TypeError, ImportError):
            pass
        unavailable.append("battery_health")
        return None

    @staticmethod
    def _battery(unavailable: List[str]) -> Dict[str, Any]:
        battery, error = DeviceCollector._safe_psutil("sensors_battery")
        if error or battery is None:
            unavailable.append("battery")
            return {
                "battery_percent": None,
                "battery_charging": None,
                "battery_plugged": None,
                "battery_health": None,
                "battery_available": False,
            }

        plugged = getattr(battery, "power_plugged", None)
        plugged_bool = bool(plugged) if plugged is not None else None
        secsleft = getattr(battery, "secsleft", None)
        charging: Optional[bool] = None
        if plugged_bool is False:
            charging = False
        elif plugged_bool is True:
            unlimited = getattr(psutil, "POWER_TIME_UNLIMITED", -2)
            unknown = getattr(psutil, "POWER_TIME_UNKNOWN", -1)
            if secsleft is not None and secsleft not in (unlimited, unknown) and secsleft > 0:
                charging = True
            elif secsleft == unlimited:
                charging = False

        health = DeviceCollector._battery_health(unavailable, True)
        return {
            "battery_percent": DeviceCollector._measure(battery.percent, 0.0, 100.0),
            "battery_charging": charging,
            "battery_plugged": plugged_bool,
            "battery_health": health,
            "battery_available": True,
        }

    @staticmethod
    def _primary_disk_path() -> str:
        return "C:" if platform.system() == "Windows" else "/"

    def get_processes(self, limit: int = 10, budget: int = 8) -> List[Dict[str, Any]]:
        """Return up to ``limit`` top processes by combined CPU + memory %.

        ``psutil.pids()`` is cheap, but opening a handle for every process can
        take >10 s on some Windows hosts. Instead, a bounded rotating slice of
        ``budget`` PIDs is refreshed each poll, while cached top consumers stay
        hot. Persistent ``psutil.Process`` objects keep per-process CPU deltas
        accurate between polls. Every reported value is a real psutil reading.
        """
        cap = max(1, min(int(limit), 100))
        sample_budget = max(4, min(int(budget), 40))
        try:
            # PID 0 (System Idle Process on Windows) reports idle capacity as
            # ~100% CPU; it is not a resource-consuming application.
            pids = sorted(int(p) for p in psutil.pids() if int(p) != 0)
        except (psutil.AccessDenied, OSError, RuntimeError):
            return []
        if not pids:
            return []

        def rank(entry: Dict[str, Any]) -> float:
            return (entry.get("cpu_percent") or 0.0) + (entry.get("memory_percent") or 0.0)

        alive = set(pids)
        for pid in list(self._proc_cache):
            if pid not in alive:
                self._proc_cache.pop(pid, None)
                self._proc_handles.pop(pid, None)

        priority = [
            entry["pid"]
            for entry in sorted(self._proc_cache.values(), key=rank, reverse=True)[:cap]
            if entry["pid"] in alive
        ]
        priority_set = set(priority)
        if not priority:
            # First poll: spread initial samples across the PID space.
            step = max(1, len(pids) // sample_budget)
            rotation = [
                pids[(self._proc_cursor + i * step) % len(pids)]
                for i in range(min(sample_budget, len(pids)))
            ]
        else:
            others = [p for p in pids if p not in priority_set]
            rotation = (
                [others[(self._proc_cursor + i) % len(others)] for i in range(min(sample_budget, len(others)))]
                if others else []
            )
        targets = list(dict.fromkeys(priority + rotation))
        self._proc_cursor = (self._proc_cursor + len(rotation)) % len(pids)

        try:
            total_mem = float(psutil.virtual_memory().total)
        except (OSError, RuntimeError):
            total_mem = 0.0

        for pid in targets:
            try:
                proc = self._proc_handles.get(pid)
                if proc is None:
                    proc = psutil.Process(pid)
                    self._proc_handles[pid] = proc
                cpu = self._measure(proc.cpu_percent(interval=None), 0.0, 100.0)
                rss = proc.memory_info().rss
                mem = self._measure(rss / total_mem * 100.0, 0.0, 100.0) if total_mem > 0 else None
                self._proc_cache[pid] = {
                    "pid": pid,
                    "name": str(proc.name() or "Unknown"),
                    "cpu_percent": cpu,
                    "memory_percent": mem,
                    "memory_mb": self._measure(rss / (1024.0 * 1024.0), 0.0, 1e7),
                }
            except (
                psutil.AccessDenied, psutil.NoSuchProcess, psutil.ZombieProcess,
                OSError, ValueError, TypeError, RuntimeError,
            ):
                self._proc_cache.pop(pid, None)
                self._proc_handles.pop(pid, None)

        return sorted(self._proc_cache.values(), key=rank, reverse=True)[:cap]

    def _cpu_metrics(self, unavailable: List[str]) -> Dict[str, Optional[float]]:
        per_cpu, error = self._safe_psutil(
            "cpu_percent", interval=None, percpu=True
        )
        if error:
            unavailable.append("cpu_usage")
            cpu_usage = None
        elif isinstance(per_cpu, (list, tuple)) and per_cpu:
            cpu_usage = self._measure(sum(per_cpu) / len(per_cpu), 0.0, 100.0)
        else:
            cpu_usage = None

        cores = clean_number(psutil.cpu_count(logical=True), 1.0, 4096.0, 0)
        freq_obj, freq_err = self._safe_psutil("cpu_freq")
        freq = None
        if freq_err or freq_obj is None:
            unavailable.append("cpu_frequency")
        else:
            freq = self._measure(getattr(freq_obj, "current", None), 0.0, 100000.0)
            if freq is None or freq <= 0:
                unavailable.append("cpu_frequency")
                freq = None
        return {
            "cpu_usage": cpu_usage,
            "cpu_cores": int(cores) if cores is not None else None,
            "cpu_frequency_mhz": freq,
        }

    @staticmethod
    def _ram_metrics() -> Dict[str, Optional[float]]:
        memory, error = DeviceCollector._safe_psutil("virtual_memory")
        if error or memory is None:
            return {
                "ram_usage": None, "ram_used_gb": None,
                "ram_total_gb": None, "ram_available_gb": None,
            }
        total = clean_number(memory.total, 0.0, 1e6, 2)
        total_gb = clean_number(memory.total / GB, 0.0, 1e6, 2) if total else None
        used_gb = clean_number(memory.used / GB, 0.0, total_gb or 1e6, 2)
        available_gb = clean_number(memory.available / GB, 0.0, total_gb or 1e6, 2)
        return {
            "ram_usage": DeviceCollector._measure(memory.percent, 0.0, 100.0),
            "ram_used_gb": used_gb,
            "ram_total_gb": total_gb,
            "ram_available_gb": available_gb,
        }

    @staticmethod
    def _storage_metrics(unavailable: List[str]) -> Dict[str, Optional[float]]:
        path = DeviceCollector._primary_disk_path()
        usage, error = DeviceCollector._safe_psutil("disk_usage", path)
        if error or usage is None:
            unavailable.append("storage")
            return {
                "storage_usage": None, "storage_free_gb": None, "storage_total_gb": None,
            }
        total_gb = clean_number(usage.total / GB, 0.0, 1e7, 2)
        return {
            "storage_usage": DeviceCollector._measure(usage.percent, 0.0, 100.0),
            "storage_free_gb": clean_number(usage.free / GB, 0.0, total_gb or 1e7, 2),
            "storage_total_gb": total_gb,
        }

    @staticmethod
    def _device_info(
        ram_total_gb: Optional[float], storage_total_gb: Optional[float],
        boot_time: Optional[float],
    ) -> Dict[str, Any]:
        return {
            "name": platform.node() or "Unknown",
            "os": platform.system() or "Unknown",
            "os_version": platform.release() or "Unknown",
            "processor": platform.processor() or platform.machine() or "Unknown",
            "architecture": platform.machine() or platform.architecture()[0] or "Unknown",
            "ram_gb": ram_total_gb,
            "storage_total_gb": storage_total_gb,
            "boot_time": _utc_iso(boot_time) if boot_time is not None else None,
        }

    def collect(self) -> Dict[str, Any]:
        """Collect one complete ``Reading`` matching docs/CONTRACT.md."""
        unavailable: List[str] = []
        now_iso = _utc_iso()

        cpu = self._cpu_metrics(unavailable)
        ram = self._ram_metrics()
        disk = self._disk_metrics(unavailable)
        storage = self._storage_metrics(unavailable)
        temperature_c, temperature_source = self._temperature(unavailable)
        battery = self._battery(unavailable)
        network = self._network_metrics(unavailable)

        boot_time, boot_err = self._safe_psutil("boot_time")
        boot_ts = clean_number(boot_time, 0.0, None) if not boot_err else None
        uptime = clean_number(time.time() - boot_ts, 0.0, 1e9, 1) if boot_ts else None

        try:
            process_count = int(clean_number(len(psutil.pids()), 0.0, 1e6, 0) or 0)
        except (OSError, RuntimeError, psutil.AccessDenied):
            process_count = 0
            unavailable.append("process_count")

        top_processes = self.get_processes(10)
        if top_processes:
            top_process_cpu = top_processes[0]["cpu_percent"]
            top_process_name = top_processes[0]["name"]
        else:
            top_process_cpu = None
            top_process_name = None
            unavailable.append("processes")

        reading: Dict[str, Any] = {
            "timestamp": now_iso,
            "cpu_usage": cpu["cpu_usage"],
            "cpu_cores": cpu["cpu_cores"],
            "cpu_frequency_mhz": cpu["cpu_frequency_mhz"],
            "ram_usage": ram["ram_usage"],
            "ram_used_gb": ram["ram_used_gb"],
            "ram_total_gb": ram["ram_total_gb"],
            "ram_available_gb": ram["ram_available_gb"],
            "disk_read_bps": disk["disk_read_bps"],
            "disk_write_bps": disk["disk_write_bps"],
            "disk_activity": disk["disk_activity"],
            "storage_usage": storage["storage_usage"],
            "storage_free_gb": storage["storage_free_gb"],
            "storage_total_gb": storage["storage_total_gb"],
            "temperature_c": temperature_c,
            "temperature_source": temperature_source,
            "battery_percent": battery["battery_percent"],
            "battery_charging": battery["battery_charging"],
            "battery_plugged": battery["battery_plugged"],
            "battery_health": battery["battery_health"],
            "battery_available": battery["battery_available"],
            "net_upload_bps": network["net_upload_bps"],
            "net_download_bps": network["net_download_bps"],
            "network_connected": network["network_connected"],
            "uptime_seconds": uptime,
            "process_count": process_count,
            "top_process_cpu": top_process_cpu,
            "top_process_name": top_process_name,
            "processes": top_processes,
            "device": self._device_info(
                ram["ram_total_gb"], storage["storage_total_gb"], boot_ts
            ),
            "unavailable_sensors": sorted(set(unavailable)),
        }
        reading["features"] = compute_engineered_features(reading)
        return reading
