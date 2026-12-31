import React from 'react';
import { TrendingUp, TrendingDown, Minus, CalendarRange, Activity, AlertTriangle } from 'lucide-react';
import { api, formatNum, formatPct } from '../api';
import type { StoredRecord, HealthHistoryResponse, Fault, LiveMonitoringResponse } from '../types';
import { useApp } from '../context/AppContext';
import Loading from '../components/Loading';
import ErrorBanner from '../components/ErrorBanner';
import { LineChart } from '../components/Charts';
import { SeverityBadge, StatusPill } from '../components/StatusPill';

type RangeMode = 'daily' | 'weekly';

export default function HistoryPage() {
  const { refreshKey } = useApp();
  const [mode, setMode] = React.useState<RangeMode>('daily');
  const [records, setRecords] = React.useState<StoredRecord[]>([]);
  const [healthHist, setHealthHist] = React.useState<HealthHistoryResponse | null>(null);
  const [faults, setFaults] = React.useState<Fault[]>([]);
  const [live, setLive] = React.useState<LiveMonitoringResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const hours = mode === 'daily' ? 24 : 24 * 7;
      const days = mode === 'daily' ? 1 : 7;
      const [hist, health, faultRes, liveRes] = await Promise.all([
        api.history({ hours, limit: mode === 'daily' ? 300 : 1000 }),
        api.healthHistory({ days, limit: 500 }),
        api.faults('all'),
        api.live(),
      ]);
      // history returns newest-first sometimes; sort ascending for charts
      const recs = [...(hist.records || [])].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
      setRecords(recs);
      setHealthHist(health);
      setFaults(faultRes.faults || []);
      setLive(liveRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load history.');
    } finally {
      setLoading(false);
    }
  }, [mode]);

  React.useEffect(() => { void load(); }, [load, refreshKey]);

  const avg = (arr: (number | null | undefined)[]) => {
    const vals = arr.filter((v): v is number => typeof v === 'number' && Number.isFinite(v));
    if (!vals.length) return null;
    return vals.reduce((a, b) => a + b, 0) / vals.length;
  };

  const avgCpu = avg(records.map((r) => r.cpu_usage as number | null));
  const avgRam = avg(records.map((r) => r.ram_usage as number | null));
  const avgStorage = avg(records.map((r) => r.storage_usage as number | null));
  const avgTemp = avg(records.map((r) => r.temperature_c as number | null));
  const avgHealth = avg((healthHist?.scores || []).map((s) => s.score));

  const current = live?.reading;
  const currentHealth = live?.health?.score ?? null;

  const trend = healthHist?.trend || 'insufficient_data';
  const TrendIcon = trend === 'improving' ? TrendingUp : trend === 'declining' ? TrendingDown : Minus;
  const trendColor = trend === 'improving' ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-900/40' : trend === 'declining' ? 'text-rose-600 dark:text-rose-400 bg-rose-100 dark:bg-rose-900/40' : 'text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-navy-700';
  const trendLabel = trend === 'insufficient_data' ? 'Insufficient data' : trend.charAt(0).toUpperCase() + trend.slice(1);

  // Repeated abnormal patterns: count faults by type
  const faultCounts = React.useMemo(() => {
    const map = new Map<string, { name: string; type: string; count: number; last: string; severity: string }>();
    for (const f of faults) {
      const key = f.type || f.name;
      const existing = map.get(key);
      if (!existing) map.set(key, { name: f.name, type: f.type, count: 1, last: f.detected_at, severity: f.severity });
      else {
        existing.count += 1;
        if (new Date(f.detected_at) > new Date(existing.last)) existing.last = f.detected_at;
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [faults]);

  // downsample labels for readability
  const sampleLabel = (iso: string) => {
    const d = new Date(iso);
    return mode === 'daily' ? d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : d.toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit' });
  };
  const labels = records.map((r) => sampleLabel(String(r.timestamp)));
  const healthScores = [...(healthHist?.scores || [])].sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
  const healthLabels = healthScores.map((s) => sampleLabel(s.timestamp));

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="page-title">Historical Performance</h2>
          <p className="page-subtitle">Review trends, compare current vs historical averages, and spot repeated abnormal patterns.</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-lg bg-slate-100 dark:bg-navy-800 p-1">
            {(['daily', 'weekly'] as const).map((m) => (
              <button key={m} onClick={() => setMode(m)} className={`px-3 py-1.5 rounded-md text-sm font-medium capitalize transition-colors ${mode === m ? 'bg-white dark:bg-navy-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700'}`}>
                {m === 'daily' ? 'Daily (24h)' : 'Weekly (7d)'}
              </button>
            ))}
          </div>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {loading ? <Loading label="Loading historical data..." /> : (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
            <div className="card p-5">
              <div className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">Health trend</div>
              <div className="mt-3 flex items-center gap-3">
                <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${trendColor}`}><TrendIcon className="w-5 h-5" /></div>
                <div>
                  <div className="text-lg font-bold text-slate-900 dark:text-white">{trendLabel}</div>
                  <div className="text-xs text-slate-500 dark:text-slate-400">Based on health score history</div>
                </div>
              </div>
            </div>
            <CompareCard label="CPU usage" current={current?.cpu_usage} average={avgCpu} unit="%" />
            <CompareCard label="RAM usage" current={current?.ram_usage} average={avgRam} unit="%" />
            <CompareCard label="Storage usage" current={current?.storage_usage} average={avgStorage} unit="%" />
            <CompareCard label="Temperature" current={current?.temperature_c} average={avgTemp} unit="°C" />
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Resource usage trends</h3>
                  <p className="card-subtitle">CPU, RAM, storage, and temperature over the selected {mode === 'daily' ? '24-hour' : '7-day'} window.</p>
                </div>
              </div>
              <div className="p-5">
                {records.length < 2 ? <EmptyChart message="Not enough monitoring records in this period. Keep monitoring running to build history." /> : (
                  <LineChart
                    labels={labels}
                    height={320}
                    yMax={100}
                    yLabel="Usage %"
                    y2Label="°C"
                    y2Max={120}
                    series={[
                      { label: 'CPU %', data: records.map((r) => numOrNull(r.cpu_usage)), color: '#3b82f6', fill: false },
                      { label: 'RAM %', data: records.map((r) => numOrNull(r.ram_usage)), color: '#8b5cf6', fill: false },
                      { label: 'Storage %', data: records.map((r) => numOrNull(r.storage_usage)), color: '#10b981', fill: false },
                      { label: 'Temperature °C', data: records.map((r) => numOrNull(r.temperature_c)), color: '#f59e0b', yAxisID: 'y2' },
                    ]}
                  />
                )}
              </div>
            </div>

            <div className="card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Health score history</h3>
                  <p className="card-subtitle">Stored health scores over time. Current score: {currentHealth ?? '—'}.</p>
                </div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Avg: {avgHealth == null ? '—' : avgHealth.toFixed(1)}</div>
              </div>
              <div className="p-5">
                {healthScores.length < 2 ? <EmptyChart message="Not enough health score history yet. Scores are stored as monitoring runs." /> : (
                  <LineChart
                    labels={healthLabels}
                    height={320}
                    yMax={100}
                    yLabel="Score"
                    series={[
                      { label: 'Health score', data: healthScores.map((s) => s.score), color: '#2563eb', fill: true },
                    ]}
                  />
                )}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
            <div className="xl:col-span-5 card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Repeated abnormal patterns</h3>
                  <p className="card-subtitle">Historical fault counts by type (all time records returned by API).</p>
                </div>
              </div>
              <div className="p-4">
                {faultCounts.length === 0 ? (
                  <div className="py-8 text-center text-sm text-slate-500 dark:text-slate-400">No fault history found.</div>
                ) : (
                  <div className="space-y-3">
                    {faultCounts.slice(0, 8).map((f) => (
                      <div key={f.type} className="flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center justify-between gap-3">
                            <div className="min-w-0">
                              <div className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{f.name}</div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400">{f.type} · last {new Date(f.last).toLocaleString()}</div>
                            </div>
                            <div className="flex items-center gap-2 flex-shrink-0">
                              <SeverityBadge severity={f.severity} />
                              <span className="text-sm font-semibold text-slate-800 dark:text-slate-100 w-8 text-right">{f.count}</span>
                            </div>
                          </div>
                          <div className="mt-2 h-1.5 rounded-full bg-slate-100 dark:bg-navy-700 overflow-hidden">
                            <div className="h-full bg-brand-500 rounded-full" style={{ width: `${Math.min(100, (f.count / Math.max(1, faultCounts[0].count)) * 100)}%` }} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="xl:col-span-7 card">
              <div className="card-header">
                <div>
                  <h3 className="card-title">Recent monitoring records</h3>
                  <p className="card-subtitle">Most recent stored readings in the selected period ({records.length} loaded).</p>
                </div>
              </div>
              <div className="table-wrap max-h-[420px] overflow-auto">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Timestamp</th>
                      <th>CPU</th>
                      <th>RAM</th>
                      <th>Storage</th>
                      <th>Temp</th>
                      <th>Battery</th>
                      <th>Disk R/W</th>
                    </tr>
                  </thead>
                  <tbody>
                    {records.length === 0 ? (
                      <tr><td colSpan={7} className="text-center py-10 text-slate-500 dark:text-slate-400">No monitoring records found for this period.</td></tr>
                    ) : [...records].reverse().slice(0, 100).map((r, i) => (
                      <tr key={String(r.record_id ?? `${r.timestamp}-${i}`)}>
                        <td className="text-xs whitespace-nowrap">{new Date(String(r.timestamp)).toLocaleString()}</td>
                        <td>{fmtMaybe(r.cpu_usage, '%')}</td>
                        <td>{fmtMaybe(r.ram_usage, '%')}</td>
                        <td>{fmtMaybe(r.storage_usage, '%')}</td>
                        <td>{fmtMaybe(r.temperature_c, '°C')}</td>
                        <td>{fmtMaybe(r.battery_percent, '%')}</td>
                        <td className="text-xs whitespace-nowrap">{formatBytesPair(r.disk_read_bps as number | null, r.disk_write_bps as number | null)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function CompareCard({ label, current, average, unit }: { label: string; current: number | null | undefined; average: number | null; unit: string }) {
  const cur = typeof current === 'number' ? current : null;
  const delta = cur != null && average != null ? cur - average : null;
  const deltaText = delta == null ? '—' : `${delta > 0 ? '+' : ''}${delta.toFixed(1)}${unit} vs avg`;
  const deltaColor = delta == null ? 'text-slate-500' : delta > 5 ? 'text-amber-600 dark:text-amber-400' : delta < -5 ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400';
  return (
    <div className="card p-5">
      <div className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-2 flex items-end justify-between gap-3">
        <div>
          <div className="text-2xl font-bold text-slate-900 dark:text-white">{cur == null ? <span className="text-slate-400 text-base font-medium">Unavailable</span> : `${cur.toFixed(1)}${unit}`}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Current</div>
        </div>
        <div className="text-right">
          <div className="text-sm font-semibold text-slate-700 dark:text-slate-200">{average == null ? '—' : `${average.toFixed(1)}${unit}`}</div>
          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Historical avg</div>
        </div>
      </div>
      <div className={`mt-3 text-xs font-medium ${deltaColor}`}>{deltaText}</div>
    </div>
  );
}

function EmptyChart({ message }: { message: string }) {
  return <div className="h-[320px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-navy-700 rounded-lg px-6 text-center">{message}</div>;
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}
function fmtMaybe(v: unknown, suffix: string): string {
  return typeof v === 'number' && Number.isFinite(v) ? `${v.toFixed(1)}${suffix}` : '—';
}
function formatBytesPair(r: number | null, w: number | null): string {
  const fmt = (n: number | null) => {
    if (n == null || !Number.isFinite(n)) return '—';
    if (n < 1024) return `${n.toFixed(0)}B/s`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB/s`;
    return `${(n / (1024 * 1024)).toFixed(1)}MB/s`;
  };
  return `${fmt(r)} / ${fmt(w)}`;
}
