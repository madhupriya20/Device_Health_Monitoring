'use strict';

const {
  DEFAULT_DEVICE_ID,
  all,
  get,
  run,
  getSettings,
  upsertDevice,
  sanitizeReading,
  insertMonitoringRecord,
  parseJson,
  nowIso,
  toBoolOrNull
} = require('./db');
const {
  healthScore,
  detectFaults,
  computeRisk,
  engineerFeatures,
  DISCLAIMER
} = require('./healthScore');
const pythonClient = require('./pythonClient');

const ANALYSIS_HISTORY_ROWS = 60;
const PREDICTION_DEDUP_MS = 60000;

let settings = getSettings();
let running = false;
let inFlight = false;
let inFlightPromise = null;
let timer = null;
let startedAt = null;
let cycles = 0;
let lastCollectAt = null;
let lastError = null;
let pythonOnline = false;
let lastReading = null;
let lastHealth = null;
let lastRisk = null;
let lastAnalysis = null;

function log(level, message, extra = {}) {
  const ts = nowIso();
  const suffix = Object.keys(extra).length ? ` ${JSON.stringify(extra)}` : '';
  console.log(`[${ts}] ${level} [monitor] ${message}${suffix}`);
}

function getStatus() {
  return {
    status: running ? 'running' : 'paused',
    running,
    paused: !running,
    in_progress: inFlight,
    interval_ms: settings.interval_ms,
    last_collect_at: lastCollectAt,
    last_collected_at: lastCollectAt,
    last_error: lastError,
    python_online: pythonOnline,
    cycles,
    total_collected: Number(get('SELECT COUNT(*) AS c FROM Monitoring_Records').c),
    started_at: startedAt,
    device_id: DEFAULT_DEVICE_ID
  };
}

function getLiveState() {
  return {
    reading: lastReading,
    health: lastHealth,
    risk: lastRisk,
    analysis: lastAnalysis,
    monitoring: getStatus()
  };
}

function setPythonOnline(online) {
  pythonOnline = Boolean(online);
}

function schedule() {
  if (timer) clearInterval(timer);
  timer = null;
  if (!running) return;
  timer = setInterval(() => {
    void runCycle();
  }, settings.interval_ms);
  if (timer.unref) timer.unref();
}

function start() {
  settings = getSettings();
  running = true;
  if (!startedAt) startedAt = nowIso();
  schedule();
  log('INFO', `Monitoring started (interval ${settings.interval_ms}ms)`);
  void runCycle();
  return getStatus();
}

function pause() {
  running = false;
  if (timer) clearInterval(timer);
  timer = null;
  log('INFO', 'Monitoring paused');
  return getStatus();
}

function resume() {
  return start();
}

function refreshSettings() {
  settings = getSettings();
  if (running) schedule();
  log('INFO', `Settings refreshed (interval ${settings.interval_ms}ms)`);
  return getStatus();
}

function activeFaultsFor(deviceId) {
  return all("SELECT * FROM Faults WHERE device_id = ? AND status = 'Active' ORDER BY fault_id", [deviceId]);
}

function createAlert({ deviceId, faultId = null, message, severity, source, resolved = false }) {
  let existing = null;
  if (faultId !== null && faultId !== undefined) {
    existing = get(
      'SELECT alert_id FROM Alerts WHERE fault_id = ? AND severity = ? AND resolved = ? AND source = ? LIMIT 1',
      [faultId, severity, resolved ? 1 : 0, source]
    );
  } else {
    existing = get(
      'SELECT alert_id FROM Alerts WHERE device_id = ? AND severity = ? AND resolved = ? AND source = ? AND message = ? LIMIT 1',
      [deviceId, severity, resolved ? 1 : 0, source, message]
    );
  }
  if (existing) return Number(existing.alert_id);
  const result = run(
    'INSERT INTO Alerts (device_id, fault_id, message, severity, source, timestamp, read, resolved) VALUES (?, ?, ?, ?, ?, ?, 0, ?)',
    [deviceId, faultId, message, severity, source, nowIso(), resolved ? 1 : 0]
  );
  return Number(result.lastInsertRowid);
}

function resolveAlerts({ deviceId, faultId = null, source, exceptSeverity = null }) {
  if (faultId !== null && faultId !== undefined) {
    if (exceptSeverity) {
      run('UPDATE Alerts SET resolved = 1 WHERE fault_id = ? AND resolved = 0 AND severity <> ?', [faultId, exceptSeverity]);
    } else {
      run('UPDATE Alerts SET resolved = 1 WHERE fault_id = ? AND resolved = 0', [faultId]);
    }
  } else {
    run('UPDATE Alerts SET resolved = 1 WHERE device_id = ? AND source = ? AND resolved = 0', [deviceId, source]);
  }
}

