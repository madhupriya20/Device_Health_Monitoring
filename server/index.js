'use strict';

const express = require('express');
const cors = require('cors');
const {
  DEFAULT_DEVICE_ID,
  getDb,
  closeDb,
  all,
  get,
  run,
  parseJson,
  nowIso,
  toBoolOrNull,
  finiteNumber,
  getSettings,
  updateSettings
} = require('./db');
const { hashPassword, verifyPassword, createToken, formatUser, authenticate } = require('./auth');
const { healthScore, computeRisk, engineerFeatures, DISCLAIMER } = require('./healthScore');
const pythonClient = require('./pythonClient');
const monitor = require('./monitor');

const PORT = Number(process.env.PORT) || 4000;
const app = express();

app.use(cors());
app.use(express.json({ limit: '2mb' }));

function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function httpError(status, message, details) {
  const err = new Error(message);
  err.status = status;
  if (details !== undefined) err.details = details;
  return err;
}

function intParam(value, fallback, min, max) {
  if (value === undefined || value === null || value === '') return fallback;
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

function isoDaysAgo(days) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
}

function mapFault(row) {
  return {
    fault_id: row.fault_id,
    type: row.type,
    name: row.name,
    severity: row.severity,
    affected_component: row.affected_component,
    current_reading: row.current_reading,
    threshold: row.threshold,
    possible_cause: row.possible_cause,
    recommendation: row.recommendation,
    status: row.status,
    detected_at: row.detected_at,
    resolved_at: row.resolved_at,
    updated_at: row.updated_at
  };
}

function mapAlert(row) {
  return {
    alert_id: row.alert_id,
    fault_id: row.fault_id,
    message: row.message,
    severity: row.severity,
    source: row.source,
    timestamp: row.timestamp,
    read: Number(row.read) === 1,
    resolved: Number(row.resolved) === 1
  };
}

function mapPrediction(row) {
  return {
    prediction_id: row.prediction_id,
    algorithm: row.algorithm,
    result: row.result,
    risk_category: row.risk_category,
    confidence: row.confidence,
    metrics_json: row.metrics_json,
    timestamp: row.timestamp
  };
}

function mapRecommendation(row) {
  return {
    recommendation_id: row.recommendation_id,
    fault_id: row.fault_id,
    suggested_action: row.suggested_action,
    created_at: row.created_at
  };
}

function flatRowFromDb(row) {
  const flat = {};
  for (const [key, value] of Object.entries(row)) {
    if (key === 'record_id' || key === 'device_id' || key === 'raw_json') continue;
    flat[key] = value;
  }
  for (const boolField of ['battery_charging', 'battery_plugged', 'battery_available', 'network_connected']) {
    flat[boolField] = toBoolOrNull(flat[boolField]);
  }
  return flat;
}

function activeFaults() {
  return all("SELECT * FROM Faults WHERE device_id = ? AND status = 'Active' ORDER BY fault_id", [DEFAULT_DEVICE_ID]);
}

function trendFromScores(scores) {
  if (scores.length < 6) return 'insufficient_data';
  const third = Math.floor(scores.length / 3);
  if (third < 2) return 'insufficient_data';
  const avg = (arr) => arr.reduce((sum, s) => sum + Number(s.score), 0) / arr.length;
  const delta = avg(scores.slice(-third)) - avg(scores.slice(0, third));
  if (delta > 2) return 'improving';
  if (delta < -2) return 'declining';
  return 'stable';
}

// ---------------------------------------------------------------------------
// Public endpoints (no auth)
// ---------------------------------------------------------------------------

app.get('/api/health', asyncHandler(async (req, res) => {
  let python;
  try {
    python = await pythonClient.pythonHealth();
    monitor.setPythonOnline(true);
  } catch (err) {
    python = { status: 'offline', error: err.message };
    monitor.setPythonOnline(false);
  }
  res.json({
    status: 'ok',
    python,
    monitoring: monitor.getStatus(),
    timestamp: nowIso()
  });
}));

