# Shared Integration Contract — Device Health Prognostics Framework

All three services (Python ML/monitoring service, Express API/SQLite server, React frontend) MUST conform to this contract.

Ports (configurable via env):
- Python service: `PYTHON_PORT=8001` (internal only)
- Express API: `PORT=4000` (frontend talks to this)
- Vite dev server: `5173` (proxies `/api` to `http://localhost:4000`)

## 1. Python collector reading (flat row)

This is the canonical shape returned by Python `GET /collect` and used by Express for storage and ML.

```ts
interface Reading {
  timestamp: string;                 // ISO-8601 UTC
  cpu_usage: number | null;          // 0..100 aggregate %
  cpu_cores: number | null;
  cpu_frequency_mhz: number | null;
  ram_usage: number | null;          // 0..100 %
  ram_used_gb: number | null;
  ram_total_gb: number | null;
  ram_available_gb: number | null;
  disk_read_bps: number | null;      // bytes/sec
  disk_write_bps: number | null;     // bytes/sec
  disk_activity: number | null;      // 0..100 % busy (from busy_time delta when available, else null)
  storage_usage: number | null;      // 0..100 % used of primary disk
  storage_free_gb: number | null;
  storage_total_gb: number | null;
  temperature_c: number | null;      // null when no sensor
  temperature_source: string | null; // e.g. "acpitz / Core 0"
  battery_percent: number | null;    // null when no battery
  battery_charging: boolean | null;
  battery_plugged: boolean | null;
  battery_health: number | null;     // null when OS does not expose design/full charge capacity
  battery_available: boolean;
  net_upload_bps: number | null;     // bytes/sec
  net_download_bps: number | null;   // bytes/sec
  network_connected: boolean | null;
  uptime_seconds: number | null;
  process_count: number | null;
  top_process_cpu: number | null;
  top_process_name: string | null;
  processes: Array<{
    pid: number;
    name: string;
    cpu_percent: number | null;
    memory_percent: number | null;
    memory_mb: number | null;
  }>;
  device: {
    name: string;
    os: string;
    os_version: string;
    processor: string;
    architecture: string;
    ram_gb: number | null;
    storage_total_gb: number | null;
    boot_time: string | null;
  };
  unavailable_sensors: string[];     // e.g. ["temperature", "battery"]
  features: Record<string, number | null>; // engineered features (see below)
}
```

**Rules**
- Never fabricate sensor values. Missing sensors => `null` plus name in `unavailable_sensors`.
- Numerical values must be finite, within sane physical ranges; invalid values become `null`.
- Engineered features (`features`) must include at least:
  `cpu_ram_interaction`, `memory_pressure`, `storage_free_pct`, `disk_throughput_mbps`, `net_total_mbps`, `thermal_load`, `process_pressure`, `cpu_squared`. Null inputs produce null-derived features (imputation happens inside sklearn Pipeline).

## 2. Python internal HTTP API

Base: `http://127.0.0.1:${PYTHON_PORT}`

| Method | Path | Request | Response |
| --- | --- | --- | --- |
| GET | `/health` | – | `{ status: "ok", python_version, packages: {psutil, pandas, sklearn}, models: { isolation_forest: "trained"\|"untrained", random_forest: ..., logistic_regression: ... }, model_info }` |
| GET | `/collect` | – | `Reading` (above), HTTP 200; `503` with `{error}` if collection fails |
| GET | `/processes?limit=10` | – | `{ timestamp, processes: [...] }` |
| POST | `/analyze` | `{ current: Reading\|flat row, history: flat row[] }` | `MlAnalysis` (below) |
| POST | `/train` | `{ rows: flat row[], contamination?: number, allow_reference_dataset?: boolean }` | `TrainingResult` (below) |

`MlAnalysis`:
```ts
{
  isolation_forest: {
    status: "trained" | "untrained",
    anomaly: boolean | null,
    anomaly_score: number | null,      // raw decision_function, negative = anomalous
    trained_on: number,
    metrics: { accuracy?, precision?, recall?, f1?, confusion_matrix?, evaluated_on? } | null,
    note: string
  },
  random_forest: {
    status: "trained" | "untrained",
    risk: "Low" | "Medium" | "High" | null,
    probabilities: { Low: number, Medium: number, High: number } | null,
    trained_on: number,
    label_source: "rule-derived labels from real collected readings",
    metrics: ModelMetrics | null,
    note: string
  },
  logistic_regression: { /* same shape as random_forest, optional secondary classifier */ },
  analyzed_at: string,
  disclaimer: "Anomaly detection and rule-derived risk classification; not future hardware failure prediction."
}

interface ModelMetrics {
  accuracy: number;
  precision: number;        // weighted
  recall: number;           // weighted
  f1_score: number;         // weighted
  confusion_matrix: number[][];
  labels: string[];
  train_size: number;
  test_size: number;
  trained_at: string;
}
```

