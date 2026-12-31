"""Reproducible labelled reference dataset for supervised risk classification.

IMPORTANT PROVENANCE NOTE
-------------------------
This dataset is SYNTHETIC reference telemetry generated from documented
operating envelopes and the same transparent health-score penalty rule used by
the Express backend. It is NOT live device telemetry, NOT labelled hardware
failure history, and must never be presented as such.

It exists because a healthy laptop typically produces many readings in a single
risk class; supervised classifiers (Random Forest, Logistic Regression) need at
least two classes and a held-out test split to be trained and evaluated honestly.
When real collected readings span >= 2 risk classes, they are used directly and
the reference dataset is not needed.

See ``python-service/data/README.md`` for details.
"""

from __future__ import annotations

import csv
import math
import random
from pathlib import Path
from typing import Any, Dict, List

from processing import FEATURE_COLUMNS, compute_engineered_features

DATASET_PATH = Path(__file__).resolve().parent / "data" / "training_dataset.csv"
SEED = 42
ROWS = 900

# Operating envelopes: (low, high) per profile for realistic device telemetry.
PROFILES: List[Dict[str, Any]] = [
    {
        "name": "normal",
        "weight": 0.42,
        "ranges": {
            "cpu_usage": (4, 55), "ram_usage": (25, 68),
            "storage_usage": (18, 72), "temperature_c": (34, 62),
            "battery_percent": (45, 100), "battery_health": (75, 100),
            "disk_read_bps": (0.1e6, 8e6), "disk_write_bps": (0.05e6, 5e6),
            "disk_activity": (1, 45), "net_upload_bps": (0.01e6, 6e6),
            "net_download_bps": (0.05e6, 25e6), "process_count": (45, 115),
            "top_process_cpu": (2, 25), "cpu_frequency_mhz": (1400, 3400),
        },
    },
    {
        "name": "moderate_stress",
        "weight": 0.35,
        "ranges": {
            "cpu_usage": (55, 79), "ram_usage": (68, 85),
            "storage_usage": (72, 87), "temperature_c": (62, 75),
            "battery_percent": (18, 52), "battery_health": (55, 85),
            "disk_read_bps": (6e6, 45e6), "disk_write_bps": (3e6, 30e6),
            "disk_activity": (40, 80), "net_upload_bps": (4e6, 40e6),
            "net_download_bps": (15e6, 90e6), "process_count": (100, 165),
            "top_process_cpu": (20, 58), "cpu_frequency_mhz": (2400, 4200),
        },
    },
    {
        "name": "high_stress",
        "weight": 0.23,
        "ranges": {
            "cpu_usage": (78, 99), "ram_usage": (84, 98),
            "storage_usage": (85, 99), "temperature_c": (73, 96),
            "battery_percent": (2, 25), "battery_health": (30, 65),
            "disk_read_bps": (25e6, 160e6), "disk_write_bps": (15e6, 120e6),
            "disk_activity": (72, 100), "net_upload_bps": (10e6, 100e6),
            "net_download_bps": (30e6, 180e6), "process_count": (140, 270),
            "top_process_cpu": (52, 96), "cpu_frequency_mhz": (2800, 4600),
        },
    },
]

# Mirrors server/healthScore.js penalty formula (transparent rule-based labels).
PENALTY_CAPS = {
    "cpu_usage": 18.0, "ram_usage": 18.0, "storage_usage": 15.0,
    "temperature_c": 18.0, "battery_percent": 8.0, "disk_activity": 10.0,
    "process_pressure": 6.0,
}


