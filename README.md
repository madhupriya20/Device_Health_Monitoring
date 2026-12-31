<<<<<<< HEAD
# Device Health Prognostics Framework

A working full-stack prototype for continuous condition monitoring, threshold-based fault diagnosis, and machine-learning-assisted risk assessment of a laptop/computer.

**Live telemetry comes from the actual machine via `psutil`. No hardcoded readings, no fabricated sensor values, and no fake ML results.**

---

## Architecture

```
Laptop / Computer  (CPU • RAM • Disk • Storage • Temperature • Battery • Network • Processes)
        │
        ▼
Python service (psutil + Pandas + Scikit-learn + joblib)  ── internal HTTP :8001
   • Device data collection with unavailable-sensor handling
   • Validation, cleaning, normalization & feature engineering
   • Isolation Forest (anomaly) + Random Forest / Logistic Regression (risk classification)
        │  internal JSON API
        ▼
Express.js API server + SQLite  ── REST :4000
   • Background monitoring loop, threshold fault diagnosis, deduplicated alerts
   • Transparent health score, risk assessment, recommendations
   • SQLite persistence & CRUD, auth, reports JSON
        │  REST JSON API
        ▼
React + Vite + TypeScript + Tailwind + Chart.js + jsPDF  ── :5173
   • 8 pages: Auth, Dashboard, Live Monitoring, Fault Diagnosis,
     Predictive Analysis, Alerts, Historical Performance, Reports & Settings
```

See [`docs/CONTRACT.md`](docs/CONTRACT.md) for exact API/data contracts and [`docs/SPEC.md`](docs/SPEC.md) for the consolidated requirements.

---

## Prerequisites

- **Python 3.9+** with `pip` (on this machine `C:\ProgramData\anaconda3\python.exe` already has all required packages)
- **Node.js 22+** and npm (Node 22's built-in `node:sqlite` is used — no native SQLite build required)
- Windows, Linux or macOS

## Setup

### 1. Python dependencies

```powershell
python -m pip install -r python-service/requirements.txt
```

> On this development machine, use `C:\ProgramData\anaconda3\python.exe` instead of `python` — it already includes `psutil`, `numpy`, `pandas`, `scikit-learn` and `joblib`. `start.ps1` detects it automatically.

### 2. Express backend dependencies

```powershell
cd server
npm install
cd ..
```

### 3. React frontend dependencies

```powershell
cd client
npm install
cd ..
```

Or run `./setup.ps1` to do all three.

## Running

Open three terminals (or run `./start.ps1` to launch all three in separate windows):

```powershell
# Terminal 1 — Python collector + ML service (http://127.0.0.1:8001)
C:\ProgramData\anaconda3\python.exe python-service/service.py   # or: python python-service/service.py

# Terminal 2 — Express API + SQLite + monitoring loop (http://localhost:4000)
node server/index.js

# Terminal 3 — React dev server (http://localhost:5173)
cd client; npm run dev
```

Sign in at `http://localhost:5173` with the seeded demo account **`demo` / `demo1234`**, or register a new account.

For a production-style frontend build: `cd client; npm run build` and serve `client/dist` (Vite proxies `/api` to port 4000 during development).

### Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `PYTHON_PORT` | `8001` | Internal Python service port |
| `PORT` | `4000` | Express API port |
| `DISABLE_AUTO_MONITOR` | `0` | Set to `1` to start with monitoring paused |

Monitoring interval and fault thresholds are editable in **Reports & Settings** (persisted in SQLite).

---

## What the intelligence actually does

1. **Threshold detection** — configurable limits on CPU, RAM, free storage, temperature, battery, disk activity, network connectivity and process load. Produces `Fault` records (Active → Resolved), deduplicated alerts and maintenance recommendations.
2. **Transparent health score (0–100)** — penalty-based formula with per-parameter breakdown shown in the UI and PDF reports. Unavailable sensors are excluded, never guessed.
3. **Isolation Forest** — unsupervised anomaly detection on engineered numeric features from real collected readings.
4. **Random Forest + Logistic Regression** — supervised risk classification (`Low` / `Medium` / `High`) trained on **rule-derived labels from real readings collected by this device**, with stratified train/test split and accuracy, weighted precision/recall/F1 and confusion matrix. If a stable machine has not yet produced ≥ 2 risk classes, `/api/ml/train` combines those real readings with the documented, reproducible labelled reference dataset in `python-service/data/training_dataset.csv` (synthetic operating envelopes with the same transparent scoring rule — *not* live telemetry and *not* labelled hardware failures) and explicitly reports `dataset_source` in the API, `Model_Results`, and Predictive Analysis UI.
5. **Historical analysis** — daily/weekly aggregates, health score history, improving/declining trend, current-vs-historical comparison.

### Important scope boundaries (honesty notes)

- **Unavailable sensors** (e.g. temperature or battery health on many Windows laptops) are shown as `Unavailable` and excluded from scoring.
- **Models start untrained.** Collect ≥ 30 real readings and click **Train Models** on the Predictive Analysis page (real readings are used directly whenever they span ≥ 2 risk classes; otherwise the documented reference dataset supplements them and the provenance is shown). Trained models (`.joblib`) are saved under `python-service/models/` and reloaded on restart.
- **Anomaly detection ≠ fault detection ≠ future failure prediction.** This prototype does *not* claim to predict future hardware failure: no labelled historical failure dataset is provided or validated. Classifier accuracy/precision/recall/F1 come only from actual held-out test evaluation (Isolation Forest metrics are explicitly labelled as unsupervised full-dataset pseudo-evaluation), and because labels derive from the transparent health-score rule, high scores mean the model learned that rule — not that it predicts component failures.

---

## REST API overview

`/api/device/info`, `/api/monitoring/live`, `/api/monitoring/history`, `/api/monitoring/control`, `/api/health/score`, `/api/health/history`, `/api/faults`, `/api/predictions`, `/api/ml/train`, `/api/risk`, `/api/alerts`, `/api/recommendations`, `/api/reports/generate`, `/api/processes`, `/api/settings`, `/api/auth/*`, `/api/health`.

All `/api/*` endpoints except `/api/health` and `/api/auth/*` require `Authorization: Bearer <token>`.

---

## Database tables

`Devices`, `Monitoring_Records`, `Health_Scores`, `Faults`, `Predictions`, `Alerts`, `Recommendations`, `Model_Results`, `Users`, `Settings` — stored in `server/data/device_health.db`.

---

## Troubleshooting

- **"Python service offline" / `python_online: false`** — verify `python python-service/service.py` is running on port 8001 and dependencies installed. Express keeps running and retries automatically each interval.
- **`ModuleNotFoundError: pandas / sklearn`** — install exact pinned versions from `python-service/requirements.txt` with `python -m pip install`.
- **Port already in use** — set `PYTHON_PORT` or `PORT` environment variables.
- **Reset demo state** — delete `server/data/device_health.db` and `python-service/models/*.joblib`, then restart.
=======
# Device_Health_Monitoring
>>>>>>> cd7e456bbf950682050727c146d825d5d2c39201