`TrainingResult`:
```ts
{
  trained_at: string,
  sample_count: number,
  class_distribution: Record<string, number>,
  contamination: number,
  isolation_forest: ModelMetrics,
  random_forest: ModelMetrics,
  logistic_regression: ModelMetrics,
  models_saved_to: string,
  dataset_source: "real_collected_readings" | "synthetic_reference_dataset" | "synthetic_reference_dataset + real_collected_readings",
  label_source: string,
  live_rows_used: number,
  reference_rows_used: number,
  note: string
}
```
- Minimum 30 valid rows and >= 2 risk classes required for training on live readings alone.
- If real readings do not span >= 2 risk classes and `allow_reference_dataset` is not `false`, the documented synthetic labelled reference dataset (`python-service/data/training_dataset.csv`, rule-derived labels) is combined and `dataset_source` / `reference_rows_used` / `note` explicitly disclose it; with `allow_reference_dataset: false`, return HTTP 400 `{ error, sample_count, required: 30 }`.
- Models saved with `joblib` under `python-service/models/` and loaded on startup; reload on `/train`.
- Use `sklearn.pipeline.Pipeline` with `SimpleImputer(strategy="median")` + `StandardScaler` (for Isolation Forest / Logistic Regression) + estimator, stratified train/test split (random_state=42), metrics on held-out test set. Random Forest can use `StandardScaler` or none; keep pipelines consistent.
- Risk labels in `rows` come from Express's transparent health-score rule sent as `risk_label: "Low"|"Medium"|"High"` — Python must NOT invent labels.

## 3. Express API (frontend-facing)

Base: `http://localhost:4000/api`
All endpoints except `/api/health` and `/api/auth/*` require `Authorization: Bearer <token>`.
All errors return `{ error: string, details?: unknown }` with appropriate status codes.

Auth:
| Method | Path | Notes |
| --- | --- | --- |
| POST | `/api/auth/register` | `{ username, password, displayName? }` → `{ token, user }` |
| POST | `/api/auth/login` | `{ username, password }` → `{ token, user }` |
| GET | `/api/auth/me` | → `{ user }` |

Seed demo user: `demo` / `demo1234` (created on first startup).

Core endpoints:
| Method | Path | Response |
| --- | --- | --- |
| GET | `/api/health` | `{ status: "ok", python: <python /health>, monitoring: <status>, timestamp }` (no auth) |
| GET | `/api/device/info` | `{ device: {...}, capabilities: { temperature, battery, disk_activity, ... }, last_seen }` |
| GET | `/api/monitoring/live` | `{ reading: Reading\|null, health: HealthResult, risk: RiskResult, monitoring: MonitorStatus }` |
| GET | `/api/monitoring/history?hours=24&limit=200` | `{ records: StoredRecord[], count }` |
| POST | `/api/monitoring/control` | `{ action: "start"\|"pause"\|"resume"\|"collect_now" }` → `{ monitoring: MonitorStatus, reading? , health?, risk? }` |
| GET | `/api/health/score` | `HealthResult` (below) |
| GET | `/api/health/history?days=30&limit=200` | `{ scores: [{ score_id, score, risk_level, breakdown, timestamp }], trend: "improving"\|"declining"\|"stable"\|"insufficient_data" }` |
| GET | `/api/faults?status=active\|resolved\|all` | `{ faults: Fault[], count }` |
| GET | `/api/predictions?limit=50` | `{ predictions: Prediction[], ml_status: <python /health models>, latest_analysis: MlAnalysis\|null }` |
| POST | `/api/ml/train` | Proxies to Python `/train` with real stored rows + rule labels; returns `TrainingResult` |
| GET | `/api/risk` | `RiskResult` (below) |
| GET | `/api/alerts?unread_only=false&limit=100` | `{ alerts: Alert[], unread_count }` |
| PATCH | `/api/alerts/:id` | `{ read: true }` → `{ alert }` |
| POST | `/api/alerts/read-all` | → `{ updated }` |
| GET | `/api/recommendations?limit=100` | `{ recommendations: Recommendation[] }` |
| GET | `/api/reports/generate?days=7` | `ReportData` (below) |
| GET | `/api/processes?limit=10` | `{ timestamp, processes }` (via Python) |
| GET | `/api/settings` | `{ settings: Settings }` |
| PUT | `/api/settings` | partial settings → `{ settings }` |

