'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = path.join(__dirname, 'data');
const DB_PATH = path.join(DATA_DIR, 'device_health.db');
const DEFAULT_DEVICE_ID = 'local-device';

const DEFAULT_THRESHOLDS = Object.freeze({
  cpu_high: 85,
  ram_high: 85,
  storage_free_low: 15,
  temperature_high: 80,
  temperature_warn: 70,
  battery_low: 20,
  disk_activity_high: 85,
  process_count_high: 120,
  top_process_cpu_high: 70
});

let dbInstance = null;

const SCHEMA = `
PRAGMA foreign_keys = ON;
PRAGMA journal_mode = WAL;

CREATE TABLE IF NOT EXISTS Users (
  user_id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS Devices (
  device_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  os TEXT,
  os_version TEXT,
  processor TEXT,
  architecture TEXT,
  ram_gb REAL,
  storage_total_gb REAL,
  boot_time TEXT,
  last_seen TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS Monitoring_Records (
  record_id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL REFERENCES Devices(device_id) ON DELETE CASCADE,
  timestamp TEXT NOT NULL,
  cpu_usage REAL,
  cpu_cores INTEGER,
  cpu_frequency_mhz REAL,
  ram_usage REAL,
  ram_used_gb REAL,
  ram_total_gb REAL,
  ram_available_gb REAL,
  disk_read_bps REAL,
  disk_write_bps REAL,
  disk_activity REAL,
  storage_usage REAL,
  storage_free_gb REAL,
  storage_total_gb REAL,
  temperature_c REAL,
  temperature_source TEXT,
  battery_percent REAL,
  battery_charging INTEGER,
  battery_plugged INTEGER,
  battery_health REAL,
  battery_available INTEGER,
  net_upload_bps REAL,
  net_download_bps REAL,
  network_connected INTEGER,
  uptime_seconds REAL,
  process_count INTEGER,
  top_process_cpu REAL,
  top_process_name TEXT,
  raw_json TEXT
);
CREATE INDEX IF NOT EXISTS idx_monitoring_device_timestamp ON Monitoring_Records(device_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_monitoring_timestamp ON Monitoring_Records(timestamp);

CREATE TABLE IF NOT EXISTS Health_Scores (
  score_id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL REFERENCES Devices(device_id) ON DELETE CASCADE,
  score REAL NOT NULL,
  classification TEXT NOT NULL,
  risk_level TEXT NOT NULL,
  breakdown_json TEXT NOT NULL,
  excluded_json TEXT NOT NULL,
  timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_health_scores_device_timestamp ON Health_Scores(device_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_health_scores_timestamp ON Health_Scores(timestamp);

CREATE TABLE IF NOT EXISTS Faults (
  fault_id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL REFERENCES Devices(device_id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  name TEXT NOT NULL,
  severity TEXT NOT NULL,
  affected_component TEXT NOT NULL,
  current_reading TEXT NOT NULL,
  threshold TEXT NOT NULL,
  possible_cause TEXT NOT NULL,
  recommendation TEXT NOT NULL,
  status TEXT NOT NULL CHECK(status IN ('Active', 'Resolved')),
  detected_at TEXT NOT NULL,
  resolved_at TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE(device_id, type, status)
);
CREATE INDEX IF NOT EXISTS idx_faults_device_status ON Faults(device_id, status);
CREATE INDEX IF NOT EXISTS idx_faults_active_type ON Faults(device_id, type) WHERE status = 'Active';

CREATE TABLE IF NOT EXISTS Predictions (
  prediction_id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL REFERENCES Devices(device_id) ON DELETE CASCADE,
  algorithm TEXT NOT NULL,
  result TEXT NOT NULL,
  risk_category TEXT,
  confidence REAL,
  metrics_json TEXT,
  timestamp TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_predictions_device_timestamp ON Predictions(device_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_predictions_algorithm ON Predictions(algorithm, timestamp);

CREATE TABLE IF NOT EXISTS Alerts (
  alert_id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL REFERENCES Devices(device_id) ON DELETE CASCADE,
  fault_id INTEGER REFERENCES Faults(fault_id) ON DELETE SET NULL,
  message TEXT NOT NULL,
  severity TEXT NOT NULL,
  source TEXT NOT NULL,
  timestamp TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0,
  resolved INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_alerts_device_timestamp ON Alerts(device_id, timestamp);
CREATE INDEX IF NOT EXISTS idx_alerts_fault_severity_resolved ON Alerts(fault_id, severity, resolved);
CREATE INDEX IF NOT EXISTS idx_alerts_read ON Alerts(read);

CREATE TABLE IF NOT EXISTS Recommendations (
  recommendation_id INTEGER PRIMARY KEY AUTOINCREMENT,
  fault_id INTEGER REFERENCES Faults(fault_id) ON DELETE SET NULL,
  suggested_action TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_recommendations_fault ON Recommendations(fault_id);

CREATE TABLE IF NOT EXISTS Model_Results (
  result_id INTEGER PRIMARY KEY AUTOINCREMENT,
  model_name TEXT NOT NULL,
  accuracy REAL,
  precision REAL,
  recall REAL,
  f1_score REAL,
  confusion_matrix_json TEXT,
  train_size INTEGER,
  test_size INTEGER,
  training_info_json TEXT,
  trained_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_model_results_name ON Model_Results(model_name, result_id);

CREATE TABLE IF NOT EXISTS Settings (
  id INTEGER PRIMARY KEY CHECK(id = 1),
  interval_ms INTEGER NOT NULL DEFAULT 5000,
  auto_refresh INTEGER NOT NULL DEFAULT 1,
  thresholds_json TEXT NOT NULL
);
`;

