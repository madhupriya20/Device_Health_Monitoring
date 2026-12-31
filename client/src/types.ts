export type RiskLevel = 'Low' | 'Medium' | 'High';
export type HealthClassification = 'Good' | 'Moderate' | 'Poor';
export type Severity = 'Low' | 'Medium' | 'High';
export type FaultStatus = 'Active' | 'Resolved';

export interface DeviceProcess {
  pid: number;
  name: string;
  cpu_percent: number | null;
  memory_percent: number | null;
  memory_mb: number | null;
}

export interface DeviceInfo {
  name: string;
  os: string;
  os_version: string;
  processor: string;
  architecture: string;
  ram_gb: number | null;
  storage_total_gb: number | null;
  boot_time: string | null;
}

export interface ReadingFeatures {
  cpu_ram_interaction?: number | null;
  memory_pressure?: number | null;
  storage_free_pct?: number | null;
  disk_throughput_mbps?: number | null;
  net_total_mbps?: number | null;
  thermal_load?: number | null;
  process_pressure?: number | null;
  cpu_squared?: number | null;
  [key: string]: number | null | undefined;
}

export interface Reading {
  timestamp: string;
  cpu_usage: number | null;
  cpu_cores: number | null;
  cpu_frequency_mhz: number | null;
  ram_usage: number | null;
  ram_used_gb: number | null;
  ram_total_gb: number | null;
  ram_available_gb: number | null;
  disk_read_bps: number | null;
  disk_write_bps: number | null;
  disk_activity: number | null;
  storage_usage: number | null;
  storage_free_gb: number | null;
  storage_total_gb: number | null;
  temperature_c: number | null;
  temperature_source: string | null;
  battery_percent: number | null;
  battery_charging: boolean | null;
  battery_plugged: boolean | null;
  battery_health: number | null;
  battery_available: boolean;
  net_upload_bps: number | null;
  net_download_bps: number | null;
  network_connected: boolean | null;
  uptime_seconds: number | null;
  process_count: number | null;
  top_process_cpu: number | null;
  top_process_name: string | null;
  processes: DeviceProcess[];
  device: DeviceInfo;
  unavailable_sensors: string[];
  features: ReadingFeatures;
}

export interface HealthPenalty {
  parameter: string;
  points: number;
  detail: string;
}

export interface HealthResult {
  score: number;
  classification: HealthClassification;
  risk_level: RiskLevel;
  penalties: HealthPenalty[];
  excluded: string[];
  formula: string;
  timestamp: string;
}

export interface RiskResult {
  level: RiskLevel;
  color: 'green' | 'yellow' | 'red';
  basis: {
    health_score: number;
    rule_based_faults: number;
    ml_risk: string | null;
    ml_status: string;
  };
  explanation: string;
  timestamp: string;
}

export interface MonitorStatus {
  status?: 'running' | 'paused';
  running: boolean;
  paused?: boolean;
  in_progress?: boolean;
  interval_ms: number;
  last_collect_at?: string | null;
  last_collected_at?: string | null;
  last_error: string | null;
  python_online?: boolean;
  cycles?: number;
  total_collected?: number;
  started_at?: string | null;
  device_id?: string;
}

export interface LiveMonitoringResponse {
  reading: Reading | null;
  health: HealthResult;
  risk: RiskResult;
  monitoring: MonitorStatus;
}

export interface Fault {
  fault_id: number;
  type: string;
  name: string;
  severity: Severity;
  affected_component: string;
  current_reading: string;
  threshold: string;
  possible_cause: string;
  recommendation: string;
  status: FaultStatus;
  detected_at: string;
  resolved_at: string | null;
  updated_at: string;
}

export interface Alert {
  alert_id: number;
  fault_id: number | null;
  message: string;
  severity: Severity;
  source: 'threshold' | 'anomaly' | 'risk';
  timestamp: string;
  read: boolean;
  resolved: boolean;
}

export interface Prediction {
  prediction_id: number;
  algorithm: string;
  result: string;
  risk_category: string | null;
  confidence: number | null;
  metrics_json: string | null;
  timestamp: string;
}

