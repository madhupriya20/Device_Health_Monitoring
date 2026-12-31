import React from 'react';
import {
  Cpu, MemoryStick, HardDrive, Thermometer, BatteryCharging, Wifi, Activity, Play, Pause, RotateCcw,
  AlertTriangle, Gauge, ShieldAlert, Clock, Server, ArrowRight,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { api, formatBytesPerSec, formatMbps, formatNum, formatPct, formatUptime, timeAgo } from '../api';
import type { Alert, Fault, LiveMonitoringResponse, Reading, Recommendation } from '../types';
import HealthGauge from '../components/HealthGauge';
import MetricCard from '../components/MetricCard';
import { RiskBadge, StatusPill, Unavailable } from '../components/StatusPill';
import { LineChart } from '../components/Charts';
import AlertItem from '../components/AlertItem';
import Loading from '../components/Loading';
import ErrorBanner from '../components/ErrorBanner';

interface ChartPoint { t: string; cpu: number | null; ram: number | null; temp: number | null; }

export default function DashboardPage() {
  const { settings, refreshKey, pushToast } = useApp();
  const [live, setLive] = React.useState<LiveMonitoringResponse | null>(null);
  const [alerts, setAlerts] = React.useState<Alert[]>([]);
  const [faults, setFaults] = React.useState<Fault[]>([]);
  const [recs, setRecs] = React.useState<Recommendation[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [actionBusy, setActionBusy] = React.useState<string | null>(null);
  const [chart, setChart] = React.useState<ChartPoint[]>([]);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [liveRes, alertsRes, faultsRes, recsRes] = await Promise.all([
        api.live(),
        api.alerts({ limit: 6 }),
        api.faults('active'),
        api.recommendations(6),
      ]);
      setLive(liveRes);
      setAlerts(alertsRes.alerts || []);
      setFaults((faultsRes.faults || []).slice(0, 6));
      setRecs((recsRes.recommendations || []).slice(0, 6));
      const r = liveRes.reading;
      if (r) {
        const pt: ChartPoint = {
          t: new Date(r.timestamp).toLocaleTimeString(),
          cpu: r.cpu_usage,
          ram: r.ram_usage,
          temp: r.temperature_c,
        };
        setChart((prev) => {
          const next = [...prev, pt];
          return next.slice(-30);
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard data.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => { void load(); }, [load, refreshKey]);

  React.useEffect(() => {
    const interval = settings?.interval_ms ?? 5000;
    if (settings && settings.auto_refresh === false) return;
    const t = window.setInterval(() => { void load(true); }, interval);
    return () => window.clearInterval(t);
  }, [load, settings?.interval_ms, settings?.auto_refresh, settings]);

  const doControl = async (action: 'start' | 'pause' | 'resume' | 'collect_now') => {
    setActionBusy(action);
    try {
      await api.control(action);
      pushToast('success', action === 'collect_now' ? 'Collected a new reading.' : `Monitoring ${action}ed.`);
      await load(true);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Control action failed.');
    } finally {
      setActionBusy(null);
    }
  };

  if (loading && !live) return <Loading label="Loading dashboard..." />;
  if (error && !live) return <ErrorBanner message={error} onRetry={() => void load()} />;

  const r = live?.reading ?? null;
  const health = live?.health;
  const risk = live?.risk;
  const mon = live?.monitoring;

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="page-title">System Health Dashboard</h2>
            {risk && <RiskBadge level={risk.level} />}
          </div>
          <p className="page-subtitle">
            {r ? <>Last reading {timeAgo(r.timestamp)} ({new Date(r.timestamp).toLocaleString()}) · Device: {r.device?.name || 'Unknown'}</> : 'No readings collected yet. Start monitoring to collect real system data.'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button className="btn-secondary" onClick={() => void doControl('collect_now')} disabled={!!actionBusy}><RotateCcw className={`w-4 h-4 ${actionBusy === 'collect_now' ? 'animate-spin' : ''}`} />Collect now</button>
          {mon?.running && !mon.paused ? (
            <button className="btn-secondary" onClick={() => void doControl('pause')} disabled={!!actionBusy}><Pause className="w-4 h-4" />Pause</button>
          ) : mon?.paused ? (
            <button className="btn-primary" onClick={() => void doControl('resume')} disabled={!!actionBusy}><Play className="w-4 h-4" />Resume</button>
          ) : (
            <button className="btn-primary" onClick={() => void doControl('start')} disabled={!!actionBusy}><Play className="w-4 h-4" />Start monitoring</button>
          )}
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}

      {/* Row 1: health + metrics */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-4 card p-6 flex flex-col items-center justify-center">
          <div className="w-full flex items-center justify-between mb-2">
            <div>
              <h3 className="card-title">Overall Health Score</h3>
              <p className="card-subtitle">Transparent penalty-based score (0–100)</p>
            </div>
            <span className={`badge ${health?.classification === 'Good' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : health?.classification === 'Moderate' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300'}`}>
              {health?.classification || '—'}
            </span>
          </div>
          <HealthGauge score={health?.score ?? null} classification={health?.classification} />
          <div className="mt-5 w-full grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-lg bg-slate-50 dark:bg-navy-900/40 p-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">Risk level</div>
              <div className="mt-1 font-semibold text-slate-800 dark:text-slate-100">{risk?.level || '—'}</div>
            </div>
            <div className="rounded-lg bg-slate-50 dark:bg-navy-900/40 p-3">
              <div className="text-xs text-slate-500 dark:text-slate-400">Active faults</div>
              <div className="mt-1 font-semibold text-slate-800 dark:text-slate-100">{faults.filter((f) => f.status === 'Active').length}</div>
            </div>
          </div>
        </div>

        <div className="xl:col-span-8 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          <MetricCard title="CPU Usage" value={formatPct(r?.cpu_usage)} subtitle={r?.cpu_cores ? `${r.cpu_cores} cores${r.cpu_frequency_mhz ? ` @ ${Math.round(r.cpu_frequency_mhz)} MHz` : ''}` : 'Processor load'} icon={<Cpu className="w-5 h-5" />} tone={toneFor(r?.cpu_usage, 60, 85)} footer={r?.top_process_name ? `Top: ${r.top_process_name} (${formatPct(r.top_process_cpu)})` : undefined} />
          <MetricCard title="RAM Usage" value={formatPct(r?.ram_usage)} subtitle={r?.ram_used_gb != null && r?.ram_total_gb != null ? `${formatNum(r.ram_used_gb, 1)} / ${formatNum(r.ram_total_gb, 1)} GB used` : 'Memory usage'} icon={<MemoryStick className="w-5 h-5" />} tone={toneFor(r?.ram_usage, 65, 85)} footer={r?.ram_available_gb != null ? `${formatNum(r.ram_available_gb, 1)} GB available` : undefined} />
          <MetricCard title="Disk Activity" value={r?.disk_activity == null ? 'Unavailable' : formatPct(r.disk_activity)} subtitle={r?.disk_read_bps != null || r?.disk_write_bps != null ? `R ${formatBytesPerSec(r?.disk_read_bps)} / W ${formatBytesPerSec(r?.disk_write_bps)}` : 'Read/write throughput'} icon={<Activity className="w-5 h-5" />} tone={toneFor(r?.disk_activity, 60, 85)} />
          <MetricCard title="Storage" value={formatPct(r?.storage_usage)} subtitle={r?.storage_free_gb != null && r?.storage_total_gb != null ? `${formatNum(r.storage_free_gb, 1)} GB free of ${formatNum(r.storage_total_gb, 1)} GB` : 'Primary disk usage'} icon={<HardDrive className="w-5 h-5" />} tone={toneFor(r?.storage_usage, 75, 90)} />
          <MetricCard title="Temperature" value={r?.temperature_c == null ? 'Unavailable' : `${formatNum(r.temperature_c, 1)} °C`} subtitle={r?.temperature_source || (r?.temperature_c == null ? 'No temperature sensor exposed by OS' : 'System temperature')} icon={<Thermometer className="w-5 h-5" />} tone={toneFor(r?.temperature_c, 70, 85)} />
          <MetricCard title="Battery" value={!r?.battery_available || r?.battery_percent == null ? 'Unavailable' : `${formatNum(r.battery_percent, 0)}%`} subtitle={!r?.battery_available ? 'No battery detected (desktop/AC)' : r?.battery_charging ? 'Charging' : r?.battery_plugged ? 'Plugged in' : 'On battery'} icon={<BatteryCharging className="w-5 h-5" />} tone={batteryTone(r)} footer={r?.battery_health != null ? `Health: ${formatPct(r.battery_health, 0)}` : undefined} />
          <MetricCard title="Network" value={r?.network_connected == null ? 'Unavailable' : r.network_connected ? 'Connected' : 'Disconnected'} subtitle={r?.net_download_bps != null || r?.net_upload_bps != null ? `↓ ${formatMbps(r?.net_download_bps)} / ↑ ${formatMbps(r?.net_upload_bps)}` : 'No throughput sample'} icon={<Wifi className="w-5 h-5" />} tone={r?.network_connected === false ? 'warn' : 'info'} />
          <MetricCard title="System Uptime" value={formatUptime(r?.uptime_seconds)} subtitle={r?.process_count != null ? `${r.process_count} running processes` : 'Process count unavailable'} icon={<Clock className="w-5 h-5" />} tone="default" footer={r?.device?.os ? `${r.device.os} ${r.device.os_version || ''}` : undefined} />
        </div>
      </div>

      {/* Row 2: chart + risk/summary */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Live Performance Trends</h3>
              <p className="card-subtitle">Recent CPU, RAM, and temperature readings from real monitoring samples (this session view).</p>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">Auto-refresh: {settings?.auto_refresh ? `every ${(settings.interval_ms / 1000).toFixed(0)}s` : 'off'}</span>
          </div>
          <div className="p-5">
            {chart.length < 2 ? (
              <div className="h-[280px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-navy-700 rounded-lg">
                Collecting samples… charts appear after a few readings.
              </div>
            ) : (
              <LineChart
                labels={chart.map((p) => p.t)}
                series={[
                  { label: 'CPU %', data: chart.map((p) => p.cpu), color: '#3b82f6', fill: true },
                  { label: 'RAM %', data: chart.map((p) => p.ram), color: '#8b5cf6', fill: true },
                  { label: 'Temp °C', data: chart.map((p) => p.temp), color: '#f59e0b', yAxisID: 'y2' },
                ]}
                yMax={100}
                yLabel="Usage %"
                y2Label="°C"
                y2Max={120}
              />
            )}
          </div>
        </div>

        <div className="xl:col-span-4 space-y-6">
          <div className="card p-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="card-title">Risk Assessment</h3>
                <p className="card-subtitle">Combined rule + ML basis</p>
              </div>
              <ShieldAlert className="w-5 h-5 text-slate-400" />
            </div>
            <div className="mt-4">
              {risk ? <RiskBadge level={risk.level} /> : <span className="text-sm text-slate-500">No risk data</span>}
            </div>
            <p className="mt-4 text-sm text-slate-600 dark:text-slate-300 leading-relaxed">{risk?.explanation || 'Risk explanation will appear after readings are collected.'}</p>
            <div className="mt-4 space-y-2 text-xs">
              <Row label="Health score basis" value={risk ? String(risk.basis.health_score) : '—'} />
              <Row label="Rule-based faults" value={risk ? String(risk.basis.rule_based_faults) : '—'} />
              <Row label="ML risk" value={risk?.basis.ml_risk || 'Untrained / none'} />
              <Row label="ML status" value={risk?.basis.ml_status || '—'} />
            </div>
          </div>

          <div className="card p-5">
            <h3 className="card-title">Device Status</h3>
            <div className="mt-4 space-y-2 text-sm">
              <Row label="Device" value={r?.device?.name || 'Unknown'} />
              <Row label="OS" value={r?.device?.os ? `${r.device.os} ${r.device.os_version || ''}`.trim() : 'Unknown'} />
              <Row label="Processor" value={r?.device?.processor || 'Unknown'} />
              <Row label="Monitoring" value={mon?.running ? (mon.paused ? 'Paused' : 'Running') : 'Stopped'} />
              <Row label="Interval" value={mon ? `${(mon.interval_ms / 1000).toFixed(1)}s` : '—'} />
              <Row label="Samples collected" value={mon ? String(mon.total_collected ?? mon.cycles ?? '—') : '—'} />
            </div>
            {r?.unavailable_sensors && r.unavailable_sensors.length > 0 && (
              <div className="mt-4 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40">
                <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">Unavailable sensors</div>
                <div className="text-xs text-amber-700 dark:text-amber-400 mt-1">{r.unavailable_sensors.join(', ')}. Values are shown as Unavailable, never fabricated.</div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 3: alerts + faults + recommendations */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-4 card">
          <div className="card-header">
            <div><h3 className="card-title">Recent Alerts</h3><p className="card-subtitle">Latest notifications from rules and ML</p></div>
            <Link to="/alerts" className="text-xs font-medium text-brand-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1">View all <ArrowRight className="w-3.5 h-3.5" /></Link>
          </div>
          <div className="p-4">
            {alerts.length === 0 ? <EmptyState icon={<AlertTriangle className="w-5 h-5" />} message="No alerts yet. Alerts appear when thresholds, anomalies, or risk conditions are detected." /> :
              <div className="divide-y divide-slate-100 dark:divide-navy-700/60">{alerts.slice(0, 5).map((a) => <AlertItem key={a.alert_id} alert={a} compact />)}</div>}
          </div>
        </div>

        <div className="xl:col-span-4 card">
          <div className="card-header">
            <div><h3 className="card-title">Detected Faults</h3><p className="card-subtitle">Active rule-based faults</p></div>
            <Link to="/faults" className="text-xs font-medium text-brand-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1">View all <ArrowRight className="w-3.5 h-3.5" /></Link>
          </div>
          <div className="p-4 space-y-3">
            {faults.length === 0 ? <EmptyState icon={<ShieldAlert className="w-5 h-5" />} message="No active faults detected. This is good — or monitoring has not collected enough data yet." /> :
              faults.slice(0, 4).map((f) => (
                <div key={f.fault_id} className="p-3 rounded-lg border border-slate-100 dark:border-navy-700/60 bg-slate-50/70 dark:bg-navy-900/30">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{f.name}</div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{f.affected_component} · {f.current_reading}</div>
                    </div>
                    <StatusPill status={f.status} />
                  </div>
                </div>
              ))}
          </div>
        </div>

        <div className="xl:col-span-4 card">
          <div className="card-header">
            <div><h3 className="card-title">Maintenance Recommendations</h3><p className="card-subtitle">Actionable guidance from detected issues</p></div>
            <Link to="/reports" className="text-xs font-medium text-brand-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1">Reports <ArrowRight className="w-3.5 h-3.5" /></Link>
          </div>
          <div className="p-4 space-y-3">
            {recs.length === 0 ? <EmptyState icon={<Server className="w-5 h-5" />} message="No recommendations yet. Recommendations are generated from detected faults and risk conditions." /> :
              recs.slice(0, 5).map((rec) => (
                <div key={rec.recommendation_id} className="flex gap-3 text-sm">
                  <div className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 flex items-center justify-center flex-shrink-0 mt-0.5">
                    <WrenchIcon />
                  </div>
                  <div>
                    <p className="text-slate-700 dark:text-slate-200 leading-relaxed">{rec.suggested_action}</p>
                    <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">{new Date(rec.created_at).toLocaleString()}</p>
                  </div>
                </div>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between gap-4 py-1.5 border-b border-slate-100 dark:border-navy-700/50 last:border-0">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className="font-medium text-slate-800 dark:text-slate-100 text-right">{value}</span>
    </div>
  );
}

function EmptyState({ icon, message }: { icon: React.ReactNode; message: string }) {
  return (
    <div className="py-8 px-4 text-center">
      <div className="w-10 h-10 rounded-full bg-slate-100 dark:bg-navy-700 text-slate-400 flex items-center justify-center mx-auto mb-3">{icon}</div>
      <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">{message}</p>
    </div>
  );
}

function WrenchIcon() {
  return <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></svg>;
}

function toneFor(value: number | null | undefined, warn: number, bad: number): 'default' | 'good' | 'warn' | 'bad' | 'info' {
  if (value == null || !Number.isFinite(value)) return 'default';
  if (value >= bad) return 'bad';
  if (value >= warn) return 'warn';
  return 'good';
}

function batteryTone(r: Reading | null): 'default' | 'good' | 'warn' | 'bad' | 'info' {
  if (!r?.battery_available || r.battery_percent == null) return 'default';
  if (r.battery_percent <= 15) return 'bad';
  if (r.battery_percent <= 30) return 'warn';
  return 'good';
}