function getDb() {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(SCHEMA);
  dbInstance = db;
  seedInitialData(db);
  return dbInstance;
}

function closeDb() {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}

function seedInitialData(db) {
  const { hashPassword } = require('./auth');
  const userCount = db.prepare('SELECT COUNT(*) AS count FROM Users').get();
  if (Number(userCount.count) === 0) {
    const now = new Date().toISOString();
    db.prepare(
      'INSERT INTO Users (username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)'
    ).run('demo', 'Demo User', hashPassword('demo1234'), now);
    console.log(`[${now}] INFO Seeded demo user (demo)`);
  }

  db.prepare(
    'INSERT OR IGNORE INTO Settings (id, interval_ms, auto_refresh, thresholds_json) VALUES (1, ?, 1, ?)'
  ).run(5000, JSON.stringify(DEFAULT_THRESHOLDS));
}

/** Convert a JS value to a SQLite primitive. */
function toDbValue(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'boolean') return value ? 1 : 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'object') return JSON.stringify(value);
  if (typeof value === 'string') return value;
  return null;
}

/** Convert a null-prototype sqlite row into a plain JS object. */
function plain(row) {
  return row ? { ...row } : null;
}

function all(sql, params = []) {
  return dbInstance
    ? dbInstance.prepare(sql).all(...params).map(plain)
    : getDb().prepare(sql).all(...params).map(plain);
}

function get(sql, params = []) {
  return plain(
    (dbInstance || getDb()).prepare(sql).get(...params)
  );
}

function run(sql, params = []) {
  return (dbInstance || getDb()).prepare(sql).run(...params);
}

function parseJson(value, fallback = null) {
  if (value === null || value === undefined) return fallback;
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
}

function nowIso() {
  return new Date().toISOString();
}

function toBoolOrNull(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value !== 0;
  if (typeof value === 'string') {
    if (value.toLowerCase() === 'true' || value === '1') return true;
    if (value.toLowerCase() === 'false' || value === '0') return false;
  }
  return null;
}

function finiteNumber(value, min = -Infinity, max = Infinity) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

function str(value, maxLen = 512) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim();
  return text.length ? text.slice(0, maxLen) : null;
}

function validTimestamp(value) {
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
  }
  return nowIso();
}

