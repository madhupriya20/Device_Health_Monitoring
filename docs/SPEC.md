# Consolidated Requirements — A Device Health Prognostics Framework for Continuous Condition Monitoring, Fault Diagnosis and Early Failure Anticipation

## Objective
Intelligent device health monitoring app for laptops/computers: collect real-time information, analyse historical data, apply threshold techniques + ML, provide early warnings and maintenance recommendations. Identify possible problems before they become serious.

## Monitored attributes
CPU usage, RAM (used/available/total), Disk read/write activity, Storage (total/used/free), Temperature (CPU/system), Battery (%, charging status, health where available), Network (upload/download speed, connectivity), System uptime, Running processes (top resource consumers), Device info (name, OS, processor, RAM). Unavailable sensor => explicit unavailable status, never fake readings.

## Frontend pages (8)
1. Login & Registration (real auth)
2. Dashboard (logo + project name, sidebar, health score circular indicator, status, CPU/RAM/Disk/Storage/Temperature/Battery/Network cards, live charts, recent alerts, detected faults, risk level, recommendations)
3. Live Monitoring (all attributes, auto refresh configurable, monitoring start/pause/resume, process table)
4. Fault Diagnosis (Fault ID, name, component, current reading, normal range/threshold, severity, possible cause, recommended solution, timestamp, Active/Resolved)
5. Predictive Analysis (ML predictions, risk estimation, model evaluation metrics, confusion matrix, training button & status, clear separation of threshold/anomaly/classification, no fake future failure prediction)
6. Alerts & Notifications (current + history, severity, timestamps, read/unread, mark read)
7. Historical Performance (daily/weekly trends, current vs historical comparison, health score history, repeated abnormal patterns, improving/declining trend)
8. Reports & Settings (PDF reports with score, risk, faults, recommendations, charts; thresholds, interval, dark/light mode)

## UI design
Dark navy, blue, white; clean sidebar; modern cards; circular progress; interactive charts (Chart.js); green/yellow/red risk indicators; dark & light mode; responsive desktop/laptop; loading indicators; error/unavailable messages; consistent icons & typography (lucide-react).

## ML requirements (major functional part)
Threshold detection, Isolation Forest (anomaly), Random Forest (risk classification on labelled data), optional Logistic Regression, feature engineering, data preprocessing, time-series trend analysis, health score calculation, predictive risk assessment. Prepare datasets, clean/preprocess, train/test split, save/load models, predict new readings, store predictions, evaluate (accuracy, precision, recall, F1, confusion matrix). Distinct tasks: anomaly detection ≠ current fault detection ≠ future failure prediction (no failure claim without labelled failure history/validation).

## Backend features
- Python + psutil collector; PDO for disk/network deltas.
- Validation, missing-value handling, cleaning, normalization, feature engineering, timestamps.
- Threshold fault detection with dedup, active/resolved lifecycle, causes + recommendations.
- Transparent 0-100 health score; Low/Medium/High risk combining rules + ML.
- Alert management with read/unread, history, resolved state.
- Background monitoring loop, configurable interval, safe start/pause/resume/recovery.
- Input validation, auth, DB error handling, unavailable sensor handling, logging.

## Database (SQLite)
Devices, Monitoring_Records, Health_Scores, Faults, Predictions, Alerts, Recommendations, Model_Results (+ Users, Settings). PKs, FKs, CRUD, historical storage, no unnecessary duplicates.

## REST API
`/api/device/info`, `/api/monitoring/live`, `/api/monitoring/history`, `/api/health/score`, `/api/faults`, `/api/predictions`, `/api/risk`, `/api/alerts`, `/api/recommendations`, `/api/reports/generate` (+ auth, controls, settings, train, processes). Structured JSON, validation, error handling.

## Stack
React + Vite + TypeScript + Tailwind CSS + Chart.js + jsPDF + lucide-react; Express.js + SQLite (`node:sqlite` built into Node 22, no native build); Python + psutil + Pandas + Scikit-learn + joblib.

## Advanced features
Process monitoring, current vs historical comparison, health trend graph, plain-language explanations, auto refresh, start/pause/resume, downloadable PDF reports, health score history, maintenance tracking.

## Priority order
1 data collection, 2 real-time dashboard, 3 processing + DB, 4 threshold faults, 5 health score/risk, 6 Isolation Forest + Random Forest, 7 predictive analysis, 8 alerts + recommendations, 9 historical charts, 10 PDF reports + extras.

## Honesty rules
No hardcoded readings, no fake predictions, no claimed accuracy without training/testing, clearly indicate unavailable sensors and untrained models, real integration, modular structure, setup instructions.
