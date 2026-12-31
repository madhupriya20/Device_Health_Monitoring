'use strict';

const { DEFAULT_THRESHOLDS, nowIso } = require('./db');

const DISCLAIMER =
  'Anomaly detection and rule-derived risk classification; not future hardware failure prediction. ' +
  'Threshold fault detection uses transparent rules; ML classifiers are trained on rule-derived labels from real collected readings. ' +
  'Future hardware failure prediction is not performed without labelled failure history.';

const RISK_ORDER = { Low: 1, Medium: 2, High: 3 };
const NUMBER_TO_RISK = { 1: 'Low', 2: 'Medium', 3: 'High' };
const RISK_COLOR = { Low: 'green', Medium: 'yellow', High: 'red' };

function num(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function penaltyForRange(value, start, fullAt, maxPoints) {
  if (value === null || value <= start) return 0;
  const ratio = fullAt === start ? 1 : (value - start) / (fullAt - start);
  return Math.round(clamp(ratio, 0, 1) * maxPoints);
}

function penaltyForLow(value, start, zeroAt, maxPoints) {
  if (value === null || value >= start) return 0;
  const ratio = zeroAt === start ? 1 : (start - value) / (start - zeroAt);
  return Math.round(clamp(ratio, 0, 1) * maxPoints);
}

function pct(value) {
  return value === null || value === undefined ? 'Unavailable' : `${Number(value.toFixed ? value.toFixed(1) : value)}%`;
}

function celsius(value) {
  return value === null || value === undefined ? 'Unavailable' : `${Number(value.toFixed ? value.toFixed(1) : value)}°C`;
}

/**
 * Transparent 0..100 penalty-based health score.
 * Missing/unavailable sensors are excluded entirely (no penalty) and listed in `excluded`.
 */
function healthScore(reading = {}, activeFaults = [], settings = null) {
  const r = reading && typeof reading === 'object' ? reading : {};
  const faults = Array.isArray(activeFaults) ? activeFaults : [];
  const penalties = [];
  const excluded = [];

  const cpu = num(r.cpu_usage);
  const ram = num(r.ram_usage);
  const storage = num(r.storage_usage);
  const temperature = num(r.temperature_c);
  const batteryAvailable = r.battery_available === true || (r.battery_available === undefined && num(r.battery_percent) !== null);
  const batteryPercent = batteryAvailable ? num(r.battery_percent) : null;
  const diskActivity = num(r.disk_activity);
  const networkConnected = r.network_connected === undefined || r.network_connected === null
    ? null
    : (r.network_connected === true || r.network_connected === 1);
  const processCount = num(r.process_count);
  const topProcessCpu = num(r.top_process_cpu);

  if (cpu === null) excluded.push('cpu_usage');
  else {
    const points = penaltyForRange(cpu, 60, 100, 18);
    if (points > 0) penalties.push({ parameter: 'cpu_usage', points, detail: `CPU usage ${pct(cpu)} exceeds 60% baseline (max 18 pts)` });
  }

  if (ram === null) excluded.push('ram_usage');
  else {
    const points = penaltyForRange(ram, 70, 100, 18);
    if (points > 0) penalties.push({ parameter: 'ram_usage', points, detail: `RAM usage ${pct(ram)} exceeds 70% baseline (max 18 pts)` });
  }

  if (storage === null) excluded.push('storage_usage');
  else {
    const points = penaltyForRange(storage, 75, 100, 15);
    if (points > 0) penalties.push({ parameter: 'storage_usage', points, detail: `Storage usage ${pct(storage)} exceeds 75% baseline (max 15 pts)` });
  }

  if (temperature === null) excluded.push('temperature_c');
  else {
    const points = penaltyForRange(temperature, 65, 90, 18);
    if (points > 0) penalties.push({ parameter: 'temperature_c', points, detail: `Temperature ${celsius(temperature)} exceeds 65°C baseline (max 18 pts)` });
  }

  if (batteryPercent === null) excluded.push('battery_percent');
  else {
    const points = penaltyForLow(batteryPercent, 50, 0, 8);
    if (points > 0) penalties.push({ parameter: 'battery_percent', points, detail: `Battery ${pct(batteryPercent)} below 50% baseline (max 8 pts)` });
  }

  if (diskActivity === null) excluded.push('disk_activity');
  else {
    const points = penaltyForRange(diskActivity, 70, 100, 10);
    if (points > 0) penalties.push({ parameter: 'disk_activity', points, detail: `Disk activity ${pct(diskActivity)} exceeds 70% baseline (max 10 pts)` });
  }

  if (networkConnected === null) excluded.push('network_connected');
  else if (networkConnected === false) {
    penalties.push({ parameter: 'network_connected', points: 12, detail: 'Network disconnected (12 pts)' });
  }

  if (processCount === null) excluded.push('process_count');
  if (topProcessCpu === null) excluded.push('top_process_cpu');
  if (processCount !== null || topProcessCpu !== null) {
    const procPts = penaltyForRange(processCount, 80, 160, 4);
    const topPts = penaltyForRange(topProcessCpu, 50, 100, 3);
    const points = Math.min(6, procPts + topPts);
    if (points > 0) {
      const parts = [];
      if (procPts > 0) parts.push(`${processCount} processes (>80)`);
      if (topPts > 0) parts.push(`top process CPU ${pct(topProcessCpu)} (>50%)`);
      penalties.push({ parameter: 'process_load', points, detail: `Process pressure: ${parts.join(', ')} (combined max 6 pts)` });
    }
  }

  const highFaults = faults.filter((f) => f && f.status === 'Active' && f.severity === 'High');
  if (highFaults.length > 0) {
    const points = Math.min(10, highFaults.length * 5);
    penalties.push({
      parameter: 'active_high_faults',
      points,
      detail: `${highFaults.length} active High-severity fault${highFaults.length === 1 ? '' : 's'} (max 10 pts)`
    });
  }

  const totalPenalty = penalties.reduce((sum, p) => sum + p.points, 0);
  const score = clamp(100 - totalPenalty, 0, 100);
  const classification = score >= 75 ? 'Good' : score >= 50 ? 'Moderate' : 'Poor';
  let riskLevel = score >= 75 ? 'Low' : score >= 50 ? 'Medium' : 'High';
  if (highFaults.length >= 2) riskLevel = 'High';
  else if (highFaults.length === 1 && riskLevel === 'Low') riskLevel = 'Medium';

  const noData = excluded.length >= 9 && r.timestamp === undefined;
  const formula = noData
    ? 'Transparent penalty model: start at 100 and subtract documented penalties for elevated CPU, RAM, storage, temperature, low battery, disk activity, network disconnect, process pressure and active High-severity faults. No sensor readings available: all parameters excluded (no penalties applied).'
    : `Transparent penalty model: start at 100, subtract ${totalPenalty} pts from ${penalties.length} applied penalty rule${penalties.length === 1 ? '' : 's'}, clamp to 0..100. Excluded unavailable parameters (0 penalty): ${excluded.length ? excluded.join(', ') : 'none'}. Thresholds: CPU>60 (max 18), RAM>70 (18), storage>75 (15), temperature>65 (18), battery<50 (8), disk>70 (10), network offline (12), process pressure (6), active High faults (10). Active High faults: ${highFaults.length}.`;

  return {
    score,
    classification,
    risk_level: riskLevel,
    penalties,
    excluded,
    formula,
    timestamp: r.timestamp || nowIso()
  };
}

function detectFaults(reading, settings) {
  const r = reading && typeof reading === 'object' ? reading : {};
  const t = { ...DEFAULT_THRESHOLDS, ...((settings && settings.thresholds) || {}) };
  const faults = [];

  const cpu = num(r.cpu_usage);
  if (cpu !== null && cpu >= t.cpu_high) {
    faults.push({
      type: 'HIGH_CPU',
      name: 'High CPU Utilization',
      severity: 'High',
      affected_component: 'Processor (CPU)',
      current_reading: pct(cpu),
      threshold: `>= ${pct(t.cpu_high)}`,
      possible_cause: 'Sustained high processor load from runaway or resource-intensive processes, background updates, or insufficient CPU capacity.',
      recommendation: 'Identify high-CPU processes in Task Manager, close or limit unnecessary workloads, check for malware or stuck updates, and evaluate a CPU upgrade if persistent.'
    });
  }

  const ram = num(r.ram_usage);
  if (ram !== null && ram >= t.ram_high) {
    faults.push({
      type: 'HIGH_RAM',
      name: 'High Memory Utilization',
      severity: 'High',
      affected_component: 'Memory (RAM)',
      current_reading: pct(ram),
      threshold: `>= ${pct(t.ram_high)}`,
      possible_cause: 'Too many open applications, large datasets in memory, or a process memory leak causing memory pressure and swapping.',
      recommendation: 'Close unused applications and browser tabs, restart memory-heavy services, investigate leaks, and consider adding more RAM if usage stays high.'
    });
  }

  const freeGb = num(r.storage_free_gb);
  const storageUsage = num(r.storage_usage);
  const lowFree = freeGb !== null && freeGb < t.storage_free_low;
  const highUsed = freeGb === null && storageUsage !== null && storageUsage > 100 - t.storage_free_low;
  if (lowFree || highUsed) {
    const currentParts = [];
    if (storageUsage !== null) currentParts.push(pct(storageUsage));
    if (freeGb !== null) currentParts.push(`${Number(freeGb.toFixed(1))} GB free`);
    faults.push({
      type: 'LOW_STORAGE',
      name: 'Low Storage Space',
      severity: 'High',
      affected_component: 'Primary Storage Drive',
      current_reading: currentParts.join(' (') + (currentParts.length > 1 ? ')' : ''),
      threshold: `< ${pct(t.storage_free_low)} free`,
      possible_cause: 'Accumulated temporary files, large media/cache stores, or installed applications have exhausted free disk space.',
      recommendation: 'Delete temporary files and caches, uninstall unused programs, empty the recycle bin, or move large files to external/cloud storage.'
    });
  }

  const temperature = num(r.temperature_c);
  if (temperature !== null && temperature >= t.temperature_high) {
    faults.push({
      type: 'OVERHEATING',
      name: 'Overheating (Critical)',
      severity: 'High',
      affected_component: 'Thermal / CPU Cooling',
      current_reading: celsius(temperature),
      threshold: `>= ${celsius(t.temperature_high)}`,
      possible_cause: 'Dust-blocked vents or fans, dried thermal paste, poor airflow, or sustained heavy computational load.',
      recommendation: 'Stop intensive workloads immediately, clean vents and fans, ensure the device rests on a hard flat surface, and service the cooling system.'
    });
  } else if (temperature !== null && temperature >= t.temperature_warn) {
    faults.push({
      type: 'OVERHEATING',
      name: 'Elevated Temperature (Warning)',
      severity: 'Medium',
      affected_component: 'Thermal / CPU Cooling',
      current_reading: celsius(temperature),
      threshold: `>= ${celsius(t.temperature_warn)} (warning), >= ${celsius(t.temperature_high)} (critical)`,
      possible_cause: 'Increasing thermal load from heavy workloads or reduced cooling efficiency due to dust or restricted airflow.',
      recommendation: 'Check airflow and fan operation, clean dust from vents, and reduce sustained load before temperature reaches critical levels.'
    });
  }

  const batteryAvailable = r.battery_available === true || (r.battery_available === undefined && num(r.battery_percent) !== null);
  const batteryPercent = batteryAvailable ? num(r.battery_percent) : null;
  if (batteryPercent !== null && batteryPercent <= t.battery_low) {
    faults.push({
      type: 'POOR_BATTERY',
      name: 'Low Battery Charge',
      severity: 'Medium',
      affected_component: 'Battery',
      current_reading: pct(batteryPercent),
      threshold: `<= ${pct(t.battery_low)}`,
      possible_cause: 'Battery is nearly depleted, or battery health/capacity has degraded over time.',
      recommendation: 'Connect to a power source, review battery health and charging habits, and schedule battery replacement if capacity is poor.'
    });
  }

  const diskActivity = num(r.disk_activity);
  if (diskActivity !== null && diskActivity >= t.disk_activity_high) {
    faults.push({
      type: 'HIGH_DISK_ACTIVITY',
      name: 'High Disk Activity',
      severity: 'Medium',
      affected_component: 'Disk I/O Subsystem',
      current_reading: pct(diskActivity),
      threshold: `>= ${pct(t.disk_activity_high)}`,
      possible_cause: 'Heavy read/write operations from backups, indexing, antivirus scans, or excessive swapping under memory pressure.',
      recommendation: 'Pause scheduled backups or scans, check for runaway disk-writing processes, and reduce memory pressure to limit swapping.'
    });
  }

  if (r.network_connected === false || r.network_connected === 0) {
    faults.push({
      type: 'NETWORK_DISCONNECTED',
      name: 'Network Disconnected',
      severity: 'Medium',
      affected_component: 'Network Interface',
      current_reading: 'Disconnected',
      threshold: 'Connected',
      possible_cause: 'Wi-Fi or Ethernet link loss, disabled adapter, driver issue, or router/network outage.',
      recommendation: 'Check physical cable or Wi-Fi connection, confirm the adapter is enabled, restart the network interface, and verify router status.'
    });
  }

  const processCount = num(r.process_count);
  const topProcessCpu = num(r.top_process_cpu);
  if ((processCount !== null && processCount >= t.process_count_high) ||
      (topProcessCpu !== null && topProcessCpu >= t.top_process_cpu_high)) {
    const details = [];
    if (processCount !== null) details.push(`${processCount} processes`);
    if (topProcessCpu !== null) details.push(`top process ${pct(topProcessCpu)} CPU`);
    faults.push({
      type: 'EXCESSIVE_PROCESSES',
      name: 'Excessive Process Load',
      severity: 'Medium',
      affected_component: 'Operating System / Processes',
      current_reading: details.join(', '),
      threshold: `process_count >= ${t.process_count_high} or top_process_cpu >= ${pct(t.top_process_cpu_high)}`,
      possible_cause: 'Too many concurrent applications/services or a single CPU-dominant process consuming disproportionate resources.',
      recommendation: 'Review running processes, disable unnecessary startup programs, and investigate the top CPU consumer before it degrades responsiveness.'
    });
  }

  return faults;
}

function highestMlRisk(mlAnalysis) {
  if (!mlAnalysis || typeof mlAnalysis !== 'object') return null;
  let best = null;
  for (const alg of ['random_forest', 'logistic_regression']) {
    const model = mlAnalysis[alg];
    if (!model || model.status !== 'trained') continue;
    const risk = model.risk;
    if (RISK_ORDER[risk] && (!best || RISK_ORDER[risk] > RISK_ORDER[best])) {
      best = risk;
    }
  }
  return best;
}

function mlStatus(mlAnalysis) {
  if (!mlAnalysis || typeof mlAnalysis !== 'object') return 'untrained';
  const trained = ['isolation_forest', 'random_forest', 'logistic_regression']
    .some((alg) => mlAnalysis[alg] && mlAnalysis[alg].status === 'trained');
  return trained ? 'trained' : 'untrained';
}

/** Combine transparent rule score, active faults and (optional) trained ML risk. ML never downgrades rules. */
function computeRisk(healthResult, activeFaults = [], mlAnalysis = null) {
  const health = healthResult && typeof healthResult === 'object' ? healthResult : healthScore({}, []);
  const faults = Array.isArray(activeFaults) ? activeFaults : [];
  const activeHigh = faults.filter((f) => f && f.status === 'Active' && f.severity === 'High').length;

  let ruleLevel = RISK_ORDER[health.risk_level] || 1;
  if (activeHigh >= 2 || health.score < 50) ruleLevel = 3;
  else if (activeHigh >= 1 || health.score < 75) ruleLevel = Math.max(ruleLevel, 2);

  const mlRisk = highestMlRisk(mlAnalysis);
  const status = mlStatus(mlAnalysis);
  const mlLevel = mlRisk ? (RISK_ORDER[mlRisk] || 1) : 1;
  // ML may escalate risk, never downgrade below the rule-based assessment.
  const finalLevel = Math.max(ruleLevel, mlLevel);
  const level = NUMBER_TO_RISK[finalLevel];

  const parts = [
    `Rule-based health score ${health.score}/100 (${health.classification}, ${health.risk_level} risk)`,
    `${faults.length} active fault${faults.length === 1 ? '' : 's'}${activeHigh ? ` including ${activeHigh} High-severity` : ''}`
  ];
  if (mlRisk) {
    parts.push(`trained ML classification ${mlRisk}${mlLevel > ruleLevel ? ' (escalated; ML never downgrades rule-based risk)' : ' (consistent with rule-based risk)'}`);
  } else {
    parts.push('ML risk classification untrained or unavailable');
  }

  return {
    level,
    color: RISK_COLOR[level],
    basis: {
      health_score: health.score,
      rule_based_faults: faults.length,
      ml_risk: mlRisk,
      ml_status: status
    },
    explanation: `${parts.join('; ')}. ${DISCLAIMER}`,
    timestamp: health.timestamp || nowIso()
  };
}

/** Feature engineering matching CONTRACT.md section 1. Null inputs yield null-derived features. */
function engineerFeatures(reading) {
  const r = reading && typeof reading === 'object' ? reading : {};
  const cpu = num(r.cpu_usage);
  const ram = num(r.ram_usage);
  const ramUsed = num(r.ram_used_gb);
  const ramTotal = num(r.ram_total_gb);
  const storageUsage = num(r.storage_usage);
  const storageFree = num(r.storage_free_gb);
  const storageTotal = num(r.storage_total_gb);
  const readBps = num(r.disk_read_bps);
  const writeBps = num(r.disk_write_bps);
  const upBps = num(r.net_upload_bps);
  const downBps = num(r.net_download_bps);
  const temperature = num(r.temperature_c);
  const processCount = num(r.process_count);
  const topCpu = num(r.top_process_cpu);

  const provided = r.features && typeof r.features === 'object' ? r.features : {};
  const compute = (name, value) => (provided[name] !== undefined && provided[name] !== null
    ? num(provided[name])
    : value);

  return {
    cpu_ram_interaction: compute('cpu_ram_interaction', cpu !== null && ram !== null ? (cpu * ram) / 100 : null),
    memory_pressure: compute('memory_pressure', ramUsed !== null && ramTotal ? (ramUsed / ramTotal) * 100 : ram),
    storage_free_pct: compute('storage_free_pct',
      storageUsage !== null ? 100 - storageUsage
        : (storageFree !== null && storageTotal ? (storageFree / storageTotal) * 100 : null)),
    disk_throughput_mbps: compute('disk_throughput_mbps',
      readBps !== null && writeBps !== null ? (readBps + writeBps) / 1e6 : null),
    net_total_mbps: compute('net_total_mbps',
      upBps !== null && downBps !== null ? (upBps + downBps) / 1e6 : null),
    thermal_load: compute('thermal_load',
      temperature !== null && cpu !== null ? (temperature * cpu) / 100 : temperature),
    process_pressure: compute('process_pressure',
      processCount !== null && topCpu !== null ? (processCount / 120) * 50 + (topCpu / 100) * 50
        : (processCount !== null ? (processCount / 120) * 100 : (topCpu !== null ? topCpu : null))),
    cpu_squared: compute('cpu_squared', cpu !== null ? (cpu * cpu) / 100 : null)
  };
}

module.exports = {
  DISCLAIMER,
  RISK_ORDER,
  healthScore,
  detectFaults,
  computeRisk,
  engineerFeatures,
  highestMlRisk,
  mlStatus
};