export interface Recommendation {
  recommendation_id: number;
  fault_id: number | null;
  suggested_action: string;
  created_at: string;
}

export interface ModelMetrics {
  accuracy: number;
  precision: number;
  recall: number;
  f1_score: number;
  confusion_matrix: number[][];
  labels: string[];
  train_size: number;
  test_size: number;
  trained_at: string;
  evaluated_on?: string;
}

export interface IsolationForestResult {
  status: 'trained' | 'untrained';
  anomaly: boolean | null;
  anomaly_score: number | null;
  trained_on: number;
  metrics: Partial<ModelMetrics> & { evaluated_on?: number } | null;
  note: string;
}

export interface ClassifierResult {
  status: 'trained' | 'untrained';
  risk: RiskLevel | null;
  probabilities: { Low: number; Medium: number; High: number } | null;
  trained_on: number;
  label_source?: string;
  metrics: ModelMetrics | null;
  note: string;
}

export interface MlAnalysis {
  isolation_forest: IsolationForestResult;
  random_forest: ClassifierResult;
  logistic_regression: ClassifierResult;
  analyzed_at: string;
  disclaimer: string;
}

export interface TrainingResult {
  trained_at: string;
  sample_count: number;
  class_distribution: Record<string, number>;
  contamination: number;
  isolation_forest: ModelMetrics;
  random_forest: ModelMetrics;
  logistic_regression: ModelMetrics;
  models_saved_to: string;
  dataset_source?: 'real_collected_readings' | 'synthetic_reference_dataset' | 'synthetic_reference_dataset + real_collected_readings';
  label_source?: string;
  live_rows_used?: number;
  reference_rows_used?: number;
  note: string;
}

export interface StoredRecord {
  record_id: number;
  device_id: number;
  timestamp: string;
  cpu_usage: number | null;
  ram_usage: number | null;
  disk_read_bps: number | null;
  disk_write_bps: number | null;
  storage_usage: number | null;
  temperature_c: number | null;
  battery_percent: number | null;
  net_upload_bps: number | null;
  net_download_bps: number | null;
  process_count: number | null;
  raw_json?: string;
  [key: string]: unknown;
}

export interface Settings {
  interval_ms: number;
  auto_refresh: boolean;
  thresholds: {
    cpu_high: number;
    ram_high: number;
    storage_free_low: number;
    temperature_high: number;
    temperature_warn: number;
    battery_low: number;
    disk_activity_high: number;
    process_count_high: number;
    top_process_cpu_high: number;
  };
}

export interface User {
  id: number;
  username: string;
  displayName: string;
}

export interface AuthResponse {
  token: string;
  user: User;
}

export interface ApiHealthResponse {
  status: string;
  python: unknown;
  monitoring: MonitorStatus;
  timestamp: string;
}

export interface DeviceInfoResponse {
  device: DeviceInfo & Record<string, unknown>;
  capabilities: {
    temperature: boolean;
    battery: boolean;
    disk_activity: boolean;
    [key: string]: boolean;
  };
  last_seen: string | null;
}

export interface HealthHistoryResponse {
  scores: Array<{
    score_id: number;
    score: number;
    risk_level: string;
    breakdown: unknown;
    timestamp: string;
  }>;
  trend: 'improving' | 'declining' | 'stable' | 'insufficient_data';
}

export interface PredictionsResponse {
  predictions: Prediction[];
  ml_status: unknown;
  latest_analysis: MlAnalysis | null;
}

export interface ReportData {
  generated_at: string;
  period_days: number;
  device: Record<string, unknown>;
  current_reading: Reading | null;
  health: HealthResult;
  risk: RiskResult;
  faults: Fault[];
  recommendations: Recommendation[];
  predictions: Prediction[];
  model_metrics: unknown;
  trends: {
    daily: Array<{
      date: string;
      avg_cpu: number | null;
      avg_ram: number | null;
      avg_temperature: number | null;
      avg_health: number | null;
      samples: number;
    }>;
    health_scores: Array<{ timestamp: string; score: number; risk_level: string }>;
  };
  disclaimer: string;
}

export interface ProcessesResponse {
  timestamp: string;
  processes: DeviceProcess[];
}
