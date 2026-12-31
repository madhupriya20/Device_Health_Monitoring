"""Scikit-learn ML manager: Isolation Forest + Random Forest + Logistic Regression.

Models are trained on real readings with Express-supplied rule-derived risk
labels; when real readings lack class diversity, a documented synthetic
reference dataset with rule-derived labels is combined and its provenance is
reported explicitly. Unsupervised anomaly detection and supervised risk
classification are kept clearly separated; no future hardware failure
prediction is claimed.
"""

from __future__ import annotations

import math
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

import joblib
import numpy as np
from sklearn.ensemble import IsolationForest, RandomForestClassifier
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (
    accuracy_score, confusion_matrix, f1_score, precision_score, recall_score,
)
from sklearn.impute import SimpleImputer
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from dataset import load_reference_rows
from processing import (
    FEATURE_COLUMNS, RISK_LABELS, _clean, build_dataframe, prepare_training_rows,
)

MIN_TRAINING_ROWS = 30
DISCLAIMER = (
    "Anomaly detection and rule-derived risk classification; "
    "not future hardware failure prediction."
)
LABEL_SOURCE = "rule-derived labels from real collected readings"
MODEL_NAMES = ("isolation_forest", "random_forest", "logistic_regression")
MODEL_FILES = {
    "isolation_forest": "isolation_forest.joblib",
    "random_forest": "random_forest.joblib",
    "logistic_regression": "logistic_regression.joblib",
    "metadata": "metadata.joblib",
}
UNSUPERVISED_NOTE = (
    "Unsupervised anomaly detection (negative decision_function = anomalous). "
    "Reported metrics are pseudo-evaluated by mapping the lowest contamination "
    "quantile of decision_function to High risk and the remainder to Low risk "
    "against rule-derived labels on the full dataset (in-sample); not a "
    "supervised classifier evaluation."
)
CLASSIFIER_NOTE = (
    "Supervised risk classification trained on rule-derived risk labels; "
    "evaluated on a held-out test split. High test scores reflect how well the "
    "model learns the transparent scoring rule, not predictive power for "
    "hardware failures. Not future hardware failure prediction."
)


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class InsufficientDataError(ValueError):
    """Raised when fewer than the minimum valid labeled rows are supplied."""

    def __init__(self, message: str, sample_count: int, required: int = MIN_TRAINING_ROWS):
        super().__init__(message)
        self.sample_count = int(sample_count)
        self.required = int(required)


def _build_pipelines(contamination: float) -> Dict[str, Pipeline]:
    isolation_forest = Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
        ("estimator", IsolationForest(
            contamination=contamination, random_state=42, n_estimators=200,
        )),
    ])
    random_forest = Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("estimator", RandomForestClassifier(
            n_estimators=200, random_state=42, class_weight="balanced",
        )),
    ])
    logistic_regression = Pipeline([
        ("imputer", SimpleImputer(strategy="median")),
        ("scaler", StandardScaler()),
        ("estimator", LogisticRegression(
            max_iter=1000, class_weight="balanced",
        )),
    ])
    return {
        "isolation_forest": isolation_forest,
        "random_forest": random_forest,
        "logistic_regression": logistic_regression,
    }


def _compute_metrics(
    y_true: Any, y_pred: Any, train_size: int, test_size: int, trained_at: str
) -> Dict[str, Any]:
    return _clean({
        "accuracy": float(accuracy_score(y_true, y_pred)),
        "precision": float(precision_score(
            y_true, y_pred, labels=RISK_LABELS, average="weighted", zero_division=0
        )),
        "recall": float(recall_score(
            y_true, y_pred, labels=RISK_LABELS, average="weighted", zero_division=0
        )),
        "f1_score": float(f1_score(
            y_true, y_pred, labels=RISK_LABELS, average="weighted", zero_division=0
        )),
        "confusion_matrix": [
            [int(cell) for cell in row]
            for row in confusion_matrix(y_true, y_pred, labels=RISK_LABELS)
        ],
        "labels": list(RISK_LABELS),
        "train_size": int(train_size),
        "test_size": int(test_size),
        "trained_at": trained_at,
    })


