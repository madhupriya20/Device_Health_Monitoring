"""Validation, cleaning, imputation and feature engineering helpers.

All feature formulas here are the single source of truth shared by
``collector.py`` (live engineered ``features``) and ``ml.py`` (model inputs).
Only standard library + numpy/pandas/sklearn are used.
"""

from __future__ import annotations

import json
import math
from datetime import date, datetime
from typing import Any, Dict, Iterable, List, Optional, Tuple

import numpy as np
import pandas as pd
from sklearn.impute import SimpleImputer

RISK_LABELS: List[str] = ["Low", "Medium", "High"]

# Raw numeric readings + engineered features consumed by all ML pipelines.
# Timestamps, strings, booleans and nested objects are intentionally excluded.
RAW_NUMERIC_COLUMNS: List[str] = [
    "cpu_usage",
    "cpu_cores",
    "cpu_frequency_mhz",
    "ram_usage",
    "ram_used_gb",
    "ram_total_gb",
    "ram_available_gb",
    "disk_read_bps",
    "disk_write_bps",
    "disk_activity",
    "storage_usage",
    "storage_free_gb",
    "storage_total_gb",
    "temperature_c",
    "battery_percent",
    "battery_health",
    "net_upload_bps",
    "net_download_bps",
    "uptime_seconds",
    "process_count",
    "top_process_cpu",
]

ENGINEERED_FEATURE_COLUMNS: List[str] = [
    "cpu_ram_interaction",
    "memory_pressure",
    "storage_free_pct",
    "disk_throughput_mbps",
    "net_total_mbps",
    "thermal_load",
    "process_pressure",
    "cpu_squared",
    "cpu_ram_mean",
    "disk_net_total_mbps",
    "resource_load_index",
    "thermal_headroom",
    "battery_risk",
]

FEATURE_COLUMNS: List[str] = RAW_NUMERIC_COLUMNS + ENGINEERED_FEATURE_COLUMNS

MB = 1024.0 * 1024.0


def clean_number(
    value: Any,
    minimum: Optional[float] = None,
    maximum: Optional[float] = None,
    digits: Optional[int] = None,
) -> Optional[float]:
    """Return a finite float within sane bounds, or None for invalid input."""
    if value is None or isinstance(value, (bool, np.bool_)):
        return None
    if isinstance(value, (dict, list, tuple, set)):
        return None
    try:
        number = float(value)
    except (TypeError, ValueError, OverflowError):
        return None
    if not math.isfinite(number):
        return None
    if minimum is not None and number < minimum:
        number = float(minimum)
    if maximum is not None and number > maximum:
        number = float(maximum)
    if digits is not None:
        number = round(number, digits)
    return number


def _clean_scalar(value: Any) -> Any:
    """Convert numpy/pandas/datetime scalars into JSON-safe Python values."""
    if value is None:
        return None
    if isinstance(value, (bool, int)):
        return value
    if isinstance(value, float):
        return value if math.isfinite(value) else None
    if isinstance(value, np.bool_):
        return bool(value)
    if isinstance(value, np.integer):
        return int(value)
    if isinstance(value, np.floating):
        number = float(value)
        return number if math.isfinite(number) else None
    if isinstance(value, np.ndarray):
        return _clean(value.tolist())
    if isinstance(value, (pd.Timestamp, datetime, date)):
        return value.isoformat()
    try:
        if pd.isna(value):
            return None
    except (TypeError, ValueError):
        pass
    if isinstance(value, str):
        return value
    if isinstance(value, dict):
        return _clean(value)
    if isinstance(value, (list, tuple)):
        return [_clean(item) for item in value]
    return str(value)