function resolveFault(row, deviceId) {
  const now = nowIso();
  resolveAlerts({ deviceId, faultId: row.fault_id });

  // UNIQUE(device_id, type, status) permits only one Resolved row per type.
  // Replace an older resolved record for this type so alerts keep their fault_id FK.
  const priorResolved = get(
    "SELECT fault_id FROM Faults WHERE device_id = ? AND type = ? AND status = 'Resolved' AND fault_id <> ? LIMIT 1",
    [deviceId, row.type, row.fault_id]
  );
  if (priorResolved) {
    // Preserve alert links before removing the superseded historical row.
    run('UPDATE Alerts SET fault_id = ? WHERE fault_id = ?', [row.fault_id, priorResolved.fault_id]);
    run('DELETE FROM Faults WHERE fault_id = ?', [priorResolved.fault_id]);
  }
  run("UPDATE Faults SET status = 'Resolved', resolved_at = ?, updated_at = ? WHERE fault_id = ?", [now, now, row.fault_id]);

  createAlert({
    deviceId,
    faultId: row.fault_id,
    message: `Resolved: ${row.name} (${row.type}) — readings have returned to normal.`,
    severity: row.severity,
    source: 'threshold',
    resolved: true
  });
}

function reconcileFaults(deviceId, reading, settingsCurrent) {
  const detected = detectFaults(reading, settingsCurrent);
  const detectedByType = new Map(detected.map((f) => [f.type, f]));
  const existingActive = all("SELECT * FROM Faults WHERE device_id = ? AND status = 'Active' ORDER BY fault_id", [deviceId]);
  const now = nowIso();

  for (const row of existingActive) {
    if (!detectedByType.has(row.type)) resolveFault(row, deviceId);
  }

  const currentFaults = [];
  for (const def of detected) {
    const existing = existingActive.find((r) => r.type === def.type);
    let faultRow;

    if (existing) {
      run(`
        UPDATE Faults SET name = ?, severity = ?, affected_component = ?, current_reading = ?,
          threshold = ?, possible_cause = ?, recommendation = ?, updated_at = ?
        WHERE fault_id = ?
      `, [
        def.name, def.severity, def.affected_component, def.current_reading,
        def.threshold, def.possible_cause, def.recommendation, now, existing.fault_id
      ]);
      faultRow = get('SELECT * FROM Faults WHERE fault_id = ?', [existing.fault_id]);
      resolveAlerts({ deviceId, faultId: faultRow.fault_id, source: 'threshold', exceptSeverity: def.severity });
    } else {
      const inserted = run(`
        INSERT INTO Faults (
          device_id, type, name, severity, affected_component, current_reading, threshold,
          possible_cause, recommendation, status, detected_at, resolved_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'Active', ?, NULL, ?)
      `, [
        deviceId, def.type, def.name, def.severity, def.affected_component, def.current_reading,
        def.threshold, def.possible_cause, def.recommendation, now, now
      ]);
      faultRow = get('SELECT * FROM Faults WHERE fault_id = ?', [Number(inserted.lastInsertRowid)]);
    }

    createAlert({
      deviceId,
      faultId: faultRow.fault_id,
      message: `${def.severity} fault detected: ${def.name} (${def.current_reading}, threshold ${def.threshold}).`,
      severity: def.severity,
      source: 'threshold',
      resolved: false
    });

    const existingRec = get(
      'SELECT recommendation_id FROM Recommendations WHERE fault_id = ? AND suggested_action = ? LIMIT 1',
      [faultRow.fault_id, def.recommendation]
    );
    if (!existingRec) {
      run('INSERT INTO Recommendations (fault_id, suggested_action, created_at) VALUES (?, ?, ?)', [
        faultRow.fault_id, def.recommendation, now
      ]);
    }
    currentFaults.push(faultRow);
  }

  return currentFaults;
}

function flatRowFromStored(row) {
  const stored = { ...row };
  const parsed = parseJson(stored.raw_json, {}) || {};
  const flat = {};
  for (const [key, value] of Object.entries(stored)) {
    if (key === 'record_id' || key === 'device_id' || key === 'raw_json') continue;
    flat[key] = value;
  }
  for (const boolField of ['battery_charging', 'battery_plugged', 'battery_available', 'network_connected']) {
    flat[boolField] = toBoolOrNull(flat[boolField]);
  }
  if (parsed.processes) flat.processes = parsed.processes;
  if (parsed.device) flat.device = parsed.device;
  if (parsed.unavailable_sensors) flat.unavailable_sensors = parsed.unavailable_sensors;
  flat.features = engineerFeatures({ ...flat, ...parsed, features: parsed.features || {} });
  return flat;
}

function latestMetricsByModel() {
  const rows = all('SELECT * FROM Model_Results ORDER BY result_id DESC');
  const map = new Map();
  for (const row of rows) {
    const key = row.model_name.toLowerCase();
    if (!map.has(key)) map.set(key, row);
  }
  return map;
}

