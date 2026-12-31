import React from 'react';
import { FileDown, Save, SlidersHorizontal, FileText, Info, CheckCircle2 } from 'lucide-react';
import { api } from '../api';
import type { ReportData, Settings } from '../types';
import { useApp } from '../context/AppContext';
import Loading from '../components/Loading';
import ErrorBanner from '../components/ErrorBanner';
import { LineChart } from '../components/Charts';
import { jsPDF } from 'jspdf';
import {
  Chart as ChartJS, CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler,
} from 'chart.js';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler);

function defaultSettings(): Settings {
  return {
    interval_ms: 5000,
    auto_refresh: true,
    thresholds: {
      cpu_high: 85, ram_high: 85, storage_free_low: 15, temperature_high: 80,
      temperature_warn: 70, battery_low: 20, disk_activity_high: 85, process_count_high: 120, top_process_cpu_high: 70,
    },
  };
}

export default function ReportsSettingsPage() {
  const { settings, refreshSettings, updateSettings, pushToast } = useApp();
  const [tab, setTab] = React.useState<'reports' | 'settings'>('reports');

  // Reports state
  const [days, setDays] = React.useState(7);
  const [report, setReport] = React.useState<ReportData | null>(null);
  const [reportLoading, setReportLoading] = React.useState(false);
  const [reportError, setReportError] = React.useState<string | null>(null);
  const [pdfBusy, setPdfBusy] = React.useState(false);

  // Settings state
  const [form, setForm] = React.useState<Settings>(settings || defaultSettings());
  const [saving, setSaving] = React.useState(false);
  const [saveError, setSaveError] = React.useState<string | null>(null);

  React.useEffect(() => { if (settings) setForm(settings); }, [settings]);
  React.useEffect(() => { if (!settings) void refreshSettings(); }, [settings, refreshSettings]);

  const loadReport = async () => {
    setReportLoading(true);
    setReportError(null);
    try {
      const data = await api.report(days);
      setReport(data);
    } catch (err) {
      setReportError(err instanceof Error ? err.message : 'Failed to generate report preview.');
    } finally {
      setReportLoading(false);
    }
  };

  React.useEffect(() => { void loadReport(); }, [days]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaveError(null);
    // basic validation
    if (form.interval_ms < 2000 || form.interval_ms > 60000) { setSaveError('Interval must be between 2000 and 60000 ms.'); return; }
    const t = form.thresholds;
    const nums: Array<[string, number, number, number]> = [
      ['CPU high', t.cpu_high, 1, 100], ['RAM high', t.ram_high, 1, 100], ['Storage free low', t.storage_free_low, 0, 100],
      ['Temperature high', t.temperature_high, 1, 150], ['Temperature warn', t.temperature_warn, 1, 150], ['Battery low', t.battery_low, 0, 100],
      ['Disk activity high', t.disk_activity_high, 1, 100], ['Process count high', t.process_count_high, 1, 10000], ['Top process CPU high', t.top_process_cpu_high, 1, 100],
    ];
    for (const [name, v, min, max] of nums) {
      if (!Number.isFinite(v) || v < min || v > max) { setSaveError(`${name} must be between ${min} and ${max}.`); return; }
    }
    setSaving(true);
    try {
      await updateSettings(form);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const setThreshold = (key: keyof Settings['thresholds'], value: number) => {
    setForm((prev) => ({ ...prev, thresholds: { ...prev.thresholds, [key]: value } }));
  };

  const downloadPdf = async () => {
    if (!report) { pushToast('error', 'Load a report preview first.'); return; }
    setPdfBusy(true);
    try {
      await generatePdf(report);
      pushToast('success', 'PDF report downloaded.');
    } catch (err) {
      console.error(err);
      pushToast('error', err instanceof Error ? err.message : 'PDF generation failed.');
    } finally {
      setPdfBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="page-title">Reports & Settings</h2>
          <p className="page-subtitle">Generate a real PDF report from collected data, and configure monitoring thresholds and preferences.</p>
        </div>
        <div className="inline-flex rounded-lg bg-slate-100 dark:bg-navy-800 p-1 self-start">
          <button onClick={() => setTab('reports')} className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${tab === 'reports' ? 'bg-white dark:bg-navy-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}><span className="inline-flex items-center gap-2"><FileText className="w-4 h-4" />Reports</span></button>
          <button onClick={() => setTab('settings')} className={`px-4 py-2 rounded-md text-sm font-medium transition-colors ${tab === 'settings' ? 'bg-white dark:bg-navy-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400'}`}><span className="inline-flex items-center gap-2"><SlidersHorizontal className="w-4 h-4" />Settings</span></button>
        </div>
      </div>

      {tab === 'reports' ? (
        <div className="space-y-6">
          <div className="card p-5">
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
              <div>
                <h3 className="card-title">Generate device health report</h3>
                <p className="card-subtitle">The PDF includes device info, health score, risk, faults, recommendations, model status, and trend charts.</p>
              </div>
              <div className="flex items-center gap-3 flex-wrap">
                <label className="text-sm text-slate-600 dark:text-slate-300">
                  Period
                  <select className="input ml-2 !w-auto !py-2" value={days} onChange={(e) => setDays(Number(e.target.value))}>
                    <option value={1}>Last 1 day</option>
                    <option value={7}>Last 7 days</option>
                    <option value={30}>Last 30 days</option>
                  </select>
                </label>
                <button className="btn-secondary" onClick={() => void loadReport()} disabled={reportLoading}>Refresh preview</button>
                <button className="btn-primary" onClick={downloadPdf} disabled={pdfBusy || !report}><FileDown className="w-4 h-4" />{pdfBusy ? 'Generating PDF...' : 'Download PDF Report'}</button>
              </div>
            </div>
          </div>

          {reportError && <ErrorBanner message={reportError} onRetry={() => void loadReport()} />}
          {reportLoading ? <Loading label="Building report preview..." /> : report && (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                <PreviewStat label="Health score" value={`${report.health?.score ?? '—'}`} sub={report.health?.classification || '—'} />
                <PreviewStat label="Risk level" value={report.risk?.level || '—'} sub={report.risk?.basis?.ml_status ? `ML: ${report.risk.basis.ml_status}` : '—'} />
                <PreviewStat label="Faults in report" value={String(report.faults?.length ?? 0)} sub="Active + recorded in period" />
                <PreviewStat label="Recommendations" value={String(report.recommendations?.length ?? 0)} sub="Actionable items" />
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="card">
                  <div className="card-header"><div><h3 className="card-title">Resource trends (report period)</h3><p className="card-subtitle">Daily averages from stored monitoring records.</p></div></div>
                  <div className="p-5">
                    {(report.trends?.daily?.length || 0) < 2 ? <EmptyChart /> : (
                      <LineChart
                        labels={report.trends.daily.map((d) => d.date)}
                        series={[
                          { label: 'Avg CPU %', data: report.trends.daily.map((d) => d.avg_cpu), color: '#3b82f6' },
                          { label: 'Avg RAM %', data: report.trends.daily.map((d) => d.avg_ram), color: '#8b5cf6' },
                          { label: 'Avg Temp °C', data: report.trends.daily.map((d) => d.avg_temperature), color: '#f59e0b', yAxisID: 'y2' },
                        ]}
                        yMax={100} yLabel="%" y2Label="°C" y2Max={120} height={280}
                      />
                    )}
                  </div>
                </div>
                <div className="card">
                  <div className="card-header"><div><h3 className="card-title">Health score trend</h3><p className="card-subtitle">Stored health scores in the selected period.</p></div></div>
                  <div className="p-5">
                    {(report.trends?.health_scores?.length || 0) < 2 ? <EmptyChart /> : (
                      <LineChart
                        labels={report.trends.health_scores.map((s) => new Date(s.timestamp).toLocaleString())}
                        series={[{ label: 'Health score', data: report.trends.health_scores.map((s) => s.score), color: '#10b981', fill: true }]}
                        yMax={100} yLabel="Score" height={280}
                      />
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
                <div className="card">
                  <div className="card-header"><div><h3 className="card-title">Faults included</h3><p className="card-subtitle">Fault records included in the report payload.</p></div></div>
                  <div className="table-wrap max-h-[340px] overflow-auto">
                    <table className="table">
                      <thead><tr><th>Fault</th><th>Severity</th><th>Status</th><th>Reading</th></tr></thead>
                      <tbody>
                        {(report.faults || []).length === 0 ? <tr><td colSpan={4} className="text-center py-8 text-slate-500">No faults in this report.</td></tr> :
                          report.faults.map((f) => (
                            <tr key={f.fault_id}><td><div className="font-medium">{f.name}</div><div className="text-xs text-slate-500">{f.affected_component}</div></td><td>{f.severity}</td><td>{f.status}</td><td className="text-xs">{f.current_reading}</td></tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
                <div className="card">
                  <div className="card-header"><div><h3 className="card-title">Recommendations & disclaimer</h3><p className="card-subtitle">Actions and report transparency notes.</p></div></div>
                  <div className="p-5 space-y-3">
                    {(report.recommendations || []).length === 0 ? <p className="text-sm text-slate-500">No recommendations in this report.</p> :
                      report.recommendations.slice(0, 8).map((r) => (
                        <div key={r.recommendation_id} className="flex gap-3 text-sm">
                          <CheckCircle2 className="w-4 h-4 text-emerald-500 flex-shrink-0 mt-0.5" />
                          <span className="text-slate-700 dark:text-slate-200">{r.suggested_action}</span>
                        </div>
                      ))}
                    <div className="mt-4 p-3 rounded-lg bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900/40 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
                      <span className="font-semibold">Disclaimer:</span> {report.disclaimer}
                    </div>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      ) : (
        <form onSubmit={handleSaveSettings} className="space-y-6">
          {saveError && <div className="rounded-xl border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 p-4 text-sm text-rose-700 dark:text-rose-300">{saveError}</div>}

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Monitoring preferences</h3>
                <p className="card-subtitle">Control how often the system collects readings and whether the UI auto-refreshes.</p>
              </div>
            </div>
            <div className="p-5 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div>
                <label className="label" htmlFor="interval">Monitoring interval (ms)</label>
                <input id="interval" type="number" min={2000} max={60000} step={500} className="input" value={form.interval_ms}
                  onChange={(e) => setForm((p) => ({ ...p, interval_ms: Number(e.target.value) }))} />
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">Min 2000 ms, max 60000 ms. Current: {(form.interval_ms / 1000).toFixed(1)} seconds.</p>
                <input type="range" min={2000} max={60000} step={500} value={form.interval_ms} onChange={(e) => setForm((p) => ({ ...p, interval_ms: Number(e.target.value) }))} className="w-full mt-3 accent-blue-600" />
              </div>
              <div>
                <label className="label">Auto-refresh dashboard/monitoring</label>
                <div className="mt-2 flex items-center gap-3">
                  <button type="button" onClick={() => setForm((p) => ({ ...p, auto_refresh: !p.auto_refresh }))}
                    className={`relative inline-flex h-7 w-12 items-center rounded-full transition-colors ${form.auto_refresh ? 'bg-brand-600' : 'bg-slate-300 dark:bg-navy-600'}`}>
                    <span className={`inline-block h-5 w-5 transform rounded-full bg-white transition-transform ${form.auto_refresh ? 'translate-x-6' : 'translate-x-1'}`} />
                  </button>
                  <span className="text-sm text-slate-700 dark:text-slate-200">{form.auto_refresh ? 'Enabled' : 'Disabled'}</span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-3">When enabled, Dashboard and Live Monitoring refresh at the configured interval.</p>
                <div className="mt-4 p-3 rounded-lg bg-slate-50 dark:bg-navy-900/40 text-xs text-slate-600 dark:text-slate-300 flex gap-2">
                  <Info className="w-4 h-4 flex-shrink-0 mt-0.5 text-slate-400" />
                  <span>Dark/light mode is available from the top bar and is saved locally in your browser.</span>
                </div>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-header">
              <div>
                <h3 className="card-title">Fault detection thresholds</h3>
                <p className="card-subtitle">These thresholds are used by the backend rule engine. Changes affect future fault detection and scoring.</p>
              </div>
            </div>
            <div className="p-5 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-5">
              <NumField label="CPU high (%)" value={form.thresholds.cpu_high} onChange={(v) => setThreshold('cpu_high', v)} min={1} max={100} />
              <NumField label="RAM high (%)" value={form.thresholds.ram_high} onChange={(v) => setThreshold('ram_high', v)} min={1} max={100} />
              <NumField label="Storage free low (% free)" value={form.thresholds.storage_free_low} onChange={(v) => setThreshold('storage_free_low', v)} min={0} max={100} />
              <NumField label="Temperature high (°C)" value={form.thresholds.temperature_high} onChange={(v) => setThreshold('temperature_high', v)} min={1} max={150} />
              <NumField label="Temperature warning (°C)" value={form.thresholds.temperature_warn} onChange={(v) => setThreshold('temperature_warn', v)} min={1} max={150} />
              <NumField label="Battery low (%)" value={form.thresholds.battery_low} onChange={(v) => setThreshold('battery_low', v)} min={0} max={100} />
              <NumField label="Disk activity high (%)" value={form.thresholds.disk_activity_high} onChange={(v) => setThreshold('disk_activity_high', v)} min={1} max={100} />
              <NumField label="Process count high" value={form.thresholds.process_count_high} onChange={(v) => setThreshold('process_count_high', v)} min={1} max={10000} />
              <NumField label="Top process CPU high (%)" value={form.thresholds.top_process_cpu_high} onChange={(v) => setThreshold('top_process_cpu_high', v)} min={1} max={100} />
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button type="submit" className="btn-primary" disabled={saving}><Save className="w-4 h-4" />{saving ? 'Saving...' : 'Save settings'}</button>
            <button type="button" className="btn-secondary" onClick={() => settings && setForm(settings)}>Reset changes</button>
          </div>
        </form>
      )}
    </div>
  );
}

function PreviewStat({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="card p-5">
      <div className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">{label}</div>
      <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">{value}</div>
      <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{sub}</div>
    </div>
  );
}

function NumField({ label, value, onChange, min, max }: { label: string; value: number; onChange: (v: number) => void; min: number; max: number }) {
  return (
    <div>
      <label className="label">{label}</label>
      <input type="number" className="input" value={value} min={min} max={max} onChange={(e) => onChange(Number(e.target.value))} />
    </div>
  );
}

function EmptyChart() {
  return <div className="h-[280px] flex items-center justify-center text-sm text-slate-500 dark:text-slate-400 border border-dashed border-slate-200 dark:border-navy-700 rounded-lg">Not enough data for chart.</div>;
}

async function renderChartImage(config: any, width = 800, height = 320): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  // Chart.js needs canvas in DOM in some cases; attach offscreen
  canvas.style.position = 'fixed';
  canvas.style.left = '-9999px';
  document.body.appendChild(canvas);
  const chart = new ChartJS(canvas.getContext('2d')!, {
    ...config,
    options: {
      animation: false,
      responsive: false,
      maintainAspectRatio: false,
      ...(config.options || {}),
      plugins: {
        legend: { labels: { color: '#334155' } },
        ...(config.options?.plugins || {}),
      },
      scales: config.options?.scales || undefined,
    },
  });
  // allow a tick for rendering
  await new Promise((r) => setTimeout(r, 50));
  const url = chart.toBase64Image('image/png', 1);
  chart.destroy();
  canvas.remove();
  return url;
}

async function generatePdf(report: ReportData) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4' });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const margin = 40;
  let y = margin;

  const ensure = (need = 40) => {
    if (y + need > pageH - margin) { doc.addPage(); y = margin; }
  };
  const line = (text: string, opts?: { size?: number; bold?: boolean; color?: [number, number, number]; indent?: number }) => {
    const size = opts?.size ?? 10;
    doc.setFont('helvetica', opts?.bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    doc.setTextColor(...(opts?.color || [30, 41, 59]));
    const maxW = pageW - margin * 2 - (opts?.indent || 0);
    const lines = doc.splitTextToSize(text, maxW);
    for (const l of lines) { ensure(size + 6); doc.text(l, margin + (opts?.indent || 0), y); y += size + 5; }
  };
  const section = (title: string) => { ensure(40); y += 6; doc.setDrawColor(226, 232, 240); doc.line(margin, y, pageW - margin, y); y += 16; line(title, { size: 13, bold: true, color: [15, 23, 42] }); y += 2; };

  // Header
  doc.setFillColor(15, 30, 56);
  doc.rect(0, 0, pageW, 70, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(20);
  doc.text('PulseGuard — Device Health Report', margin, 38);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  doc.setTextColor(191, 219, 254);
  doc.text(`Generated: ${new Date(report.generated_at).toLocaleString()}  |  Period: last ${report.period_days} day(s)`, margin, 56);
  y = 95;

  // Device info
  section('Device Information');
  const d = (report.device || {}) as Record<string, any>;
  line(`Device: ${d.name || 'Unknown'}   OS: ${[d.os, d.os_version].filter(Boolean).join(' ') || 'Unknown'}   Arch: ${d.architecture || '—'}`);
  line(`Processor: ${d.processor || 'Unknown'}   RAM: ${d.ram_gb != null ? `${d.ram_gb} GB` : '—'}   Storage: ${d.storage_total_gb != null ? `${d.storage_total_gb} GB` : '—'}`);

  section('Health & Risk Summary');
  line(`Health score: ${report.health?.score ?? '—'} / 100   Classification: ${report.health?.classification ?? '—'}   Risk level: ${report.risk?.level ?? '—'}`, { bold: true });
  line(`Risk explanation: ${report.risk?.explanation || '—'}`);
  if (report.health?.penalties?.length) {
    line('Score penalties:', { bold: true });
    for (const p of report.health.penalties.slice(0, 12)) line(`- ${p.parameter}: -${p.points} (${p.detail})`, { indent: 10 });
  } else {
    line('No health penalties recorded in this snapshot.');
  }
  if (report.health?.excluded?.length) line(`Excluded unavailable sensors: ${report.health.excluded.join(', ')}`);

  section('Detected Faults');
  if (!report.faults?.length) {
    line('No faults recorded in this report.');
  } else {
    for (const f of report.faults.slice(0, 20)) {
      ensure(40);
      line(`[${f.status}] ${f.name} (${f.severity}) — ${f.affected_component}`, { bold: true, size: 10 });
      line(`Reading: ${f.current_reading} | Threshold: ${f.threshold}`, { indent: 10, size: 9, color: [71, 85, 105] });
      line(`Cause: ${f.possible_cause}`, { indent: 10, size: 9 });
      line(`Action: ${f.recommendation}`, { indent: 10, size: 9 });
      y += 2;
    }
  }

  section('Maintenance Recommendations');
  if (!report.recommendations?.length) line('No recommendations recorded.');
  else for (const r of report.recommendations.slice(0, 15)) line(`- ${r.suggested_action}`, { indent: 8 });

  section('Model Status & Metrics');
  if (report.model_metrics && typeof report.model_metrics === 'object') {
    line(`Model metrics/status: ${JSON.stringify(report.model_metrics).slice(0, 900)}`, { size: 9, color: [71, 85, 105] });
  } else {
    line('No model metrics available. Train models from the Predictive Analysis page after collecting enough real readings.');
  }

  // Charts
  section('Trend Charts');
  try {
    const daily = report.trends?.daily || [];
    if (daily.length >= 2) {
      const img1 = await renderChartImage({
        type: 'line',
        data: {
          labels: daily.map((d) => d.date),
          datasets: [
            { label: 'Avg CPU %', data: daily.map((d) => d.avg_cpu), borderColor: '#3b82f6', backgroundColor: '#3b82f622', fill: false, tension: 0.35, pointRadius: 2 },
            { label: 'Avg RAM %', data: daily.map((d) => d.avg_ram), borderColor: '#8b5cf6', backgroundColor: '#8b5cf622', fill: false, tension: 0.35, pointRadius: 2 },
            { label: 'Avg Temp °C', data: daily.map((d) => d.avg_temperature), borderColor: '#f59e0b', backgroundColor: '#f59e0b22', fill: false, tension: 0.35, pointRadius: 2, yAxisID: 'y2' },
          ],
        },
        options: {
          scales: {
            x: { ticks: { color: '#475569' }, grid: { color: '#e2e8f0' } },
            y: { min: 0, max: 100, ticks: { color: '#475569' }, grid: { color: '#e2e8f0' }, title: { display: true, text: '%', color: '#475569' } },
            y2: { position: 'right', min: 0, max: 120, ticks: { color: '#475569' }, grid: { drawOnChartArea: false }, title: { display: true, text: '°C', color: '#475569' } },
          },
        },
      });
      ensure(220);
      line('Resource usage trends (daily averages)', { size: 10, bold: true });
      doc.addImage(img1, 'PNG', margin, y, pageW - margin * 2, 180);
      y += 190;
    }

    const hs = report.trends?.health_scores || [];
    if (hs.length >= 2) {
      const img2 = await renderChartImage({
        type: 'line',
        data: {
          labels: hs.map((s) => new Date(s.timestamp).toLocaleDateString()),
          datasets: [
            { label: 'Health score', data: hs.map((s) => s.score), borderColor: '#10b981', backgroundColor: '#10b98133', fill: true, tension: 0.35, pointRadius: 2 },
          ],
        },
        options: {
          scales: {
            x: { ticks: { color: '#475569', maxTicksLimit: 10 }, grid: { color: '#e2e8f0' } },
            y: { min: 0, max: 100, ticks: { color: '#475569' }, grid: { color: '#e2e8f0' }, title: { display: true, text: 'Score', color: '#475569' } },
          },
        },
      });
      ensure(220);
      line('Health score history', { size: 10, bold: true });
      doc.addImage(img2, 'PNG', margin, y, pageW - margin * 2, 180);
      y += 190;
    }
    if (daily.length < 2 && hs.length < 2) {
      line('Not enough historical data to render trend charts.');
    }
  } catch (e) {
    line(`Chart rendering note: ${e instanceof Error ? e.message : 'Charts could not be embedded.'}`, { color: [180, 83, 9] });
  }

  section('Disclaimer');
  line(report.disclaimer || 'Anomaly detection and rule-derived risk classification only — future hardware failure prediction is not performed without labelled failure history.', { size: 9, color: [71, 85, 105] });
  line('This report is based on real collected system readings and transparent rule/ML outputs. Missing sensors are reported as unavailable, not fabricated.', { size: 9, color: [71, 85, 105] });

  // Footer page numbers
  const pageCount = doc.getNumberOfPages();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setFontSize(8); doc.setTextColor(100, 116, 139);
    doc.text(`PulseGuard Report — Page ${i} of ${pageCount}`, margin, pageH - 20);
  }

  doc.save(`pulseguard-report-${report.period_days}d-${new Date().toISOString().slice(0, 10)}.pdf`);
}
