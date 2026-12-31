import type {
  Alert,
  ApiHealthResponse,
  AuthResponse,
  DeviceInfoResponse,
  Fault,
  HealthHistoryResponse,
  HealthResult,
  LiveMonitoringResponse,
  MlAnalysis,
  MonitorStatus,
  Prediction,
  PredictionsResponse,
  ProcessesResponse,
  Recommendation,
  ReportData,
  RiskResult,
  Settings,
  StoredRecord,
  TrainingResult,
  User,
} from './types';

const TOKEN_KEY = 'pulseguard_token';
let onUnauthorized: (() => void) | null = null;

export function setUnauthorizedHandler(handler: (() => void) | null) {
  onUnauthorized = handler;
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string) {
  localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  details?: unknown;
  constructor(message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) headers.set('Content-Type', 'application/json');
  if (token) headers.set('Authorization', `Bearer ${token}`);

  let res: Response;
  try {
    res = await fetch(path, { ...options, headers });
  } catch {
    throw new ApiError('Unable to reach the API server. Make sure the Express backend is running on port 4000.', 0);
  }

  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try { data = JSON.parse(text); } catch { data = { error: text }; }
  }

  if (!res.ok) {
    if (res.status === 401) {
      clearToken();
      onUnauthorized?.();
    }
    const err = (data && typeof data === 'object' ? (data as Record<string, unknown>) : {}) as Record<string, unknown>;
    const message = (typeof err.error === 'string' && err.error) || `Request failed (${res.status})`;
    throw new ApiError(message, res.status, err.details);
  }
  return data as T;
}

const get = <T>(path: string) => request<T>(path);
const post = <T>(path: string, body?: unknown) => request<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) });
const put = <T>(path: string, body?: unknown) => request<T>(path, { method: 'PUT', body: body === undefined ? undefined : JSON.stringify(body) });
const patch = <T>(path: string, body?: unknown) => request<T>(path, { method: 'PATCH', body: body === undefined ? undefined : JSON.stringify(body) });

export const api = {
  // Auth
  register: (payload: { username: string; password: string; displayName?: string }) => post<AuthResponse>('/api/auth/register', payload),
  login: (payload: { username: string; password: string }) => post<AuthResponse>('/api/auth/login', payload),
  me: () => get<{ user: User }>('/api/auth/me'),

  // Core
  healthCheck: () => get<ApiHealthResponse>('/api/health'),
  deviceInfo: () => get<DeviceInfoResponse>('/api/device/info'),
  live: () => get<LiveMonitoringResponse>('/api/monitoring/live'),
  history: (params?: { hours?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.hours != null) q.set('hours', String(params.hours));
    if (params?.limit != null) q.set('limit', String(params.limit));
    const qs = q.toString();
    return get<{ records: StoredRecord[]; count: number }>(`/api/monitoring/history${qs ? `?${qs}` : ''}`);
  },
  control: (action: 'start' | 'pause' | 'resume' | 'collect_now') =>
    post<{ monitoring: MonitorStatus; reading?: unknown; health?: HealthResult; risk?: RiskResult }>('/api/monitoring/control', { action }),
  processes: (limit = 10) => get<ProcessesResponse>(`/api/processes?limit=${limit}`),

  // Health / risk
  healthScore: () => get<HealthResult>('/api/health/score'),
  healthHistory: (params?: { days?: number; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.days != null) q.set('days', String(params.days));
    if (params?.limit != null) q.set('limit', String(params.limit));
    const qs = q.toString();
    return get<HealthHistoryResponse>(`/api/health/history${qs ? `?${qs}` : ''}`);
  },
  risk: () => get<RiskResult>('/api/risk'),

  // Faults / alerts / recommendations
  faults: (status: 'active' | 'resolved' | 'all' = 'all') => get<{ faults: Fault[]; count: number }>(`/api/faults?status=${status}`),
  alerts: (params?: { unread_only?: boolean; limit?: number }) => {
    const q = new URLSearchParams();
    if (params?.unread_only != null) q.set('unread_only', String(params.unread_only));
    if (params?.limit != null) q.set('limit', String(params.limit));
    const qs = q.toString();
    return get<{ alerts: Alert[]; unread_count: number }>(`/api/alerts${qs ? `?${qs}` : ''}`);
  },
  markAlertRead: (id: number) => patch<{ alert: Alert }>(`/api/alerts/${id}`, { read: true }),
  markAllAlertsRead: () => post<{ updated: number }>('/api/alerts/read-all'),
  recommendations: (limit = 100) => get<{ recommendations: Recommendation[] }>(`/api/recommendations?limit=${limit}`),

  // Predictions / ML
  predictions: (limit = 50) => get<PredictionsResponse>(`/api/predictions?limit=${limit}`),
  trainModels: () => post<TrainingResult>('/api/ml/train'),

  // Reports / settings
  report: (days = 7) => get<ReportData>(`/api/reports/generate?days=${days}`),
  getSettings: () => get<{ settings: Settings }>('/api/settings'),
  updateSettings: (settings: Partial<Settings>) => put<{ settings: Settings }>('/api/settings', settings),
};

export function formatBytesPerSec(bps: number | null | undefined): string {
  if (bps == null || !Number.isFinite(bps)) return 'Unavailable';
  if (bps < 1024) return `${bps.toFixed(0)} B/s`;
  if (bps < 1024 * 1024) return `${(bps / 1024).toFixed(1)} KB/s`;
  if (bps < 1024 * 1024 * 1024) return `${(bps / (1024 * 1024)).toFixed(2)} MB/s`;
  return `${(bps / (1024 * 1024 * 1024)).toFixed(2)} GB/s`;
}

export function formatMbps(bps: number | null | undefined): string {
  if (bps == null || !Number.isFinite(bps)) return 'Unavailable';
  const mbps = (bps * 8) / 1_000_000;
  return `${mbps.toFixed(2)} Mbps`;
}

export function formatUptime(seconds: number | null | undefined): string {
  if (seconds == null || !Number.isFinite(seconds)) return 'Unavailable';
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const parts = [] as string[];
  if (d) parts.push(`${d}d`);
  parts.push(`${h}h`);
  parts.push(`${m}m`);
  return parts.join(' ');
}

export function formatPct(v: number | null | undefined, digits = 1): string {
  if (v == null || !Number.isFinite(v)) return 'Unavailable';
  return `${v.toFixed(digits)}%`;
}

export function formatNum(v: number | null | undefined, digits = 1, suffix = ''): string {
  if (v == null || !Number.isFinite(v)) return 'Unavailable';
  return `${v.toFixed(digits)}${suffix}`;
}

export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return '—';
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 0) return 'just now';
  const s = Math.floor(diff / 1000);
  if (s < 60) return `${s}s ago`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}