function recordPrediction(deviceId, { algorithm, result, riskCategory = null, confidence = null, metrics = null }) {
  if (!result || result === 'Unavailable') return;
  const now = nowIso();
  const last = get(
    'SELECT * FROM Predictions WHERE device_id = ? AND algorithm = ? ORDER BY prediction_id DESC LIMIT 1',
    [deviceId, algorithm]
  );
  if (last &&
      last.result === result &&
      last.risk_category === riskCategory &&
      (Date.parse(now) - Date.parse(last.timestamp)) < PREDICTION_DEDUP_MS) {
    return;
  }
  const metricsJson = metrics ? JSON.stringify(metrics) : (last ? last.metrics_json : null);
  run(`
    INSERT INTO Predictions (device_id, algorithm, result, risk_category, confidence, metrics_json, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `, [deviceId, algorithm, result, riskCategory, confidence, metricsJson, now]);
}

function insertAnalysisPredictionsAndAlerts(deviceId, analysis, health, activeFaults, metricsByModel) {
  if (!analysis || typeof analysis !== 'object') return;

  const iso = analysis.isolation_forest;
  if (iso && iso.status === 'trained') {
    const metrics = iso.metrics || (metricsByModel.get('isolation_forest')
      ? parseJson(metricsByModel.get('isolation_forest').training_info_json, null)
      : null);
    const dbMetrics = metricsByModel.get('isolation_forest');
    const metricsPayload = metrics || (dbMetrics ? {
      accuracy: dbMetrics.accuracy,
      precision: dbMetrics.precision,
      recall: dbMetrics.recall,
      f1_score: dbMetrics.f1_score,
      confusion_matrix: parseJson(dbMetrics.confusion_matrix_json, null)
    } : null);
    recordPrediction(deviceId, {
      algorithm: 'isolation_forest',
      result: iso.anomaly === true ? 'Anomaly' : iso.anomaly === false ? 'Normal' : null,
      confidence: null,
      metrics: metricsPayload
    });

    if (iso.anomaly === true) {
      // One active alert per continuing anomaly episode (no per-reading spam).
      const activeAnomaly = get(
        'SELECT alert_id FROM Alerts WHERE device_id = ? AND source = ? AND resolved = 0 LIMIT 1',
        [deviceId, 'anomaly']
      );
      if (!activeAnomaly) {
        const scoreText = iso.anomaly_score !== null && iso.anomaly_score !== undefined
          ? ` (score ${Number(iso.anomaly_score).toFixed(3)})` : '';
        createAlert({
          deviceId,
          message: `Isolation Forest flagged an anomalous reading${scoreText}. This is unsupervised anomaly detection, not a hardware failure prediction.`,
          severity: 'Medium',
          source: 'anomaly'
        });
      }
    } else {
      resolveAlerts({ deviceId, source: 'anomaly' });
    }
  }

  for (const alg of ['random_forest', 'logistic_regression']) {
    const model = analysis[alg];
    if (!model || model.status !== 'trained') continue;
    const dbMetrics = metricsByModel.get(alg);
    const metricsPayload = model.metrics || (dbMetrics ? {
      accuracy: dbMetrics.accuracy,
      precision: dbMetrics.precision,
      recall: dbMetrics.recall,
      f1_score: dbMetrics.f1_score,
      confusion_matrix: parseJson(dbMetrics.confusion_matrix_json, null),
      train_size: dbMetrics.train_size,
      test_size: dbMetrics.test_size
    } : null);
    const probabilities = model.probabilities || {};
    const confidence = typeof probabilities[model.risk] === 'number' ? probabilities[model.risk] : null;
    recordPrediction(deviceId, {
      algorithm: alg,
      result: model.risk || null,
      riskCategory: model.risk || null,
      confidence,
      metrics: metricsPayload
    });
  }

  const risk = computeRisk(health, activeFaults, analysis);
  const activeRiskAlert = get(
    'SELECT alert_id, severity FROM Alerts WHERE device_id = ? AND source = ? AND resolved = 0 ORDER BY alert_id DESC LIMIT 1',
    [deviceId, 'risk']
  );
  if (risk.level !== 'Low') {
    if (activeRiskAlert && activeRiskAlert.severity === risk.level) {
      // Continuing same risk level: keep one active alert; no duplicate.
    } else {
      if (activeRiskAlert) resolveAlerts({ deviceId, source: 'risk' });
      createAlert({
        deviceId,
        message: `Overall risk assessed as ${risk.level}: health score ${health.score}/100, ${activeFaults.length} active fault(s), ML risk ${risk.basis.ml_risk || 'unavailable'}.`,
        severity: risk.level,
        source: 'risk'
      });
    }
  } else {
    resolveAlerts({ deviceId, source: 'risk' });
  }
}

