# Labelled Reference Training Dataset

`training_dataset.csv` is a **synthetic reference dataset** generated deterministically (`seed=42`, 900 rows) by `python-service/dataset.py` from documented normal / moderate-stress / high-stress operating envelopes and the **same transparent health-score penalty rule** used by `server/healthScore.js`.

## Why it exists

A healthy device produces many consecutive readings in a single risk class. Random Forest and Logistic Regression are supervised classifiers: they require at least two labelled classes and a held-out test split to be trained and evaluated honestly. This reference dataset allows the ML component to be trained and evaluated on demand, without fabricating live sensor readings or claiming labelled hardware failure history.

## Provenance rules

- **Not live telemetry** — the dashboard's live readings, health score and threshold faults always come from real `psutil` collection on this machine.
- **Not labelled hardware failures** — labels are `Low` / `Medium` / `High` risk derived from the transparent penalty rule, not from observed component failures.
- When ≥ 30 real collected readings spanning ≥ 2 risk classes are available, `/api/ml/train` trains on those real readings alone (`dataset_source: "real_collected_readings"`).
- Otherwise, real readings (if any) are combined with the reference dataset, and the API response, `Model_Results` metadata, and the Predictive Analysis page explicitly report `dataset_source` so results are never misrepresented.
- Evaluation metrics (accuracy, weighted precision, recall, F1, confusion matrix) are computed on a genuine held-out 25% test split. Because labels derive from the transparent health-score rule, high test scores indicate that the classifier learned that rule — **not** that it predicts hardware failures.