def _probability_map(
    pipeline: Pipeline, matrix: Any
) -> Dict[str, float]:
    probabilities = pipeline.predict_proba(matrix)[0]
    classes = [str(cls) for cls in pipeline.named_steps["estimator"].classes_]
    probs = {label: 0.0 for label in RISK_LABELS}
    for cls, value in zip(classes, probabilities):
        if cls in probs:
            probs[cls] = float(value)
    total = sum(probs.values())
    if total > 0:
        probs = {key: value / total for key, value in probs.items()}
    return probs


class MLManager:
    """Loads, trains, evaluates and applies the three sklearn pipelines."""

    def __init__(self, model_dir: Optional[str] = None) -> None:
        self.model_dir = Path(model_dir) if model_dir else (
            Path(__file__).resolve().parent / "models"
        )
        self._lock = threading.RLock()
        self._pipelines: Dict[str, Pipeline] = {}
        self._metadata: Dict[str, Any] = {}
        self.load()

    # -------------------------------------------------------------- persistence
    def load(self) -> bool:
        """Reload saved pipelines + metadata from ``models/`` on startup."""
        with self._lock:
            try:
                metadata_path = self.model_dir / MODEL_FILES["metadata"]
                if not metadata_path.exists():
                    self._pipelines = {}
                    self._metadata = {}
                    return False
                metadata = joblib.load(metadata_path)
                pipelines = {}
                for name in MODEL_NAMES:
                    path = self.model_dir / MODEL_FILES[name]
                    if not path.exists():
                        raise FileNotFoundError(f"Missing model file: {path}")
                    pipelines[name] = joblib.load(path)
                if not isinstance(metadata, dict) or not isinstance(metadata.get("metrics"), dict):
                    raise ValueError("Invalid model metadata")
                self._pipelines = pipelines
                self._metadata = metadata
                return True
            except Exception as exc:  # noqa: BLE001 - never crash startup on bad artifacts
                print(f"[ml] Could not load saved models ({exc}); starting untrained.", flush=True)
                self._pipelines = {}
                self._metadata = {}
                return False

    def _save(self) -> None:
        self.model_dir.mkdir(parents=True, exist_ok=True)
        for name in MODEL_NAMES:
            joblib.dump(self._pipelines[name], self.model_dir / MODEL_FILES[name])
        joblib.dump(self._metadata, self.model_dir / MODEL_FILES["metadata"])

    @property
    def is_trained(self) -> bool:
        return (
            all(name in self._pipelines for name in MODEL_NAMES)
            and bool(self._metadata)
        )

    def status(self) -> Dict[str, Any]:
        """Return the ``models`` + ``model_info`` sections of ``/health``."""
        with self._lock:
            trained = self.is_trained
            models = {name: ("trained" if trained else "untrained") for name in MODEL_NAMES}
            if trained:
                info = _clean(self._metadata)
            else:
                info = {
                    "trained": False,
                    "models_saved_to": str(self.model_dir),
                    "note": (
                        "Models are untrained. Click Train Models to fit on real "
                        "collected readings with rule-derived risk labels, or on a "
                        "documented labelled reference dataset when live readings "
                        "do not yet span at least 2 risk classes."
                    ),
                }
            return {"models": models, "model_info": info}

    # ------------------------------------------------------------------ training
    def train(
        self, rows: Any, contamination: float = 0.1,
        allow_reference_dataset: bool = True,
    ) -> Dict[str, Any]:
        """Fit and evaluate all three pipelines on labelled readings.

        Prefers real collected readings with rule-derived labels. When they do
        not provide >= 2 risk classes, a documented synthetic reference dataset
        with the same rule-derived labels is included (and reported) so the
        supervised classifiers can be trained and honestly evaluated.
        """
        try:
            cont = float(contamination)
        except (TypeError, ValueError):
            raise ValueError("contamination must be a number in (0, 0.5].")
        if not math.isfinite(cont) or not (0.0 < cont <= 0.5):
            raise ValueError("contamination must be a number in (0, 0.5].")

        valid, labels = prepare_training_rows(rows)
        live_count = len(valid)
        present_classes = sorted(set(labels))
        real_eligible = live_count >= MIN_TRAINING_ROWS and len(present_classes) >= 2

        reference_rows: List[Dict[str, Any]] = []
        if not real_eligible:
            if not allow_reference_dataset:
                if live_count < MIN_TRAINING_ROWS:
                    raise InsufficientDataError(
                        f"At least {MIN_TRAINING_ROWS} valid labeled rows are required "
                        f"for training; got {live_count}.",
                        sample_count=live_count, required=MIN_TRAINING_ROWS,
                    )
                raise ValueError(
                    f"At least 2 risk classes are required for training; "
                    f"got {len(present_classes)} ({', '.join(present_classes)})."
                )
            try:
                reference_rows = load_reference_rows()
            except Exception as exc:  # noqa: BLE001
                raise ValueError(f"Could not load labelled reference dataset: {exc}")
            if not reference_rows:
                raise ValueError("Labelled reference dataset is empty or unavailable.")

        valid = valid + reference_rows
        if live_count > 0 and reference_rows:
            dataset_source = "synthetic_reference_dataset + real_collected_readings"
            label_source = (
                "transparent health-score rule on synthetic reference telemetry "
                "and real collected readings"
            )
            provenance_note = (
                "Live readings did not yet span at least 2 risk classes, so a "
                "documented synthetic reference dataset (rule-derived labels, "
                "not live telemetry or labelled hardware failures) was combined "
                f"with {live_count} real collected readings."
            )
        elif reference_rows:
            dataset_source = "synthetic_reference_dataset"
            label_source = "transparent health-score rule on synthetic reference telemetry"
            provenance_note = (
                "Trained on a documented synthetic reference dataset with "
                "rule-derived labels (not live telemetry and not labelled "
                "hardware failures) because live readings are unavailable or "
                "lack class diversity."
            )
        else:
            dataset_source = "real_collected_readings"
            label_source = "rule-derived labels from real collected readings"
            provenance_note = "Trained solely on real collected readings with rule-derived labels."

        labels = [str(row["risk_label"]) for row in valid]
        frame = build_dataframe(valid, include_labels=True)
        features = frame[FEATURE_COLUMNS]
        target = frame["risk_label"].astype(str)
        trained_at = _utc_now()
        counts = {label: int((target == label).sum()) for label in RISK_LABELS}
        present_classes = [label for label in RISK_LABELS if counts[label] > 0]

        test_count = int(math.ceil(0.25 * len(valid)))
        stratify = target if (
            min(counts[label] for label in present_classes) >= 2
            and test_count >= len(present_classes)
        ) else None
        try:
            x_train, x_test, y_train, y_test = train_test_split(
                features, target, test_size=0.25, random_state=42, stratify=stratify
            )
            stratified = stratify is not None
        except ValueError:
            x_train, x_test, y_train, y_test = train_test_split(
                features, target, test_size=0.25, random_state=42
            )
            stratified = False

        pipelines = _build_pipelines(cont)
        with self._lock:
            # Unsupervised Isolation Forest fits on the full dataset.
            pipelines["isolation_forest"].fit(features)
            pipelines["random_forest"].fit(x_train, y_train)
            pipelines["logistic_regression"].fit(x_train, y_train)

            scores = np.asarray(
                pipelines["isolation_forest"].decision_function(features), dtype=float
            )
            cutoff = float(np.quantile(scores, cont))
            pseudo_pred = np.where(scores < cutoff, "High", "Low")
            iso_metrics = _compute_metrics(
                target.to_numpy(), pseudo_pred, len(features), len(features), trained_at
            )
            rf_metrics = _compute_metrics(
                y_test.to_numpy(), pipelines["random_forest"].predict(x_test),
                len(x_train), len(x_test), trained_at,
            )
            lr_metrics = _compute_metrics(
                y_test.to_numpy(), pipelines["logistic_regression"].predict(x_test),
                len(x_train), len(x_test), trained_at,
            )

            metadata: Dict[str, Any] = {
                "trained_at": trained_at,
                "sample_count": int(len(valid)),
                "trained_on": int(len(valid)),
                "class_distribution": counts,
                "dataset_source": dataset_source,
                "label_source": label_source,
                "live_rows_used": int(live_count),
                "reference_rows_used": int(len(reference_rows)),
                "contamination": cont,
                "feature_columns": list(FEATURE_COLUMNS),
                "split": {
                    "stratified": bool(stratified),
                    "test_size": 0.25,
                    "random_state": 42,
                },
                "metrics": {
                    "isolation_forest": iso_metrics,
                    "random_forest": rf_metrics,
                    "logistic_regression": lr_metrics,
                },
                "models_saved_to": str(self.model_dir),
                "note": UNSUPERVISED_NOTE + " " + provenance_note,
            }
            self._pipelines = pipelines
            self._metadata = metadata
            try:
                self._save()
            except Exception as exc:  # noqa: BLE001
                raise ValueError(f"Could not save trained models to {self.model_dir}: {exc}")

        return _clean({
            "trained_at": trained_at,
            "sample_count": int(len(valid)),
            "class_distribution": counts,
            "dataset_source": dataset_source,
            "label_source": label_source,
            "live_rows_used": int(live_count),
            "reference_rows_used": int(len(reference_rows)),
            "contamination": cont,
            "isolation_forest": iso_metrics,
            "random_forest": rf_metrics,
            "logistic_regression": lr_metrics,
            "models_saved_to": str(self.model_dir),
            "note": (
                UNSUPERVISED_NOTE + " " + CLASSIFIER_NOTE + " " + provenance_note
            ),
        })

    # ------------------------------------------------------------------ analysis
    def analyze(self, current: Any, history: Any = None) -> Dict[str, Any]:
        """Predict anomaly + risk for ``current`` using the saved pipelines."""
        if not isinstance(current, dict):
            raise ValueError("'current' must be a reading object.")
        if history is not None and not isinstance(history, (list, tuple)):
            raise ValueError("'history' must be an array of reading objects.")

        with self._lock:
            trained = self.is_trained
            pipelines = dict(self._pipelines)
            metadata = dict(self._metadata)

        analyzed_at = _utc_now()
        trained_on = int(metadata.get("trained_on", metadata.get("sample_count", 0))) if trained else 0
        metrics = metadata.get("metrics", {}) if trained else {}
        history_note = (
            f" History ({len(history)} readings) is context only; "
            "predictions use current features."
            if history else ""
        )

        if not trained:
            untrained_note = (
                "Model is untrained. Train on at least 30 real collected readings "
                "with rule-derived risk labels before requesting analysis." + history_note
            )
            return _clean({
                "isolation_forest": {
                    "status": "untrained",
                    "anomaly": None,
                    "anomaly_score": None,
                    "trained_on": 0,
                    "metrics": None,
                    "note": (
                        "Unsupervised Isolation Forest is untrained; no anomaly "
                        "score is available." + history_note
                    ),
                },
                "random_forest": {
                    "status": "untrained",
                    "risk": None,
                    "probabilities": None,
                    "trained_on": 0,
                    "label_source": LABEL_SOURCE,
                    "metrics": None,
                    "note": untrained_note,
                },
                "logistic_regression": {
                    "status": "untrained",
                    "risk": None,
                    "probabilities": None,
                    "trained_on": 0,
                    "label_source": LABEL_SOURCE,
                    "metrics": None,
                    "note": untrained_note,
                },
                "analyzed_at": analyzed_at,
                "disclaimer": DISCLAIMER,
            })

        matrix = build_dataframe([current])
        score = float(pipelines["isolation_forest"].decision_function(matrix)[0])
        if not math.isfinite(score):
            score = None

        analyses: Dict[str, Any] = {}
        for name in ("random_forest", "logistic_regression"):
            probabilities = _probability_map(pipelines[name], matrix)
            risk = max(RISK_LABELS, key=lambda label: probabilities[label])
            analyses[name] = {
                "status": "trained",
                "risk": risk,
                "probabilities": probabilities,
                "trained_on": trained_on,
                "label_source": LABEL_SOURCE,
                "metrics": metrics.get(name),
                "note": CLASSIFIER_NOTE + history_note,
            }

        iso_metrics = metrics.get("isolation_forest")
        if iso_metrics is not None:
            iso_metrics = dict(iso_metrics)
            iso_metrics["evaluated_on"] = "unsupervised full dataset (pseudo-evaluated)"

        return _clean({
            "isolation_forest": {
                "status": "trained",
                "anomaly": (bool(score < 0.0) if score is not None else None),
                "anomaly_score": score,
                "trained_on": trained_on,
                "metrics": iso_metrics,
                "note": UNSUPERVISED_NOTE + history_note,
            },
            "random_forest": analyses["random_forest"],
            "logistic_regression": analyses["logistic_regression"],
            "analyzed_at": analyzed_at,
            "disclaimer": DISCLAIMER,
        })
