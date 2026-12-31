# Device Health Prognostics Framework

A working full-stack prototype for continuous condition monitoring, threshold-based fault diagnosis, and machine-learning-assisted risk assessment of a laptop/computer.

**Live telemetry comes from the actual machine via `psutil`. No hardcoded readings, no fabricated sensor values, and no fake ML results.**

---
## About

A Device Health Prognostics Framework is a project designed to continuously monitor the health and performance of computer devices using real-time system information and historical data. Traditional device monitoring tools mainly display current resource usage, such as CPU, RAM, disk space, temperature and network activity. However, they may not provide a complete understanding of the device's overall health or indicate possible failures in advance.

This project aims to overcome these limitations by developing an intelligent monitoring framework that collects, processes and analyses device health data using machine learning techniques. It identifies unusual usage patterns, detects possible fault conditions and estimates potential failure risks.

The system generates a Device Health Score, displays the device's risk level and provides predictive alerts with maintenance recommendations. It also considers changes in system workload to avoid treating every sudden increase in resource usage as a device failure.

## Freatures

- Continuous Health Monitoring: Monitors CPU, RAM, disk usage, storage, temperature, battery and network activity.
- Device Health Score: Generates an overall score representing the current health condition of the device.
- Machine Learning Analysis: Uses machine learning techniques to analyse device behaviour and identify abnormal patterns.
- Fault Detection: Identifies unusual resource usage and possible device fault conditions.
- Early Failure Anticipation: Analyses historical and current device readings to identify potential failure risks.
- Predictive Alerts: Provides early warnings when abnormal conditions or potential risks are identified.
- Maintenance Recommendations: Suggests possible corrective actions to improve device performance and health.
- Dynamic Workload Handling: Considers workload variations instead of treating every resource increase as a failure.
- Interactive Dashboard: Displays device health information, usage statistics, alerts and monitoring results.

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
## Technologies Used

| Component | Technologies |
|---|---|
| Frontend | React, Vite, TypeScript, Tailwind CSS |
| Backend | Node.js, Express.js |
| Machine Learning | Python, Scikit-learn |
| Data Collection | Psutil |
| Data Processing | Pandas, NumPy |
| ML Model Storage | Joblib |
| Database | SQLite |
| Visualisation | Chart.js |
| PDF Generation | jsPDF |
| Development | VS Code, Git, GitHub |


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

## Output

<img width="1917" height="1057" alt="image" src="https://github.com/user-attachments/assets/95181d23-3cd0-4588-947e-5e191edbc752" />

<img width="1917" height="1072" alt="image" src="https://github.com/user-attachments/assets/4bdd934b-086a-425e-a16f-d33fe52e7010" />

<img width="1917" height="1058" alt="image" src="https://github.com/user-attachments/assets/8566522a-eedf-45b1-b2dd-d9977af11771" />

## Result and impact

The Device Health Prognostics Framework provides an integrated platform for continuous computer health monitoring, fault diagnosis and machine-learning-assisted risk assessment. It collects actual device information and analyses system behaviour to identify abnormal conditions and potential health risks.

The framework provides the following outcomes:

- Continuous monitoring of device resources using real-time system data.
- Automatic calculation of the Device Health Score.
- Identification of abnormal system behaviour through anomaly detection.
- Threshold-based fault diagnosis and risk assessment.
- Predictive alerts and maintenance recommendations.
- Historical performance tracking through graphical visualisations.
- Centralised monitoring information through an interactive dashboard.

The project demonstrates how real-time system monitoring, machine learning and full-stack application development can be combined to support intelligent device health management.

It also provides a foundation for future improvements in predictive maintenance and early failure anticipation.

## Limitation and future enchancements
### Limitation

- No future failure prediction — no labelled real-world failure data; ML classifies rule-derived risk levels, not hardware failures.
- High test scores reflect rule learning, not predictive accuracy for component failures.
- Synthetic reference dataset may supplement training when live readings have fewer than 2 risk classes; provenance is reported.
- Isolation Forest metrics are pseudo-evaluated on the full dataset (anomalies are unlabelled).
- Sensor availability varies — temperature, battery health, and disk busy time may be unavailable and are excluded from scoring.
- Tested on one Windows machine with default thresholds; not validated across diverse hardware or OSes.
- Local single-device scope — SQLite storage, demo-level authentication, and a short observation window (models start untrained).

### Future enhancements

- Collect labelled real failure/maintenance data to enable genuine failure prediction and validation.
- Add richer sensors (SMART disk health, thermal/battery interfaces, event logs) where supported.
- Improve anomaly detection with labelled anomalies and proper held-out evaluation.
- Calibrate per-hardware thresholds and support multi-device monitoring.
- Explore Remaining Useful Life (RUL) estimation once failure-time data exists.
- Improve maintenance recommendations using confirmed fault outcomes.
- Test across more operating systems and hardware configurations; add scheduled reporting.

## Research References

1. C. Bhargava et al., “Review of Health Prognostics and Condition Monitoring of Electronic Components,” *IEEE Access*, vol. 8, pp. 75163–75183, 2020, doi: 10.1109/ACCESS.2020.2989410.

2. K. A. Kaiser and N. Z. Gebraeel, “Predictive Maintenance Management Using Sensor-Based Degradation Models,” *IEEE Transactions on Systems, Man, and Cybernetics—Part A: Systems and Humans*, vol. 39, no. 4, pp. 840–849, Jul. 2009.

3. A. K. S. Jardine, D. Lin, and D. Banjevic, “A Review on Machinery Diagnostics and Prognostics Implementing Condition-Based Maintenance,” *Mechanical Systems and Signal Processing*, vol. 20, no. 7, pp. 1483–1510, Oct. 2006.

4. S. Zhao et al., “Health Assessment Method for Electronic Components Subject to Condition Monitoring and Hard Failure,” *IEEE Transactions on Instrumentation and Measurement*, vol. 68, no. 1, pp. 138–150, Jan. 2019.

5. S. Mathew et al., “A Methodology for Assessing the Remaining Life of Electronic Products,” *International Journal of Performability Engineering*, vol. 2, no. 4, pp. 383–395, 2006.

6. E. Hong and Y. Choe, “Latent Feature Decentralization Loss for One-Class Anomaly Detection,” *IEEE Access*, vol. 8, pp. 165658–165669, 2020, doi: 10.1109/ACCESS.2020.3022646.

7. S. Potharaju et al., “A Two-Step Machine Learning Approach for Predictive Maintenance and Anomaly Detection in Environmental Sensor Systems,” *MethodsX*, vol. 14, Art. no. 103181, 2025.

8. H. Darvishi, D. Ciuonzo, and P. Salvo Rossi, “A Machine-Learning Architecture for Sensor Fault Detection, Isolation and Accommodation in Digital Twins,” *IEEE Sensors Journal*, 2022.

9. T. Berghout and M. Benbouzid, “A Systematic Guide for Predicting Remaining Useful Life with Machine Learning,” *Electronics*, vol. 11, no. 7, Art. no. 1125, 2022.

10. M. S. Boukhryss et al., “From Uncertainty to Decision: An Intelligent Predictive Maintenance Approach Leveraging Fuzzy Bayesian Networks for Critical IT Components,” *IEEE Access*, vol. 14, pp. 60303–60321, 2026, doi: 10.1109/ACCESS.2026.3685169.