`HealthResult`:
```ts
{
  score: number,                  // 0..100
  classification: "Good"|"Moderate"|"Poor",
  risk_level: "Low"|"Medium"|"High",
  penalties: Array<{ parameter: string, points: number, detail: string }>,
  excluded: string[],             // unavailable parameters excluded from scoring
  formula: string,                // human-readable explanation
  timestamp: string
}
```

`RiskResult`:
```ts
{
  level: "Low"|"Medium"|"High",
  color: "green"|"yellow"|"red",
  basis: { health_score: number, rule_based_faults: number, ml_risk: string|null, ml_status: string },
  explanation: string,
  timestamp: string
}
```

`Fault`:
```ts
{
  fault_id: number,
  type: string,                   // e.g. HIGH_CPU, OVERHEATING, LOW_STORAGE, ...
  name: string,
  severity: "Low"|"Medium"|"High",
  affected_component: string,
  current_reading: string,
  threshold: string,
  possible_cause: string,
  recommendation: string,
  status: "Active"|"Resolved",
  detected_at: string,
  resolved_at: string | null,
  updated_at: string
}
```

`Alert`:
```ts
{
  alert_id: number, fault_id: number|null, message: string, severity: "Low"|"Medium"|"High",
  source: "threshold"|"anomaly"|"risk", timestamp: string, read: boolean, resolved: boolean
}
```

`Prediction`:
```ts
{
  prediction_id: number, algorithm: string, result: string, risk_category: string|null,
  confidence: number|null, metrics_json: string|null, timestamp: string
}
```

`Recommendation`:
```ts
{ recommendation_id: number, fault_id: number|null, suggested_action: string, created_at: string }
```

`ReportData`:
```ts
{
  generated_at: string,
  period_days: number,
  device: object,
  current_reading: Reading|null,
  health: HealthResult,
  risk: RiskResult,
  faults: Fault[],
  recommendations: Recommendation[],
  predictions: Prediction[],
  model_metrics: object|null,
  trends: {
    daily: Array<{ date: string, avg_cpu: number|null, avg_ram: number|null, avg_temperature: number|null, avg_health: number|null, samples: number }>,
    health_scores: Array<{ timestamp: string, score: number, risk_level: string }>
  },
  disclaimer: string
}
```

`Settings`:
```ts
{
  interval_ms: number,            // default 5000, min 2000, max 60000
  auto_refresh: boolean,
  thresholds: {
    cpu_high: number,             // 85
    ram_high: number,             // 85
    storage_free_low: number,     // 15 (% free)
    temperature_high: number,     // 80
    temperature_warn: number,     // 70
    battery_low: number,          // 20
    disk_activity_high: number,   // 85
    process_count_high: number,   // 120
    top_process_cpu_high: number  // 70
  }
}
```

## 4. SQLite tables (Express owns the DB at `server/data/device_health.db`)

Required tables: `Devices`, `Monitoring_Records`, `Health_Scores`, `Faults`, `Predictions`, `Alerts`, `Recommendations`, `Model_Results`. Plus `Users`, `Settings` for auth/preferences. All with primary keys, foreign keys, indexes, and CRUD support. Avoid duplicate monitoring rows within < 1 second; deduplicate active faults by `(device_id, type)` and alerts by `(fault_id, severity, resolved)`.

## 5. Honesty rules (mandatory across all layers)

- Display `Unavailable` for missing sensors; never invent values.
- Display `Untrained` / `Insufficient data` when models are not trained; never show fake predictions or metrics.
- Distinguish: Threshold fault detection (rules), Isolation Forest (unsupervised anomaly detection), Random Forest / Logistic Regression (risk classification trained on rule-derived labels from real collected readings), and explicitly state that **future hardware failure prediction is not performed** without labelled failure history.
- Health score penalties must be transparent and shown in UI and reports.