def rule_risk_label(row: Dict[str, Any]) -> str:
    """Apply the same transparent health-score rule as Express healthScore.js."""
    penalty = 0.0
    cpu = row.get("cpu_usage")
    ram = row.get("ram_usage")
    storage = row.get("storage_usage")
    temp = row.get("temperature_c")
    battery = row.get("battery_percent")
    disk = row.get("disk_activity")
    processes = row.get("process_count")
    top_cpu = row.get("top_process_cpu")

    if cpu is not None and cpu > 60:
        penalty += min(18.0, (cpu - 60.0) / 40.0 * 18.0)
    if ram is not None and ram > 70:
        penalty += min(18.0, (ram - 70.0) / 30.0 * 18.0)
    if storage is not None and storage > 75:
        penalty += min(15.0, (storage - 75.0) / 25.0 * 15.0)
    if temp is not None and temp > 65:
        penalty += min(18.0, (temp - 65.0) / 30.0 * 18.0)
    if battery is not None and battery < 50:
        penalty += min(8.0, (50.0 - battery) / 50.0 * 8.0)
    if disk is not None and disk > 70:
        penalty += min(10.0, (disk - 70.0) / 30.0 * 10.0)
    if processes is not None and processes > 80:
        penalty += min(3.0, (processes - 80.0) / 80.0 * 3.0)
    if top_cpu is not None and top_cpu > 50:
        penalty += min(3.0, (top_cpu - 50.0) / 50.0 * 3.0)

    score = max(0.0, min(100.0, 100.0 - penalty))
    if score >= 75:
        return "Low"
    if score >= 50:
        return "Medium"
    return "High"


def generate_rows(count: int = ROWS, seed: int = SEED) -> List[Dict[str, Any]]:
    """Generate deterministic labelled rows with all FEATURE_COLUMNS present."""
    rng = random.Random(seed)
    rows: List[Dict[str, Any]] = []
    profiles = PROFILES
    weights = [p["weight"] for p in profiles]

    for _ in range(count):
        profile = rng.choices(profiles, weights=weights, k=1)[0]
        raw: Dict[str, Any] = {
            "cpu_cores": rng.choice([4, 6, 8, 12, 16]),
            "ram_total_gb": rng.choice([8.0, 16.0, 32.0]),
            "storage_total_gb": rng.choice([256.0, 512.0, 1024.0]),
            "uptime_seconds": rng.uniform(600, 20 * 86400),
        }
        for key, (low, high) in profile["ranges"].items():
            raw[key] = round(rng.uniform(low, high), 4)

        raw["ram_used_gb"] = round(raw["ram_total_gb"] * raw["ram_usage"] / 100.0, 4)
        raw["ram_available_gb"] = round(raw["ram_total_gb"] - raw["ram_used_gb"], 4)
        raw["storage_free_gb"] = round(
            raw["storage_total_gb"] * (100.0 - raw["storage_usage"]) / 100.0, 4
        )

        # Mirror real sensor unavailability on some hosts (null -> imputed by pipeline).
        if rng.random() < 0.08:
            raw["temperature_c"] = None
        if rng.random() < 0.06:
            raw["battery_percent"] = None
            raw["battery_health"] = None
        if rng.random() < 0.06:
            raw["disk_activity"] = None

        features = compute_engineered_features(raw)
        row = {**raw, **features}
        row["risk_label"] = rule_risk_label(row)
        rows.append(row)
    return rows


def ensure_dataset(path: Path = DATASET_PATH) -> Path:
    """Write the reference CSV if it does not yet exist; return its path."""
    if path.exists():
        return path
    path.parent.mkdir(parents=True, exist_ok=True)
    rows = generate_rows()
    fieldnames = list(FEATURE_COLUMNS) + ["risk_label"]
    with path.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=fieldnames)
        writer.writeheader()
        for row in rows:
            writer.writerow({
                key: ("" if row.get(key) is None else row.get(key))
                for key in fieldnames
            })
    return path


def load_reference_rows(path: Path = DATASET_PATH) -> List[Dict[str, Any]]:
    """Load reference rows with empty cells converted to None and numeric casting."""
    path = ensure_dataset(path)
    rows: List[Dict[str, Any]] = []
    with path.open("r", newline="", encoding="utf-8") as handle:
        for record in csv.DictReader(handle):
            row: Dict[str, Any] = {}
            for key, value in record.items():
                if value is None or value == "":
                    row[key] = None
                elif key == "risk_label":
                    row[key] = value
                else:
                    try:
                        number = float(value)
                        row[key] = number if math.isfinite(number) else None
                    except ValueError:
                        row[key] = None
            rows.append(row)
    return rows


if __name__ == "__main__":
    path = ensure_dataset()
    loaded = load_reference_rows(path)
    distribution: Dict[str, int] = {}
    for row in loaded:
        distribution[row["risk_label"]] = distribution.get(row["risk_label"], 0) + 1
    print(f"Reference dataset: {path} ({len(loaded)} rows, {distribution})")
