/**
 * End-to-end smoke test for the Device Health Prognostics Framework.
 * Run with: node scripts/smoke-test.cjs
 * Requires Python service (:8001), Express API (:4000) and (optionally) Vite (:5173) running.
 */
const API = process.env.API_URL || 'http://localhost:4000/api';

async function request(path, { method = 'GET', token, body, expected = 200 } = {}) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = text; }
  if (res.status !== expected) {
    throw new Error(`${method} ${path} -> ${res.status} (expected ${expected}): ${text.slice(0, 400)}`);
  }
  return data;
}

function assert(condition, message) {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

(async () => {
  console.log('== Device Health Prognostics Framework — smoke test ==');

  const health = await request('/health');
  console.log('API health:', health.status, '| Python:', health.python?.status, '| Monitoring:', health.monitoring?.status);
  assert(health.status === 'ok', 'API status ok');
  assert(health.python?.status === 'ok', 'Python service reachable');

  const login = await request('/auth/login', { method: 'POST', body: { username: 'demo', password: 'demo1234' } });
  const token = login.token;
  assert(typeof token === 'string' && token.length > 20, 'auth token issued');
  const me = await request('/auth/me', { token });
  console.log('Authenticated as:', me.user.username);

  const info = await request('/device/info', { token });
  console.log('Device:', info.device?.name, '| OS:', info.device?.os, '| CPU:', info.device?.processor?.slice(0, 50));
  assert(info.device?.os, 'device info populated from psutil');

  const live = await request('/monitoring/live', { token });
  console.log('Live reading:', live.reading ? 'yes' : 'no', '| Health:', live.health?.score, '| Risk:', live.risk?.level);
  assert(live.reading && typeof live.reading.cpu_usage === 'number', 'real CPU reading collected');
  assert(typeof live.health?.score === 'number' && live.health.score >= 0 && live.health.score <= 100, 'health score 0-100');
  assert(['Low', 'Medium', 'High'].includes(live.risk?.level), 'risk level valid');
  console.log('Unavailable sensors:', live.reading.unavailable_sensors?.join(', ') || '(none)');
  console.log('Health penalties:', live.health.penalties?.map(p => `${p.parameter}:-${p.points}`).join(', ') || '(none)');

  const endpoints = [
    '/monitoring/history?hours=24&limit=20',
    '/health/score', '/health/history?days=7',
    '/faults?status=all', '/predictions', '/risk',
    '/alerts?limit=20', '/recommendations',
    '/reports/generate?days=7', '/processes?limit=5', '/settings'
  ];
  for (const ep of endpoints) {
    const res = await request(ep, { token });
    assert(res && typeof res === 'object', `${ep} returned object`);
    console.log('OK', ep);
  }

  const report = await request('/reports/generate?days=7', { token });
  console.log('Report:', report.faults?.length, 'faults,', report.recommendations?.length, 'recommendations,', report.trends?.daily?.length, 'daily buckets');

  let history = await request('/monitoring/history?hours=1&limit=500', { token });
  console.log('Stored readings:', history.count);
  if (history.count < 30) {
    console.log('Waiting for 30 real readings before training (setting 2s interval)...');
    await request('/settings', { method: 'PUT', token, body: { interval_ms: 2000 } });
    const deadline = Date.now() + 120000;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 2500));
      history = await request('/monitoring/history?hours=1&limit=500', { token });
      if (history.count >= 30) break;
    }
  }
  assert(history.count >= 30, `at least 30 readings for training (got ${history.count})`);

  console.log('Training ML models (real collected readings + documented reference dataset if needed)...');
  const training = await request('/ml/train', { method: 'POST', token, body: {} });
  console.log('Trained on:', training.sample_count, 'samples | source:', training.dataset_source,
    '| live rows:', training.live_rows_used, '| reference rows:', training.reference_rows_used);
  console.log('Classes:', JSON.stringify(training.class_distribution));
  assert(typeof training.dataset_source === 'string' && training.dataset_source.length > 0, 'dataset provenance reported');
  for (const m of ['isolation_forest', 'random_forest', 'logistic_regression']) {
    const met = training[m];
    console.log(`  ${m}: accuracy=${met.accuracy} precision=${met.precision} recall=${met.recall} f1=${met.f1_score} test=${met.test_size}`);
    assert(typeof met.accuracy === 'number', `${m} accuracy evaluated on held-out test set`);
  }

  await request('/monitoring/control', { method: 'POST', token, body: { action: 'collect_now' } });
  const preds = await request('/predictions?limit=10', { token });
  console.log('Stored predictions after training:', preds.predictions?.length, '| ML status:', JSON.stringify(preds.ml_status));
  assert(preds.predictions?.length > 0, 'predictions stored from trained models');

  const alerts = await request('/alerts?limit=20', { token });
  if (alerts.alerts?.length) {
    const first = alerts.alerts[0];
    const patched = await request(`/alerts/${first.alert_id}`, { method: 'PATCH', token, body: { read: true } });
    assert(patched.alert?.read === true, 'alert mark-as-read works');
  }

  console.log('\nALL SMOKE TESTS PASSED');
})().catch(err => {
  console.error('\nSMOKE TEST FAILED:', err.message);
  process.exitCode = 1;
});
