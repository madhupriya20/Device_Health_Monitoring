# Python Monitoring & ML Service

Internal HTTP API for the Device Health Prognostics Framework. Conforms to `docs/CONTRACT.md`.

## Startup

Use the Anaconda Python 3.11 environment (has psutil, numpy, pandas, scikit-learn, joblib preinstalled):

```powershell
& 'C:\ProgramData\anaconda3\python.exe' python-service/service.py
```

Port defaults to `8001` on `127.0.0.1`; override with `PYTHON_PORT`.

On another machine, install dependencies with:

```powershell
python -m pip install -r python-service/requirements.txt
```

## Endpoints

| Method | Path | Description |
| --- | --- | --- |
| GET | `/health` | Status, package versions, model states and metadata |
| GET | `/collect` | One real-time `Reading` with per-second disk/network deltas and engineered `features` |
| GET | `/processes?limit=10` | Top processes by combined CPU + memory percent |
| POST | `/analyze` | `{ "current": Reading, "history": [...] }` → `MlAnalysis` |
| POST | `/train` | `{ "rows": [...], "contamination": 0.1 }` → `TrainingResult` |

## Honesty notes

- Missing sensors yield `null` plus entries in `unavailable_sensors`; values are never fabricated.
- `network_connected` is derived from active, up non-loopback IPv4 interfaces (no blocking internet probe).
- `battery_health` is `null` on Windows/macOS because the OS does not expose design vs full charge capacity via psutil.
- Models ship **untrained**. Training requires at least 30 real readings with Express-supplied `risk_label` values and at least 2 classes; fitted pipelines and metadata are saved under `python-service/models/*.joblib` and reloaded on startup.
- Isolation Forest is unsupervised (negative `decision_function` = anomalous); its reported metrics are pseudo-evaluated on the full dataset using a contamination quantile. Random Forest and Logistic Regression classify current risk from rule-derived labels. No future hardware failure prediction is performed.
