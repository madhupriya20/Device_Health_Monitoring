'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DATA_DIR, get, nowIso } = require('./db');

const SECRET_FILE = path.join(DATA_DIR, '.secret');
const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
let cachedSecret = null;

function getSecret() {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.trim()) {
    return process.env.AUTH_SECRET.trim();
  }
  if (cachedSecret) return cachedSecret;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(SECRET_FILE)) {
    cachedSecret = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (cachedSecret) return cachedSecret;
  }
  cachedSecret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_FILE, cachedSecret, { mode: 0o600 });
  return cachedSecret;
}

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (typeof storedHash !== 'string' || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  try {
    const expected = Buffer.from(expectedHex, 'hex');
    const derived = crypto.scryptSync(String(password), salt, expected.length);
    return expected.length > 0 && crypto.timingSafeEqual(expected, derived);
  } catch {
    return false;
  }
}

function sign(data) {
  return crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
}

function createToken(user) {
  const payload = {
    uid: Number(user.user_id ?? user.id),
    exp: Date.now() + TOKEN_TTL_MS
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${encoded}.${sign(encoded)}`;
}

function verifyToken(token) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  const expected = sign(encoded);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (!Number.isInteger(payload.uid) || !Number.isFinite(payload.exp)) return null;
    if (Date.now() >= payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

function formatUser(row) {
  if (!row) return null;
  return {
    id: row.user_id,
    user_id: row.user_id,
    username: row.username,
    display_name: row.display_name,
    displayName: row.display_name,
    created_at: row.created_at,
    createdAt: row.created_at
  };
}

function authenticate(req, res, next) {
  const header = req.get('authorization') || '';
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  if (!match) {
    return res.status(401).json({ error: 'Authentication required: missing Bearer token' });
  }
  const payload = verifyToken(match[1].trim());
  if (!payload) {
    return res.status(401).json({ error: 'Authentication failed: invalid or expired token' });
  }
  const user = get('SELECT user_id, username, display_name, created_at FROM Users WHERE user_id = ?', [payload.uid]);
  if (!user) {
    return res.status(401).json({ error: 'Authentication failed: user no longer exists' });
  }
  req.user = formatUser(user);
  return next();
}

module.exports = {
  getSecret,
  hashPassword,
  verifyPassword,
  createToken,
  verifyToken,
  formatUser,
  authenticate,
  nowIso
};