async function doCycle() {
  let raw;
  try {
    raw = await pythonClient.collect();
  } catch (err) {
    pythonOnline = false;
    lastError = `Python /collect failed: ${err.message}`;
    log('ERROR', lastError);
    return getStatus();
  }

  try {
    pythonOnline = true;
    const { reading, raw_json } = sanitizeReading(raw);
    const settingsCurrent = getSettings();
    settings = settingsCurrent;
    const device = upsertDevice(reading);
    const deviceId = device.device_id;

    const lastStored = get(
      'SELECT record_id, timestamp FROM Monitoring_Records WHERE device_id = ? ORDER BY record_id DESC LIMIT 1',
      [deviceId]
    );
    const duplicate = Boolean(lastStored &&
      Math.abs(Date.parse(reading.timestamp) - Date.parse(lastStored.timestamp)) < 1000);
    if (duplicate) {
      log('DEBUG', 'Skipped duplicate reading within 1 second', { timestamp: reading.timestamp });
    } else {
      insertMonitoringRecord(deviceId, reading, raw_json);
    }

    const activeFaults = reconcileFaults(deviceId, reading, settingsCurrent);
    const health = healthScore(reading, activeFaults, settingsCurrent);
    run(`
      INSERT INTO Health_Scores (device_id, score, classification, risk_level, breakdown_json, excluded_json, timestamp)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `, [
      deviceId,
      health.score,
      health.classification,
      health.risk_level,
      JSON.stringify(health),
      JSON.stringify(health.excluded),
      reading.timestamp
    ]);

    const historyRows = all(
      'SELECT * FROM Monitoring_Records WHERE device_id = ? ORDER BY record_id DESC LIMIT ?',
      [deviceId, ANALYSIS_HISTORY_ROWS]
    ).reverse();
    const flatHistory = historyRows.map(flatRowFromStored);
    const flatCurrent = flatHistory[flatHistory.length - 1] || flatRowFromStored({ ...reading, raw_json });

    let analysis = null;
    try {
      analysis = await pythonClient.analyze(flatCurrent, flatHistory);
    } catch (err) {
      log('WARN', `Python /analyze unavailable: ${err.message}`);
    }

    const metricsByModel = latestMetricsByModel();
    insertAnalysisPredictionsAndAlerts(deviceId, analysis, health, activeFaults, metricsByModel);
    const risk = computeRisk(health, activeFaults, analysis);

    lastReading = reading;
    lastHealth = health;
    lastRisk = risk;
    lastAnalysis = analysis;
    lastCollectAt = reading.timestamp;
    lastError = null;
    cycles += 1;
    log('INFO', 'Cycle complete', {
      score: health.score,
      risk: risk.level,
      faults: activeFaults.length,
      duplicates_skipped: duplicate
    });
  } catch (err) {
    lastError = `Monitoring cycle failed: ${err.message}`;
    log('ERROR', lastError, { stack: err.stack ? err.stack.split('\n')[1] : undefined });
  }
  return getStatus();
}

function runCycle() {
  if (inFlightPromise) return inFlightPromise;
  inFlight = true;
  inFlightPromise = doCycle().finally(() => {
    inFlight = false;
    inFlightPromise = null;
  });
  return inFlightPromise;
}

async function collectNow() {
  if (inFlightPromise) {
    await inFlightPromise;
  } else {
    await runCycle();
  }
  const state = getLiveState();
  return {
    monitoring: state.monitoring,
    ...(state.reading ? { reading: state.reading } : {}),
    ...(state.health ? { health: state.health } : {}),
    ...(state.risk ? { risk: state.risk } : {})
  };
}

function ensureInitialState() {
  const lastRecord = get('SELECT * FROM Monitoring_Records ORDER BY record_id DESC LIMIT 1');
  if (lastRecord) {
    const parsed = parseJson(lastRecord.raw_json, {}) || {};
    lastReading = { ...parsed, timestamp: lastRecord.timestamp };
  }
  const lastScore = get('SELECT * FROM Health_Scores ORDER BY score_id DESC LIMIT 1');
  if (lastScore) {
    lastHealth = {
      ...(parseJson(lastScore.breakdown_json, {}) || {}),
      score: lastScore.score,
      classification: lastScore.classification,
      risk_level: lastScore.risk_level,
      excluded: parseJson(lastScore.excluded_json, []) || [],
      timestamp: lastScore.timestamp
    };
    lastRisk = computeRisk(lastHealth, activeFaultsFor(DEFAULT_DEVICE_ID), null);
    lastCollectAt = lastScore.timestamp;
  }
}

module.exports = {
  start,
  pause,
  resume,
  collectNow,
  getStatus,
  getLiveState,
  refreshSettings,
  setPythonOnline,
  ensureInitialState,
  runCycle,
  DISCLAIMER
};