def _clean(value: Any) -> Any:
    """Recursively make arbitrary objects (including numpy) JSON-serializable."""
    if isinstance(value, dict):
        return {str(key): _clean_scalar(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return [_clean_scalar(item) for item in value]
    return _clean_scalar(value)


def compute_engineered_features(row: Dict[str, Any]) -> Dict[str, Optional[float]]:
    """Compute engineered features from a flat reading dict.

    Missing/null inputs always produce null-derived features; imputation happens
    inside the sklearn pipelines, never by fabricating sensor values.
    """
    def num(key: str) -> Optional[float]:
        return clean_number(row.get(key))

    cpu = num("cpu_usage")
    ram = num("ram_usage")
    ram_used = num("ram_used_gb")
    ram_total = num("ram_total_gb")
    read_bps = num("disk_read_bps")
    write_bps = num("disk_write_bps")
    storage_usage = num("storage_usage")
    storage_free = num("storage_free_gb")
    storage_total = num("storage_total_gb")
    temperature = num("temperature_c")
    battery = num("battery_percent")
    up_bps = num("net_upload_bps")
    down_bps = num("net_download_bps")
    process_count = num("process_count")
    top_cpu = num("top_process_cpu")

    features: Dict[str, Optional[float]] = {}

    features["cpu_ram_interaction"] = (
        clean_number(cpu * ram / 100.0, 0.0, 100.0, 4)
        if cpu is not None and ram is not None else None
    )

    features["memory_pressure"] = (
        clean_number((ram / 100.0) * (ram_used / ram_total), 0.0, 1.5, 4)
        if ram is not None and ram_used is not None and ram_total and ram_total > 0 else None
    )

    if storage_usage is not None:
        features["storage_free_pct"] = clean_number(100.0 - storage_usage, 0.0, 100.0, 4)
    elif storage_free is not None and storage_total and storage_total > 0:
        features["storage_free_pct"] = clean_number(
            storage_free / storage_total * 100.0, 0.0, 100.0, 4
        )
    else:
        features["storage_free_pct"] = None

    features["disk_throughput_mbps"] = (
        clean_number((read_bps + write_bps) / MB, 0.0, 1e6, 4)
        if read_bps is not None and write_bps is not None else None
    )

    features["net_total_mbps"] = (
        clean_number((up_bps + down_bps) / MB, 0.0, 1e6, 4)
        if up_bps is not None and down_bps is not None else None
    )

    features["thermal_load"] = (
        clean_number((temperature / 100.0) * (cpu / 100.0), 0.0, 2.0, 4)
        if temperature is not None and cpu is not None else None
    )

    features["process_pressure"] = (
        clean_number((process_count / 100.0) * (1.0 + top_cpu / 100.0), 0.0, 100.0, 4)
        if process_count is not None and top_cpu is not None else None
    )

    features["cpu_squared"] = (
        clean_number((cpu / 100.0) ** 2, 0.0, 1.0, 4) if cpu is not None else None
    )

    features["cpu_ram_mean"] = (
        clean_number((cpu + ram) / 2.0, 0.0, 100.0, 4)
        if cpu is not None and ram is not None else None
    )

    disk_tp = features["disk_throughput_mbps"]
    net_tp = features["net_total_mbps"]
    features["disk_net_total_mbps"] = (
        clean_number(disk_tp + net_tp, 0.0, 2e6, 4)
        if disk_tp is not None and net_tp is not None else None
    )

    features["resource_load_index"] = (
        clean_number((cpu + ram + storage_usage) / 3.0, 0.0, 100.0, 4)
        if cpu is not None and ram is not None and storage_usage is not None else None
    )

    features["thermal_headroom"] = (
        clean_number(100.0 - temperature, -50.0, 100.0, 4)
        if temperature is not None else None
    )

    features["battery_risk"] = (
        clean_number(100.0 - battery, 0.0, 100.0, 4) if battery is not None else None
    )

    return features


def _numeric_series(df: pd.DataFrame, column: str) -> pd.Series:
    if column not in df.columns:
        return pd.Series(np.nan, index=df.index, dtype="float64")
    return pd.to_numeric(df[column], errors="coerce").replace([np.inf, -np.inf], np.nan)


def add_derived_features(df: pd.DataFrame) -> pd.DataFrame:
    """Pandas vectorized equivalent of ``compute_engineered_features``."""
    out = df.copy()
    for col in RAW_NUMERIC_COLUMNS:
        out[col] = _numeric_series(out, col)

    cpu = out["cpu_usage"]
    ram = out["ram_usage"]
    ram_used = out["ram_used_gb"]
    ram_total = out["ram_total_gb"].where(out["ram_total_gb"] > 0)
    read_bps = out["disk_read_bps"]
    write_bps = out["disk_write_bps"]
    storage_usage = out["storage_usage"]
    storage_free = out["storage_free_gb"]
    storage_total = out["storage_total_gb"].where(out["storage_total_gb"] > 0)
    temperature = out["temperature_c"]
    battery = out["battery_percent"]
    up_bps = out["net_upload_bps"]
    down_bps = out["net_download_bps"]
    process_count = out["process_count"]
    top_cpu = out["top_process_cpu"]

    out["cpu_ram_interaction"] = (cpu * ram / 100.0).clip(0.0, 100.0)
    out["memory_pressure"] = ((ram / 100.0) * (ram_used / ram_total)).clip(0.0, 1.5)
    out["storage_free_pct"] = (100.0 - storage_usage).clip(0.0, 100.0).fillna(
        (storage_free / storage_total * 100.0).clip(0.0, 100.0)
    )
    out["disk_throughput_mbps"] = ((read_bps + write_bps) / MB).clip(0.0, 1e6)
    out["net_total_mbps"] = ((up_bps + down_bps) / MB).clip(0.0, 1e6)
    out["thermal_load"] = ((temperature / 100.0) * (cpu / 100.0)).clip(0.0, 2.0)
    out["process_pressure"] = (
        (process_count / 100.0) * (1.0 + top_cpu / 100.0)
    ).clip(0.0, 100.0)
    out["cpu_squared"] = ((cpu / 100.0) ** 2).clip(0.0, 1.0)
    out["cpu_ram_mean"] = ((cpu + ram) / 2.0).clip(0.0, 100.0)
    out["disk_net_total_mbps"] = (
        out["disk_throughput_mbps"] + out["net_total_mbps"]
    ).clip(0.0, 2e6)
    out["resource_load_index"] = ((cpu + ram + storage_usage) / 3.0).clip(0.0, 100.0)
    out["thermal_headroom"] = (100.0 - temperature).clip(-50.0, 100.0)
    out["battery_risk"] = (100.0 - battery).clip(0.0, 100.0)

    for col in ENGINEERED_FEATURE_COLUMNS:
        out[col] = out[col].replace([np.inf, -np.inf], np.nan).astype("float64")
    return out[FEATURE_COLUMNS]


def normalize_row(row: Dict[str, Any]) -> Dict[str, Any]:
    """Flatten a Reading or stored flat row into a single numeric-friendly dict."""
    flat = dict(row)
    nested = flat.pop("features", None)
    if isinstance(nested, str):
        try:
            nested = json.loads(nested)
        except (ValueError, TypeError):
            nested = None
    if isinstance(nested, dict):
        for key, value in nested.items():
            if key not in flat or flat[key] is None:
                flat[key] = value
    return flat


def build_dataframe(
    rows: Iterable[Dict[str, Any]], include_labels: bool = False
) -> pd.DataFrame:
    """Build a cleaned, validated DataFrame with all FEATURE_COLUMNS present."""
    normalized = [
        normalize_row(row) for row in rows if isinstance(row, dict)
    ]
    if not normalized:
        frame = pd.DataFrame(columns=FEATURE_COLUMNS + (["risk_label"] if include_labels else []))
        for col in FEATURE_COLUMNS:
            frame[col] = pd.Series(dtype="float64")
        return frame

    frame = pd.DataFrame(normalized)
    engineered = add_derived_features(frame)
    for col in FEATURE_COLUMNS:
        frame[col] = engineered[col]
    if include_labels:
        if "risk_label" not in frame.columns:
            frame["risk_label"] = None
        frame["risk_label"] = frame["risk_label"].where(frame["risk_label"].notna(), None)
        return frame[FEATURE_COLUMNS + ["risk_label"]]
    return frame[FEATURE_COLUMNS]


def extract_feature_matrix(rows: Iterable[Dict[str, Any]]) -> np.ndarray:
    """Return a float numpy matrix (NaN for missing) for sklearn pipelines."""
    frame = build_dataframe(rows)
    return frame.to_numpy(dtype="float64")


def is_valid_training_row(row: Any) -> bool:
    """A valid training row is a dict with a known risk_label and real numeric signal."""
    if not isinstance(row, dict):
        return False
    label = row.get("risk_label")
    if not isinstance(label, str) or label.strip().title() not in RISK_LABELS:
        return False
    flat = normalize_row(row)
    return any(clean_number(flat.get(col)) is not None for col in FEATURE_COLUMNS)


def prepare_training_rows(rows: Any) -> Tuple[List[Dict[str, Any]], List[str]]:
    """Validate and normalize labeled rows; return (rows, labels)."""
    if not isinstance(rows, (list, tuple)):
        raise ValueError("Training rows must be a JSON array of reading objects.")
    valid: List[Dict[str, Any]] = []
    labels: List[str] = []
    for row in rows:
        if not is_valid_training_row(row):
            continue
        flat = normalize_row(row)
        flat["risk_label"] = str(row["risk_label"]).strip().title()
        valid.append(flat)
        labels.append(flat["risk_label"])
    return valid, labels


def impute_features(
    frame: pd.DataFrame, imputer: Optional[SimpleImputer] = None
) -> Tuple[np.ndarray, SimpleImputer]:
    """Median-impute a feature DataFrame (missing values only inside pipelines)."""
    matrix = frame[FEATURE_COLUMNS].to_numpy(dtype="float64")
    if imputer is None:
        imputer = SimpleImputer(strategy="median")
        return imputer.fit_transform(matrix), imputer
    return imputer.transform(matrix), imputer
