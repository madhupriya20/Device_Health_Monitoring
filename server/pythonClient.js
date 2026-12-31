'use strict';

const PYTHON_PORT = process.env.PYTHON_PORT || '8001';
const PYTHON_BASE = `http://127.0.0.1:${PYTHON_PORT}`;

class PythonServiceError extends Error {
  constructor(message, { code = 'PY_ERROR', status = null, details = null } = {}) {
    super(message);
    this.name = 'PythonServiceError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

async function request(endpoint, { method = 'GET', body = undefined, timeoutMs = 5000 } = {}) {
  const url = `${PYTHON_BASE}${endpoint}`;
  let response;
  try {
    response = await fetch(url, {
      method,
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(timeoutMs)
    });
  } catch (err) {
    const isTimeout = err && (err.name === 'TimeoutError' || err.name === 'AbortError');
    throw new PythonServiceError(
      `Python service unreachable at ${url}${isTimeout ? ' (request timed out)' : `: ${err.message}`}`,
      { code: isTimeout ? 'PY_TIMEOUT' : 'PY_OFFLINE', details: err.message }
    );
  }

  let data = null;
  const text = await response.text().catch(() => '');
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const message = (data && typeof data.error === 'string')
      ? data.error
      : `Python service returned HTTP ${response.status} for ${endpoint}`;
    throw new PythonServiceError(message, { code: 'PY_HTTP_ERROR', status: response.status, details: data });
  }
  return data;
}

async function pythonHealth() {
  return request('/health', { timeoutMs: 2500 });
}

async function collect() {
  return request('/collect', { timeoutMs: 8000 });
}

async function getProcesses(limit = 10) {
  const safeLimit = Math.min(200, Math.max(1, Math.floor(Number(limit) || 10)));
  return request(`/processes?limit=${safeLimit}`, { timeoutMs: 4000 });
}

async function analyze(current, history) {
  return request('/analyze', {
    method: 'POST',
    body: { current, history: Array.isArray(history) ? history : [] },
    timeoutMs: 10000
  });
}

async function train(rows, contamination) {
  const body = { rows: Array.isArray(rows) ? rows : [] };
  if (contamination !== undefined && contamination !== null) {
    body.contamination = contamination;
  }
  return request('/train', { method: 'POST', body, timeoutMs: 120000 });
}

module.exports = {
  PYTHON_BASE,
  PythonServiceError,
  pythonHealth,
  collect,
  getProcesses,
  analyze,
  train
};
