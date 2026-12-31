import React from 'react';
import { Play, Pause, RotateCcw, Cpu, MemoryStick, HardDrive, Thermometer, BatteryCharging, Network, Clock, Activity, Server } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { api, formatBytesPerSec, formatMbps, formatNum, formatPct, formatUptime, timeAgo } from '../api';
import type { LiveMonitoringResponse, DeviceProcess, Reading } from '../types';
import MetricCard from '../components/MetricCard';
import { LineChart } from '../components/Charts';
import Loading from '../components/Loading';
import ErrorBanner from '../components/ErrorBanner';
import { Unavailable } from '../components/StatusPill';

interface Pt { t: string; cpu: number | null; ram: number | null; disk: number | null; temp: number | null; netDown: number | null; netUp: number | null; }

export default function LiveMonitoringPage() {
  const { settings, refreshKey, pushToast } = useApp();
  const [live, setLive] = React.useState<LiveMonitoringResponse | null>(null);
  const [processes, setProcesses] = React.useState<DeviceProcess[]>([]);
  const [procTime, setProcTime] = React.useState<string | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [series, setSeries] = React.useState<Pt[]>([]);

  const load = React.useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [l, p] = await Promise.all([api.live(), api.processes(12)]);
      setLive(l);
      setProcesses(p.processes || []);
      setProcTime(p.timestamp);
      const r = l.reading;
      if (r) {
        setSeries((prev) => [...prev, {
          t: new Date(r.timestamp).toLocaleTimeString(),
          cpu: r.cpu_usage,
          ram: r.ram_usage,
          disk: r.disk_activity,
          temp: r.temperature_c,
          netDown: r.net_download_bps == null ? null : (r.net_download_bps * 8) / 1_000_000,
          netUp: r.net_upload_bps == null ? null : (r.net_upload_bps * 8) / 1_000_000,
        }].slice(-40));
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load live monitoring data.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => { void load(); }, [load, refreshKey]);
  React.useEffect(() => {
    const interval = settings?.interval_ms ?? 5000;
    if (settings && settings.auto_refresh === false) return;
    const t = window.setInterval(() => void load(true), interval);
    return () => window.clearInterval(t);
  }, [load, settings?.interval_ms, settings?.auto_refresh, settings]);

  const control = async (action: 'start' | 'pause' | 'resume' | 'collect_now') => {
    setBusy(action);
    try {
      await api.control(action);
      pushToast('success', action === 'collect_now' ? 'Manual sample collected.' : `Monitoring ${action}ed.`);
      await load(true);
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Action failed.');
    } finally { setBusy(null); }
  };

  if (loading && !live) return <Loading label="Loading live monitoring..." />;
  if (error && !live) return <ErrorBanner message={error} onRetry={() => void load()} />;

  const r = live?.reading ?? null;
  const mon = live?.monitoring;

  return (
    <div className="space-y-6">
      <div className="flex flex-col xl:flex-row xl:items-end justify-between gap-4">
        <div>
          <h2 className="page-title">Live System Monitoring</h2>
          <p className="page-subtitle">
            {r ? <>Live reading from {new Date(r.timestamp).toLocaleString()} ({timeAgo(r.timestamp)}). Auto-refresh {settings?.auto_refresh ? `on (${((settings?.interval_ms ?? 5000) / 1000).toFixed(0)}s)` : 'off'}.</> : 'No reading available yet.'}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button className="btn-secondary" onClick={() => void control('collect_now')} disabled={!!busy}><RotateCcw className={`w-4 h-4 ${busy === 'collect_now' ? 'animate-spin' : ''}`} />Collect now</button>
          {mon?.running && !mon.paused ? (
            <button className="btn-secondary" onClick={() => void control('pause')} disabled={!!busy}><Pause className="w-4 h-4" />Pause</button>
          ) : mon?.paused ? (
            <button className="btn-primary" onClick={() => void control('resume')} disabled={!!busy}><Play className="w-4 h-4" />Resume</button>
          ) : (
            <button className="btn-primary" onClick={() => void control('start')} disabled={!!busy}><Play className="w-4 h-4" />Start</button>
          )}
        </div>
      </div>
      {error && <ErrorBanner message={error} onRetry={() => void load()} />}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <MetricCard title="CPU Usage" value={formatPct(r?.cpu_usage)} subtitle={r?.cpu_cores ? `${r.cpu_cores} cores${r.cpu_frequency_mhz ? `, ${Math.round(r.cpu_frequency_mhz)} MHz` : ''}` : 'Aggregate CPU'} icon={<Cpu className="w-5 h-5" />} tone={tone(r?.cpu_usage, 60, 85)} />
        <MetricCard title="RAM Usage" value={formatPct(r?.ram_usage)} subtitle={r?.ram_used_gb != null ? `${formatNum(r.ram_used_gb, 2)} / ${formatNum(r.ram_total_gb, 2)} GB` : 'Memory'} icon={<MemoryStick className="w-5 h-5" />} tone={tone(r?.ram_usage, 65, 85)} footer={r?.ram_available_gb != null ? `${formatNum(r.ram_available_gb, 2)} GB available` : undefined} />
        <MetricCard title="Disk Read/Write" value={r?.disk_read_bps == null && r?.disk_write_bps == null ? 'Unavailable' : formatBytesPerSec((r?.disk_read_bps || 0) + (r?.disk_write_bps || 0))} subtitle={`Read ${formatBytesPerSec(r?.disk_read_bps)} · Write ${formatBytesPerSec(r?.disk_write_bps)}`} icon={<HardDrive className="w-5 h-5" />} tone="info" footer={r?.disk_activity != null ? `Activity ${formatPct(r.disk_activity)}` : 'Disk busy % unavailable'} />
        <MetricCard title="Storage Used" value={formatPct(r?.storage_usage)} subtitle={r?.storage_free_gb != null ? `${formatNum(r.storage_free_gb, 2)} GB free of ${formatNum(r.storage_total_gb, 2)} GB` : 'Primary disk'} icon={<Server className="w-5 h-5" />} tone={tone(r?.storage_usage, 75, 90)} />
        <MetricCard title="Temperature" value={r?.temperature_c == null ? 'Unavailable' : `${formatNum(r.temperature_c, 1)} °C`} subtitle={r?.temperature_source || 'No sensor exposed'} icon={<Thermometer className="w-5 h-5" />} tone={tone(r?.temperature_c, 70, 85)} />
        <MetricCard title="Battery" value={!r?.battery_available || r?.battery_percent == null ? 'Unavailable' : `${formatNum(r.battery_percent, 0)}%`} subtitle={!r?.battery_available ? 'No battery / desktop' : `${r.battery_charging ? 'Charging' : r.battery_plugged ? 'Plugged in' : 'Discharging'}${r.battery_health != null ? ` · Health ${formatPct(r.battery_health, 0)}` : ''}`} icon={<BatteryCharging className="w-5 h-5" />} tone={!r?.battery_available ? 'default' : (r.battery_percent ?? 100) <= 20 ? 'bad' : (r.battery_percent ?? 100) <= 35 ? 'warn' : 'good'} />
        <MetricCard title="Network" value={r?.network_connected == null ? 'Unavailable' : r.network_connected ? 'Connected' : 'Disconnected'} subtitle={`Down ${formatMbps(r?.net_download_bps)} · Up ${formatMbps(r?.net_upload_bps)}`} icon={<Network className="w-5 h-5" />} tone={r?.network_connected === false ? 'warn' : 'info'} />
        <MetricCard title="Uptime / Processes" value={formatUptime(r?.uptime_seconds)} subtitle={r?.process_count != null ? `${r.process_count} processes running` : 'Process count unavailable'} icon={<Clock className="w-5 h-5" />} tone="default" footer={r?.top_process_name ? `Top CPU: ${r.top_process_name} (${formatPct(r.top_process_cpu)})` : undefined} />
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-8 card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Live Metric Chart</h3>
              <p className="card-subtitle">CPU, RAM, disk activity, and temperature over recent collected samples.</p>
            </div>
          </div>
          <div className="p-5">
            {series.length < 2 ? (
              <div className="h-[320px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-navy-700 rounded-lg">Collecting samples…</div>
            ) : (
              <LineChart
                height={320}
                labels={series.map((p) => p.t)}
                yMax={100}
                yLabel="Usage / %"
                y2Label="°C"
                y2Max={120}
                series={[
                  { label: 'CPU %', data: series.map((p) => p.cpu), color: '#3b82f6', fill: true },
                  { label: 'RAM %', data: series.map((p) => p.ram), color: '#8b5cf6', fill: false },
                  { label: 'Disk activity %', data: series.map((p) => p.disk), color: '#10b981', fill: false },
                  { label: 'Temperature °C', data: series.map((p) => p.temp), color: '#f59e0b', yAxisID: 'y2' },
                ]}
              />
            )}
          </div>
        </div>

        <div className="xl:col-span-4 card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Network Throughput</h3>
              <p className="card-subtitle">Download/upload rate (Mbps) from recent samples.</p>
            </div>
          </div>
          <div className="p-5">
            {series.length < 2 ? (
              <div className="h-[320px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-navy-700 rounded-lg">Collecting samples…</div>
            ) : (
              <LineChart
                height={320}
                labels={series.map((p) => p.t)}
                yMin={0}
                yLabel="Mbps"
                series={[
                  { label: 'Download Mbps', data: series.map((p) => p.netDown), color: '#06b6d4', fill: true },
                  { label: 'Upload Mbps', data: series.map((p) => p.netUp), color: '#f97316', fill: false },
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
              <h3 className="card-title">Device & Sensor Details</h3>
              <p className="card-subtitle">All monitored attributes from the latest reading.</p>
            </div>
          </div>
          <div className="p-5">
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-sm">
              <Detail label="Device name" value={r?.device?.name} />
              <Detail label="Operating system" value={r?.device?.os ? `${r.device.os} ${r.device.os_version || ''}` : null} />
              <Detail label="Processor" value={r?.device?.processor} />
              <Detail label="Architecture" value={r?.device?.architecture} />
              <Detail label="CPU cores" value={r?.cpu_cores != null ? String(r.cpu_cores) : null} />
              <Detail label="CPU frequency" value={r?.cpu_frequency_mhz != null ? `${Math.round(r.cpu_frequency_mhz)} MHz` : null} />
              <Detail label="RAM total" value={r?.ram_total_gb != null ? `${formatNum(r.ram_total_gb, 2)} GB` : null} />
              <Detail label="RAM used" value={r?.ram_used_gb != null ? `${formatNum(r.ram_used_gb, 2)} GB` : null} />
              <Detail label="RAM available" value={r?.ram_available_gb != null ? `${formatNum(r.ram_available_gb, 2)} GB` : null} />
              <Detail label="Storage total" value={r?.storage_total_gb != null ? `${formatNum(r.storage_total_gb, 2)} GB` : null} />
              <Detail label="Storage free" value={r?.storage_free_gb != null ? `${formatNum(r.storage_free_gb, 2)} GB` : null} />
              <Detail label="Disk read" value={r?.disk_read_bps != null ? formatBytesPerSec(r.disk_read_bps) : null} />
              <Detail label="Disk write" value={r?.disk_write_bps != null ? formatBytesPerSec(r.disk_write_bps) : null} />
              <Detail label="Disk activity" value={r?.disk_activity != null ? formatPct(r.disk_activity) : null} />
              <Detail label="Temperature" value={r?.temperature_c != null ? `${formatNum(r.temperature_c, 1)} °C` : null} />
              <Detail label="Temp source" value={r?.temperature_source} />
              <Detail label="Battery percent" value={r?.battery_percent != null ? `${formatNum(r.battery_percent, 0)}%` : null} />
              <Detail label="Battery charging" value={r?.battery_charging == null ? null : r.battery_charging ? 'Yes' : 'No'} />
              <Detail label="Battery health" value={r?.battery_health != null ? formatPct(r.battery_health, 0) : null} />
              <Detail label="Network connected" value={r?.network_connected == null ? null : r.network_connected ? 'Yes' : 'No'} />
              <Detail label="Download speed" value={r?.net_download_bps != null ? formatMbps(r.net_download_bps) : null} />
              <Detail label="Upload speed" value={r?.net_upload_bps != null ? formatMbps(r.net_upload_bps) : null} />
              <Detail label="Uptime" value={r?.uptime_seconds != null ? formatUptime(r.uptime_seconds) : null} />
              <Detail label="Process count" value={r?.process_count != null ? String(r.process_count) : null} />
            </dl>
            {r?.unavailable_sensors && r.unavailable_sensors.length > 0 && (
              <div className="mt-5 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 text-xs text-amber-800 dark:text-amber-300">
                <span className="font-semibold">Unavailable sensors:</span> {r.unavailable_sensors.join(', ')}. These are not fabricated.
              </div>
            )}
          </div>
        </div>

        <div className="xl:col-span-7 card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Top Processes</h3>
              <p className="card-subtitle">Highest resource-consuming processes from the live collector{procTime ? ` (${timeAgo(procTime)})` : ''}.</p>
            </div>
          </div>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>PID</th>
                  <th>Process</th>
                  <th>CPU %</th>
                  <th>Memory %</th>
                  <th>Memory (MB)</th>
                </tr>
              </thead>
              <tbody>
                {processes.length === 0 ? (
                  <tr><td colSpan={5} className="text-center py-10 text-slate-500 dark:text-slate-400">No process data available.</td></tr>
                ) : processes.map((p) => (
                  <tr key={`${p.pid}-${p.name}`}>
                    <td className="font-mono text-xs text-slate-500 dark:text-slate-400">{p.pid}</td>
                    <td className="font-medium text-slate-800 dark:text-slate-100">{p.name}</td>
                    <td>{p.cpu_percent == null ? <Unavailable /> : <span className={p.cpu_percent >= 50 ? 'text-amber-600 dark:text-amber-400 font-medium' : ''}>{p.cpu_percent.toFixed(1)}%</span>}</td>
                    <td>{p.memory_percent == null ? <Unavailable /> : `${p.memory_percent.toFixed(1)}%`}</td>
                    <td>{p.memory_mb == null ? <Unavailable /> : p.memory_mb.toFixed(1)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="flex items-start justify-between gap-3 py-1.5 border-b border-slate-100 dark:border-navy-700/50">
      <dt className="text-slate-500 dark:text-slate-400">{label}</dt>
      <dd className="font-medium text-slate-800 dark:text-slate-100 text-right break-words">{value || <Unavailable />}</dd>
    </div>
  );
}

function tone(value: number | null | undefined, warn: number, bad: number): 'default' | 'good' | 'warn' | 'bad' | 'info' {
  if (value == null || !Number.isFinite(value)) return 'default';
  if (value >= bad) return 'bad';
  if (value >= warn) return 'warn';
  return 'good';
}