app.post('/api/auth/register', (req, res, next) => {
  try {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    const displayName = typeof req.body?.displayName === 'string' && req.body.displayName.trim()
      ? req.body.displayName.trim().slice(0, 100)
      : username;
    if (!/^[A-Za-z0-9._-]{3,32}$/.test(username)) {
      throw httpError(400, 'username must be 3-32 characters (letters, numbers, ., _, -)');
    }
    if (typeof password !== 'string' || password.length < 6 || password.length > 256) {
      throw httpError(400, 'password must be between 6 and 256 characters');
    }
    if (get('SELECT user_id FROM Users WHERE username = ?', [username])) {
      throw httpError(409, 'Username is already registered');
    }
    const createdAt = nowIso();
    const result = run(
      'INSERT INTO Users (username, display_name, password_hash, created_at) VALUES (?, ?, ?, ?)',
      [username, displayName, hashPassword(password), createdAt]
    );
    const user = get('SELECT user_id, username, display_name, created_at FROM Users WHERE user_id = ?', [Number(result.lastInsertRowid)]);
    res.status(201).json({ token: createToken(user), user: formatUser(user) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/auth/login', (req, res, next) => {
  try {
    const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const password = typeof req.body?.password === 'string' ? req.body.password : '';
    if (!username || !password) throw httpError(400, 'username and password are required');
    const user = get('SELECT user_id, username, display_name, password_hash, created_at FROM Users WHERE username = ?', [username]);
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw httpError(401, 'Invalid username or password');
    }
    res.json({ token: createToken(user), user: formatUser(user) });
  } catch (err) {
    next(err);
  }
});

app.get('/api/auth/me', authenticate, (req, res) => {
  res.json({ user: req.user });
});

// ---------------------------------------------------------------------------
// Authenticated endpoints
// ---------------------------------------------------------------------------
app.use(authenticate);

app.get('/api/device/info', (req, res) => {
  let device = get('SELECT * FROM Devices WHERE device_id = ?', [DEFAULT_DEVICE_ID]);
  const reading = monitor.getLiveState().reading;
  if (!device) {
    const info = (reading && reading.device) || {};
    device = {
      device_id: DEFAULT_DEVICE_ID,
      name: info.name || 'Unknown device',
      os: info.os || null,
      os_version: info.os_version || null,
      processor: info.processor || null,
      architecture: info.architecture || null,
      ram_gb: info.ram_gb || null,
      storage_total_gb: info.storage_total_gb || null,
      boot_time: info.boot_time || null,
      last_seen: null
    };
  }
  const r = reading || {};
  res.json({
    device,
    capabilities: {
      temperature: r.temperature_c !== null && r.temperature_c !== undefined,
      temperature_source: r.temperature_source || null,
      battery: r.battery_available === true || (r.battery_percent !== null && r.battery_percent !== undefined),
      battery_health: r.battery_health !== null && r.battery_health !== undefined,
      disk_activity: r.disk_activity !== null && r.disk_activity !== undefined,
      network: r.network_connected !== null && r.network_connected !== undefined,
      process_details: Array.isArray(r.processes) && r.processes.length > 0,
      unavailable_sensors: Array.isArray(r.unavailable_sensors) ? r.unavailable_sensors : []
    },
    last_seen: device.last_seen
  });
});

app.get('/api/monitoring/live', (req, res) => {
  const state = monitor.getLiveState();
  res.json({
    reading: state.reading,
    health: state.health,
    risk: state.risk,
    monitoring: state.monitoring
  });
});

app.get('/api/monitoring/history', (req, res) => {
  const hours = intParam(req.query.hours, 24, 1, 8760);
  const limit = intParam(req.query.limit, 200, 1, 1000);
  const cutoff = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  const rows = all(
    'SELECT * FROM Monitoring_Records WHERE device_id = ? AND timestamp >= ? ORDER BY timestamp DESC LIMIT ?',
    [DEFAULT_DEVICE_ID, cutoff, limit]
  );
  const records = rows.map((row) => ({
    ...row,
    reading: parseJson(row.raw_json, null)
  }));
  res.json({ records, count: records.length });
});

app.post('/api/monitoring/control', asyncHandler(async (req, res) => {
  const action = req.body?.action;
  if (!['start', 'pause', 'resume', 'collect_now'].includes(action)) {
    throw httpError(400, 'action must be one of: start, pause, resume, collect_now');
  }
  if (action === 'start') return res.json({ monitoring: monitor.start() });
  if (action === 'pause') return res.json({ monitoring: monitor.pause() });
  if (action === 'resume') return res.json({ monitoring: monitor.resume() });
  const result = await monitor.collectNow();
  if (!result.monitoring.python_online) {
    return res.status(503).json({
      error: result.monitoring.last_error || 'Python collector unavailable',
      monitoring: result.monitoring,
      ...(result.reading ? { reading: result.reading } : {}),
      ...(result.health ? { health: result.health } : {}),
      ...(result.risk ? { risk: result.risk } : {})
    });
  }
  return res.json(result);
}));

app.get('/api/health/score', (req, res) => {
  const state = monitor.getLiveState();
  res.json(state.health || healthScore({}, [], getSettings()));
});

app.get('/api/health/history', (req, res) => {
  const days = intParam(req.query.days, 30, 1, 3650);
  const limit = intParam(req.query.limit, 200, 1, 1000);
  const rows = all(
    'SELECT * FROM Health_Scores WHERE device_id = ? AND timestamp >= ? ORDER BY timestamp ASC',
    [DEFAULT_DEVICE_ID, isoDaysAgo(days)]
  ).slice(-limit);
  const scores = rows.map((row) => ({
    score_id: row.score_id,
    score: row.score,
    risk_level: row.risk_level,
    breakdown: parseJson(row.breakdown_json, {}),
    timestamp: row.timestamp
  }));
  res.json({ scores, trend: trendFromScores(scores) });
});

app.get('/api/faults', (req, res) => {
  const status = String(req.query.status || 'active').toLowerCase();
  if (!['active', 'resolved', 'all'].includes(status)) {
    throw httpError(400, 'status must be one of: active, resolved, all');
  }
  const rows = status === 'all'
    ? all('SELECT * FROM Faults WHERE device_id = ? ORDER BY updated_at DESC, fault_id DESC', [DEFAULT_DEVICE_ID])
    : all('SELECT * FROM Faults WHERE device_id = ? AND status = ? ORDER BY updated_at DESC, fault_id DESC', [DEFAULT_DEVICE_ID, status === 'active' ? 'Active' : 'Resolved']);
  const faults = rows.map(mapFault);
  res.json({ faults, count: faults.length });
});

app.get('/api/predictions', asyncHandler(async (req, res) => {
  const limit = intParam(req.query.limit, 50, 1, 500);
  const predictions = all('SELECT * FROM Predictions WHERE device_id = ? ORDER BY timestamp DESC, prediction_id DESC LIMIT ?', [DEFAULT_DEVICE_ID, limit])
    .map(mapPrediction);
  let ml_status;
  try {
    const health = await pythonClient.pythonHealth();
    ml_status = health.models || { isolation_forest: 'unavailable', random_forest: 'unavailable', logistic_regression: 'unavailable' };
  } catch {
    ml_status = { isolation_forest: 'unavailable', random_forest: 'unavailable', logistic_regression: 'unavailable' };
  }
  res.json({
    predictions,
    ml_status,
    latest_analysis: monitor.getLiveState().analysis || null
  });
}));

app.post('/api/ml/train', asyncHandler(async (req, res) => {
  const contamination = req.body?.contamination;
  if (contamination !== undefined && contamination !== null) {
    const value = Number(contamination);
    if (!Number.isFinite(value) || value <= 0 || value > 0.5) {
      throw httpError(400, 'contamination must be a number between 0 and 0.5');
    }
  }
  const rows = all('SELECT * FROM Monitoring_Records ORDER BY record_id DESC LIMIT 500').reverse();
  if (rows.length < 30) {
    throw httpError(400, `Insufficient data for training: ${rows.length} samples collected, 30 required.`, {
      sample_count: rows.length,
      required: 30
    });
  }
  const settings = getSettings();
  const trainRows = rows.map((row) => {
    const flat = flatRowFromDb(row);
    const parsed = parseJson(row.raw_json, {}) || {};
    const features = engineerFeatures({ ...flat, ...parsed, features: parsed.features || {} });
    const health = healthScore(flat, [], settings);
    return { ...flat, features, risk_label: health.risk_level };
  });

  const result = await pythonClient.train(trainRows, contamination);
  const trainedAt = result.trained_at || nowIso();
  for (const modelName of ['isolation_forest', 'random_forest', 'logistic_regression']) {
    const metrics = result[modelName];
    if (!metrics || typeof metrics !== 'object') continue;
    run(`
      INSERT INTO Model_Results (
        model_name, accuracy, precision, recall, f1_score, confusion_matrix_json,
        train_size, test_size, training_info_json, trained_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [
      modelName,
      finiteNumber(metrics.accuracy),
      finiteNumber(metrics.precision),
      finiteNumber(metrics.recall),
      finiteNumber(metrics.f1_score),
      Array.isArray(metrics.confusion_matrix) ? JSON.stringify(metrics.confusion_matrix) : null,
      finiteNumber(metrics.train_size),
      finiteNumber(metrics.test_size),
      JSON.stringify({
        ...result,
        model_name: modelName,
        labels: metrics.labels || null
      }),
      trainedAt
    ]);
  }
  res.json(result);
}));

app.get('/api/risk', (req, res) => {
  const state = monitor.getLiveState();
  if (state.risk) return res.json(state.risk);
  const health = state.health || healthScore({}, [], getSettings());
  return res.json(computeRisk(health, activeFaults(), state.analysis || null));
});

app.get('/api/alerts', (req, res) => {
  const unreadOnly = req.query.unread_only === 'true' || req.query.unread_only === '1';
  const limit = intParam(req.query.limit, 100, 1, 1000);
  const rows = unreadOnly
    ? all('SELECT * FROM Alerts WHERE read = 0 ORDER BY timestamp DESC, alert_id DESC LIMIT ?', [limit])
    : all('SELECT * FROM Alerts ORDER BY timestamp DESC, alert_id DESC LIMIT ?', [limit]);
  const unreadCount = Number(get('SELECT COUNT(*) AS count FROM Alerts WHERE read = 0').count);
  res.json({ alerts: rows.map(mapAlert), unread_count: unreadCount });
});

app.patch('/api/alerts/:id', (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) throw httpError(400, 'Invalid alert id');
    const read = toBoolOrNull(req.body?.read);
    if (read === null) throw httpError(400, 'read must be a boolean');
    const result = run('UPDATE Alerts SET read = ? WHERE alert_id = ?', [read ? 1 : 0, id]);
    if (result.changes === 0) throw httpError(404, 'Alert not found');
    res.json({ alert: mapAlert(get('SELECT * FROM Alerts WHERE alert_id = ?', [id])) });
  } catch (err) {
    next(err);
  }
});

app.post('/api/alerts/read-all', (req, res) => {
  const result = run('UPDATE Alerts SET read = 1 WHERE read = 0');
  res.json({ updated: Number(result.changes) });
});

app.get('/api/recommendations', (req, res) => {
  const limit = intParam(req.query.limit, 100, 1, 1000);
  const rows = all('SELECT * FROM Recommendations ORDER BY created_at DESC, recommendation_id DESC LIMIT ?', [limit]);
  res.json({ recommendations: rows.map(mapRecommendation) });
});

app.get('/api/reports/generate', (req, res) => {
  const days = intParam(req.query.days, 7, 1, 365);
  const cutoff = isoDaysAgo(days);
  const state = monitor.getLiveState();
  const settings = getSettings();
  const device = get('SELECT * FROM Devices WHERE device_id = ?', [DEFAULT_DEVICE_ID]) || {};

  let currentReading = state.reading;
  if (!currentReading) {
    const latestRecord = get('SELECT * FROM Monitoring_Records ORDER BY record_id DESC LIMIT 1');
    currentReading = latestRecord ? parseJson(latestRecord.raw_json, null) : null;
  }
  const faultsList = activeFaults();
  const health = state.health || healthScore(currentReading || {}, faultsList, settings);
  const risk = state.risk || computeRisk(health, faultsList, state.analysis || null);

  const faults = all(
    "SELECT * FROM Faults WHERE device_id = ? AND (status = 'Active' OR detected_at >= ?) ORDER BY updated_at DESC, fault_id DESC",
    [DEFAULT_DEVICE_ID, cutoff]
  ).map(mapFault);
  const recommendations = all('SELECT * FROM Recommendations ORDER BY created_at DESC, recommendation_id DESC LIMIT 100')
    .map(mapRecommendation);
  const predictions = all('SELECT * FROM Predictions WHERE device_id = ? ORDER BY timestamp DESC LIMIT 50', [DEFAULT_DEVICE_ID])
    .map(mapPrediction);

  const metricRows = all('SELECT * FROM Model_Results ORDER BY result_id DESC');
  const modelMetrics = {};
  for (const row of metricRows) {
    if (!modelMetrics[row.model_name]) {
      modelMetrics[row.model_name] = {
        accuracy: row.accuracy,
        precision: row.precision,
        recall: row.recall,
        f1_score: row.f1_score,
        confusion_matrix: parseJson(row.confusion_matrix_json, null),
        train_size: row.train_size,
        test_size: row.test_size,
        training_info: parseJson(row.training_info_json, null),
        trained_at: row.trained_at
      };
    }
  }

  const recordAgg = all(`
    SELECT substr(timestamp, 1, 10) AS date,
      AVG(cpu_usage) AS avg_cpu,
      AVG(ram_usage) AS avg_ram,
      AVG(temperature_c) AS avg_temperature,
      COUNT(*) AS samples
    FROM Monitoring_Records
    WHERE timestamp >= ?
    GROUP BY date
    ORDER BY date
  `, [cutoff]);
  const healthAgg = all(`
    SELECT substr(timestamp, 1, 10) AS date, AVG(score) AS avg_health
    FROM Health_Scores
    WHERE timestamp >= ?
    GROUP BY date
    ORDER BY date
  `, [cutoff]);
  const byDate = new Map(recordAgg.map((r) => [r.date, r]));
  const healthByDate = new Map(healthAgg.map((r) => [r.date, r.avg_health]));

  const round = (v) => (v === null || v === undefined ? null : Math.round(Number(v) * 10) / 10);
  const daily = [];
  const startDay = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  startDay.setUTCHours(0, 0, 0, 0);
  for (let i = 0; i <= days; i += 1) {
    const date = new Date(startDay.getTime() + i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    if (date > nowIso().slice(0, 10)) break;
    const agg = byDate.get(date);
    daily.push({
      date,
      avg_cpu: round(agg ? agg.avg_cpu : null),
      avg_ram: round(agg ? agg.avg_ram : null),
      avg_temperature: round(agg ? agg.avg_temperature : null),
      avg_health: round(healthByDate.has(date) ? healthByDate.get(date) : null),
      samples: agg ? Number(agg.samples) : 0
    });
  }

  const healthScores = all(
    'SELECT timestamp, score, risk_level FROM Health_Scores WHERE timestamp >= ? ORDER BY timestamp ASC',
    [cutoff]
  );

  res.json({
    generated_at: nowIso(),
    period_days: days,
    device,
    current_reading: currentReading,
    health,
    risk,
    faults,
    recommendations,
    predictions,
    model_metrics: Object.keys(modelMetrics).length ? modelMetrics : null,
    trends: {
      daily,
      health_scores: healthScores
    },
    disclaimer: DISCLAIMER
  });
});

app.get('/api/processes', asyncHandler(async (req, res) => {
  const limit = intParam(req.query.limit, 10, 1, 100);
  try {
    const result = await pythonClient.getProcesses(limit);
    res.json(result);
  } catch (err) {
    throw httpError(503, err.message);
  }
}));

app.get('/api/settings', (req, res) => {
  res.json({ settings: getSettings() });
});

app.put('/api/settings', (req, res, next) => {
  try {
    if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) {
      throw httpError(400, 'Request body must be a JSON object');
    }
    const settings = updateSettings(req.body);
    monitor.refreshSettings();
    res.json({ settings });
  } catch (err) {
    next(err);
  }
});

app.use((req, res) => {
  res.status(404).json({ error: `Not found: ${req.method} ${req.originalUrl}` });
});

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  const status = err.status || (err.code && err.code.startsWith('PY_') ? 503 : 500);
  const body = { error: err.message || 'Internal server error' };
  if (err.details !== undefined) body.details = err.details;
  if (status >= 500) console.error(`[${nowIso()}] ERROR [api] ${err.stack || err.message}`);
  res.status(status).json(body);
});

// ---------------------------------------------------------------------------
// Startup
// ---------------------------------------------------------------------------

getDb();
monitor.ensureInitialState();
if (process.env.DISABLE_AUTO_MONITOR !== '1') {
  monitor.start();
}

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`[${nowIso()}] INFO [server] Device Health Prognostics API listening on 0.0.0.0:${PORT}`);
  console.log(`[${nowIso()}] INFO [server] API base: http://localhost:${PORT}/api`);
  console.log(`[${nowIso()}] INFO [server] Health check: http://localhost:${PORT}/api/health`);
  console.log(`[${nowIso()}] INFO [server] Python service: http://127.0.0.1:${process.env.PYTHON_PORT || 8001}`);
});

function shutdown() {
  console.log(`[${nowIso()}] INFO [server] Shutting down...`);
  monitor.pause();
  server.close(() => {
    closeDb();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

module.exports = app;