const NUMERIC_FIELDS = {
  cpu_usage: [0, 100],
  cpu_cores: [1, 1024],
  cpu_frequency_mhz: [0, 100000],
  ram_usage: [0, 100],
  ram_used_gb: [0, 100000],
  ram_total_gb: [0, 100000],
  ram_available_gb: [0, 100000],
  disk_read_bps: [0, 1e12],
  disk_write_bps: [0, 1e12],
  disk_activity: [0, 100],
  storage_usage: [0, 100],
  storage_free_gb: [0, 100000],
  storage_total_gb: [0, 100000],
  temperature_c: [-50, 150],
  battery_percent: [0, 100],
  battery_health: [0, 100],
  net_upload_bps: [0, 1e12],
  net_download_bps: [0, 1e12],
  uptime_seconds: [0, 1e10],
  process_count: [0, 100000],
  top_process_cpu: [0, 100]
};

const INTEGER_FIELDS = new Set(['cpu_cores', 'process_count']);
const BOOLEAN_FIELDS = [
  'battery_charging',
  'battery_plugged',
  'battery_available',
  'network_connected'
];
const STRING_FIELDS = ['temperature_source', 'top_process_name'];

/** Canonical flat reading fields stored in Monitoring_Records (excluding record_id/device_id/raw_json). */
const READING_COLUMNS = [
  'timestamp',
  ...Object.keys(NUMERIC_FIELDS),
  ...STRING_FIELDS,
  ...BOOLEAN_FIELDS
];

/**
 * Validate and sanitize a raw collector reading into canonical flat columns +
 * a full Reading object suitable for API responses and raw_json storage.
 * Never fabricates missing sensor values: invalid/missing values become null.
 */
function sanitizeReading(raw) {
  const source = raw && typeof raw === 'object' ? raw : {};
  const reading = { timestamp: validTimestamp(source.timestamp) };

  for (const [field, [min, max]] of Object.entries(NUMERIC_FIELDS)) {
    let value = finiteNumber(source[field], min, max);
    if (value !== null && INTEGER_FIELDS.has(field)) value = Math.round(value);
    reading[field] = value;
  }
  for (const field of STRING_FIELDS) {
    reading[field] = str(source[field], 256);
  }
  for (const field of BOOLEAN_FIELDS) {
    reading[field] = toBoolOrNull(source[field]);
  }
  if (reading.battery_available === null && source.battery_available === undefined) {
    reading.battery_available = reading.battery_percent !== null;
  }

  const rawDevice = source.device && typeof source.device === 'object' ? source.device : {};
  reading.device = {
    name: str(rawDevice.name, 256) || 'Unknown device',
    os: str(rawDevice.os, 128),
    os_version: str(rawDevice.os_version, 128),
    processor: str(rawDevice.processor, 256),
    architecture: str(rawDevice.architecture, 128),
    ram_gb: finiteNumber(rawDevice.ram_gb, 0, 100000),
    storage_total_gb: finiteNumber(rawDevice.storage_total_gb, 0, 100000),
    boot_time: str(rawDevice.boot_time, 128)
  };

  reading.processes = Array.isArray(source.processes)
    ? source.processes.slice(0, 100).map((p) => ({
        pid: finiteNumber(p && p.pid, 0, 1e9),
        name: str(p && p.name, 256) || 'Unknown',
        cpu_percent: finiteNumber(p && p.cpu_percent, 0, 100),
        memory_percent: finiteNumber(p && p.memory_percent, 0, 100),
        memory_mb: finiteNumber(p && p.memory_mb, 0, 1e9)
      }))
    : [];

  reading.unavailable_sensors = Array.isArray(source.unavailable_sensors)
    ? source.unavailable_sensors.map((s) => String(s).slice(0, 64))
    : [];

  reading.features =
    source.features && typeof source.features === 'object' && !Array.isArray(source.features)
      ? source.features
      : {};

  const raw_json = JSON.stringify(reading);
  return { reading, raw_json };
}

function upsertDevice(reading) {
  const db = getDb();
  const dev = (reading && reading.device) || {};
  const name = str(dev.name, 256) || 'Unknown device';
  const lastSeen = reading && reading.timestamp ? validTimestamp(reading.timestamp) : nowIso();
  db.prepare(`
    INSERT INTO Devices (device_id, name, os, os_version, processor, architecture, ram_gb, storage_total_gb, boot_time, last_seen)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(device_id) DO UPDATE SET
      name = excluded.name,
      os = excluded.os,
      os_version = excluded.os_version,
      processor = excluded.processor,
      architecture = excluded.architecture,
      ram_gb = excluded.ram_gb,
      storage_total_gb = excluded.storage_total_gb,
      boot_time = excluded.boot_time,
      last_seen = excluded.last_seen
  `).run(
    DEFAULT_DEVICE_ID,
    name,
    str(dev.os, 128),
    str(dev.os_version, 128),
    str(dev.processor, 256),
    str(dev.architecture, 128),
    finiteNumber(dev.ram_gb, 0, 100000),
    finiteNumber(dev.storage_total_gb, 0, 100000),
    str(dev.boot_time, 128),
    lastSeen
  );
  return get('SELECT * FROM Devices WHERE device_id = ?', [DEFAULT_DEVICE_ID]);
}

function formatSettings(row) {
  const raw = row || get('SELECT * FROM Settings WHERE id = 1');
  return {
    interval_ms: Number(raw?.interval_ms ?? 5000),
    auto_refresh: Number(raw?.auto_refresh ?? 1) === 1,
    thresholds: { ...DEFAULT_THRESHOLDS, ...(parseJson(raw?.thresholds_json, {}) || {}) }
  };
}

function getSettings() {
  return formatSettings();
}

function updateSettings(partial) {
  const current = getSettings();
  const next = {
    interval_ms: current.interval_ms,
    auto_refresh: current.auto_refresh,
    thresholds: { ...current.thresholds }
  };

  if (partial.interval_ms !== undefined) {
    const interval = Number(partial.interval_ms);
    if (!Number.isInteger(interval) || interval < 2000 || interval > 60000) {
      const err = new Error('interval_ms must be an integer between 2000 and 60000');
      err.status = 400;
      throw err;
    }
    next.interval_ms = interval;
  }
  if (partial.auto_refresh !== undefined) {
    const val = toBoolOrNull(partial.auto_refresh);
    if (val === null) {
      const err = new Error('auto_refresh must be a boolean');
      err.status = 400;
      throw err;
    }
    next.auto_refresh = val;
  }
  if (partial.thresholds !== undefined) {
    if (!partial.thresholds || typeof partial.thresholds !== 'object' || Array.isArray(partial.thresholds)) {
      const err = new Error('thresholds must be an object');
      err.status = 400;
      throw err;
    }
    for (const [key, value] of Object.entries(partial.thresholds)) {
      if (!(key in DEFAULT_THRESHOLDS)) {
        const err = new Error(`Unknown threshold: ${key}`);
        err.status = 400;
        throw err;
      }
      const num = Number(value);
      if (!Number.isFinite(num) || num < 0 || num > (key === 'process_count_high' ? 100000 : 100)) {
        const err = new Error(`Threshold ${key} must be a number within a valid range`);
        err.status = 400;
        throw err;
      }
      next.thresholds[key] = num;
    }
  }

  run('UPDATE Settings SET interval_ms = ?, auto_refresh = ?, thresholds_json = ? WHERE id = 1', [
    next.interval_ms,
    next.auto_refresh ? 1 : 0,
    JSON.stringify(next.thresholds)
  ]);
  return formatSettings();
}

function insertMonitoringRecord(deviceId, reading, rawJson) {
  const columns = ['device_id', ...READING_COLUMNS, 'raw_json'];
  const placeholders = columns.map(() => '?').join(', ');
  const values = [deviceId, ...READING_COLUMNS.map((c) => toDbValue(reading[c])), rawJson];
  const result = run(`INSERT INTO Monitoring_Records (${columns.join(', ')}) VALUES (${placeholders})`, values);
  return Number(result.lastInsertRowid);
}

module.exports = {
  DATA_DIR,
  DB_PATH,
  DEFAULT_DEVICE_ID,
  DEFAULT_THRESHOLDS,
  READING_COLUMNS,
  getDb,
  closeDb,
  toDbValue,
  plain,
  all,
  get,
  run,
  parseJson,
  nowIso,
  toBoolOrNull,
  finiteNumber,
  str,
  sanitizeReading,
  upsertDevice,
  insertMonitoringRecord,
  getSettings,
  updateSettings,
  formatSettings
};
