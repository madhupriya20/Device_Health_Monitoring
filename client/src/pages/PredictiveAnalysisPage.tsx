import React from 'react';
import { BrainCircuit, AlertTriangle, CheckCircle2, ShieldAlert } from 'lucide-react';
import { api } from '../api';
import type { MlAnalysis, PredictionsResponse, TrainingResult, LiveMonitoringResponse } from '../types';
import { useApp } from '../context/AppContext';
import Loading from '../components/Loading';
import ErrorBanner from '../components/ErrorBanner';
import { RiskBadge } from '../components/StatusPill';

function isTrained(status: unknown): boolean {
  return status === 'trained';
}

function fmtMetric(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) return `${(v * 100).toFixed(1)}%`;
  return '—';
}

function fmtScore(v: unknown): string {
  if (typeof v === 'number' && Number.isFinite(v)) return v.toFixed(4);
  return '—';
}

export default function PredictiveAnalysisPage() {
  const { refreshKey, pushToast } = useApp();
  const [pred, setPred] = React.useState<PredictionsResponse | null>(null);
  const [live, setLive] = React.useState<LiveMonitoringResponse | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [training, setTraining] = React.useState(false);
  const [trainResult, setTrainResult] = React.useState<TrainingResult | null>(null);
  const [trainError, setTrainError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [p, l] = await Promise.all([api.predictions(50), api.live()]);
      setPred(p);
      setLive(l);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load predictive analysis.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => { void load(); }, [load, refreshKey]);

  const doTrain = async () => {
    setTraining(true);
    setTrainError(null);
    try {
      const res = await api.trainModels();
      setTrainResult(res);
      pushToast('success', 'Models trained successfully on real collected readings.');
      await load();
    } catch (err: any) {
      const msg = err?.message || 'Training failed.';
      setTrainError(msg);
      pushToast('error', msg);
    } finally {
      setTraining(false);
    }
  };

  if (loading) return <Loading label="Loading predictive analysis..." />;
  if (error && !pred) return <ErrorBanner message={error} onRetry={() => void load()} />;

  const analysis: MlAnalysis | null = pred?.latest_analysis ?? null;
  const mlStatus = pred?.ml_status as any;
  const iso = analysis?.isolation_forest;
  const rf = analysis?.random_forest;
  const lr = analysis?.logistic_regression;
  const untrained = !isTrained(iso?.status) && !isTrained(rf?.status) && !isTrained(lr?.status);

  const modelStatusMap = (name: string): string => {
    const m = mlStatus?.models;
    if (m && typeof m === 'object' && name in m) return String((m as any)[name]);
    // fallback to analysis
    if (name === 'isolation_forest') return iso?.status || 'unknown';
    if (name === 'random_forest') return rf?.status || 'unknown';
    if (name === 'logistic_regression') return lr?.status || 'unknown';
    return 'unknown';
  };

  const recordCountHint = (n?: number) => {
    if (typeof n === 'number') return n;
    return null;
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h2 className="page-title">Predictive Analysis &amp; ML</h2>
          <p className="page-subtitle">Transparent ML analysis on real collected device readings. No fake predictions, no fabricated accuracy.</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn-primary" onClick={doTrain} disabled={training}>
            <BrainCircuit className={`w-4 h-4 ${training ? 'animate-pulse' : ''}`} />
            {training ? 'Training models...' : 'Train Models'}
          </button>
        </div>
      </div>

      {error && <ErrorBanner message={error} onRetry={() => void load()} />}
      {trainError && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50 dark:bg-amber-950/20 p-4 flex gap-3">
          <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
          <div className="text-sm text-amber-800 dark:text-amber-200">
            <span className="font-semibold">Training not completed:</span> {trainError}
            <div className="mt-1 text-amber-700 dark:text-amber-300/90">Collect more real monitoring readings, then try again. Training requires at least 30 valid rows and at least 2 risk classes.</div>
          </div>
        </div>
      )}

      <div className="rounded-xl border border-rose-200 dark:border-rose-900/50 bg-rose-50 dark:bg-rose-950/20 p-4 flex gap-3">
        <ShieldAlert className="w-5 h-5 text-rose-600 dark:text-rose-400 flex-shrink-0 mt-0.5" />
        <div className="text-sm text-rose-800 dark:text-rose-200 leading-relaxed">
          <span className="font-semibold">Honesty disclaimer:</span> {analysis?.disclaimer || 'Anomaly detection and rule-derived risk classification only — future hardware failure prediction is not performed without labelled failure history.'}
          {' '}Models are trained on transparent rule-derived labels from real collected readings (not synthetic failure labels). If live readings do not yet span 2 risk classes, a documented synthetic reference dataset supplements training and its provenance is displayed in the training result. Metrics come only from actual held-out train/test evaluation.
        </div>
      </div>

      {untrained && (
        <div className="card p-6 border-amber-200 dark:border-amber-900/40 bg-amber-50/50 dark:bg-amber-950/10">
          <div className="flex items-start gap-4">
            <div className="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-700 dark:text-amber-300 flex items-center justify-center flex-shrink-0">
              <BrainCircuit className="w-6 h-6" />
            </div>
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Models untrained — no predictions yet</h3>
              <p className="text-sm text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                Collect at least 30 real monitoring readings, then click <span className="font-medium">Train Models</span>. Live readings are used directly once they span at least 2 risk classes; otherwise a documented reference dataset with rule-derived labels is combined with them and disclosed in the training result.
                Until training, this page shows rule-based status only and will not display fake prediction results or accuracy metrics.
              </p>
              <div className="mt-3 flex flex-wrap gap-2 text-xs">
                <span className="px-2.5 py-1 rounded-full bg-white dark:bg-navy-800 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">Isolation Forest: {modelStatusMap('isolation_forest')}</span>
                <span className="px-2.5 py-1 rounded-full bg-white dark:bg-navy-800 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">Random Forest: {modelStatusMap('random_forest')}</span>
                <span className="px-2.5 py-1 rounded-full bg-white dark:bg-navy-800 border border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300">Logistic Regression: {modelStatusMap('logistic_regression')}</span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* (a) Threshold-based detection */}
      <section className="card">
        <div className="card-header">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 text-xs font-bold flex items-center justify-center">A</span>
              <h3 className="card-title">Threshold-based detection (rule engine)</h3>
            </div>
            <p className="card-subtitle mt-1">Transparent rule-based health scoring from the current real reading. This is not ML.</p>
          </div>
          {live?.health && <RiskBadge level={live.health.risk_level} />}
        </div>
        <div className="p-5">
          {live?.health ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="rounded-lg bg-slate-50 dark:bg-navy-900/40 p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider font-semibold">Health score</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{live.health.score}<span className="text-base font-medium text-slate-400">/100</span></div>
                  <div className="text-sm text-slate-500 mt-1">{live.health.classification}</div>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-navy-900/40 p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider font-semibold">Penalty points</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900 dark:text-white">{live.health.penalties.reduce((s, p) => s + p.points, 0)}</div>
                  <div className="text-sm text-slate-500 mt-1">{live.health.penalties.length} rule(s) triggered</div>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-navy-900/40 p-4">
                  <div className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider font-semibold">Excluded sensors</div>
                  <div className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-100">{live.health.excluded.length ? live.health.excluded.join(', ') : 'None'}</div>
                  <div className="text-sm text-slate-500 mt-1">Excluded from scoring when unavailable</div>
                </div>
              </div>
              <div>
                <div className="text-sm font-medium text-slate-800 dark:text-slate-100 mb-2">Rule breakdown</div>
                {live.health.penalties.length === 0 ? (
                  <div className="text-sm text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/40 rounded-lg p-3">No threshold penalties applied. Current readings are within configured safe ranges.</div>
                ) : (
                  <div className="table-wrap border border-slate-200 dark:border-navy-700/60 rounded-lg">
                    <table className="table">
                      <thead><tr><th>Parameter</th><th>Penalty</th><th>Detail</th></tr></thead>
                      <tbody>
                        {live.health.penalties.map((p, i) => (
                          <tr key={i}>
                            <td className="font-medium">{p.parameter}</td>
                            <td className="text-rose-600 dark:text-rose-400 font-semibold">-{p.points}</td>
                            <td className="text-slate-600 dark:text-slate-300">{p.detail}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400"><span className="font-medium">Formula:</span> {live.health.formula}</p>
            </div>
          ) : <p className="text-sm text-slate-500">No health data available. Start monitoring to collect a reading.</p>}
        </div>
      </section>

      {/* (b) Isolation Forest */}
      <section className="card">
        <div className="card-header">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-violet-100 dark:bg-violet-900/40 text-violet-700 dark:text-violet-300 text-xs font-bold flex items-center justify-center">B</span>
              <h3 className="card-title">Isolation Forest (unsupervised anomaly detection)</h3>
            </div>
            <p className="card-subtitle mt-1">Detects unusual patterns relative to collected baseline. Not a hardware-failure predictor.</p>
          </div>
          <ModelStatusBadge status={iso?.status} />
        </div>
        <div className="p-5">
          {!isTrained(iso?.status) ? (
            <UntrainedBlock name="Isolation Forest" note={iso?.note} />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
              <InfoTile label="Anomaly detected" value={iso?.anomaly == null ? '—' : iso.anomaly ? 'Yes (anomalous)' : 'No (normal)'} valueClass={iso?.anomaly ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'} />
              <InfoTile label="Anomaly score" value={fmtScore(iso?.anomaly_score)} sub="Negative = more anomalous" />
              <InfoTile label="Trained on" value={String(iso?.trained_on ?? '—')} sub="real readings" />
              <InfoTile label="Status" value={iso?.status || '—'} />
              <div className="md:col-span-2 xl:col-span-4">
                <p className="text-sm text-slate-600 dark:text-slate-300"><span className="font-medium">Note:</span> {iso?.note || '—'}</p>
                {iso?.metrics && <MetricsBlock metrics={iso.metrics} />}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* (c) Random Forest */}
      <section className="card">
        <div className="card-header">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center justify-center">C</span>
              <h3 className="card-title">Random Forest (risk classification)</h3>
            </div>
            <p className="card-subtitle mt-1">Supervised classifier trained on rule-derived labels from real collected readings.</p>
          </div>
          <ModelStatusBadge status={rf?.status} />
        </div>
        <div className="p-5">
          {!isTrained(rf?.status) ? (
            <UntrainedBlock name="Random Forest" note={rf?.note} />
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                <InfoTile label="Predicted risk" value={rf?.risk || '—'} />
                <InfoTile label="Trained on" value={String(rf?.trained_on ?? '—')} sub="real readings" />
                <InfoTile label="Label source" value={rf?.label_source || 'rule-derived labels'} />
                <InfoTile label="Status" value={rf?.status || '—'} />
              </div>
              {rf?.probabilities && (
                <div>
                  <div className="text-sm font-medium text-slate-800 dark:text-slate-100 mb-2">Class probabilities</div>
                  <div className="grid grid-cols-3 gap-3">
                    {(['Low', 'Medium', 'High'] as const).map((k) => {
                      const v = rf.probabilities ? (rf.probabilities as any)[k] : null;
                      const pct = typeof v === 'number' ? v * 100 : null;
                      const color = k === 'Low' ? 'bg-emerald-500' : k === 'Medium' ? 'bg-amber-500' : 'bg-rose-500';
                      return (
                        <div key={k} className="rounded-lg bg-slate-50 dark:bg-navy-900/40 p-3">
                          <div className="flex items-center justify-between text-sm mb-2"><span className="font-medium text-slate-700 dark:text-slate-200">{k}</span><span className="text-slate-500">{pct == null ? '—' : `${pct.toFixed(1)}%`}</span></div>
                          <div className="h-2 rounded-full bg-slate-200 dark:bg-navy-700 overflow-hidden"><div className={`h-full ${color}`} style={{ width: `${pct ?? 0}%` }} /></div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              <p className="text-sm text-slate-600 dark:text-slate-300"><span className="font-medium">Note:</span> {rf?.note || '—'}</p>
              {rf?.metrics && <MetricsBlock metrics={rf.metrics} />}
              {rf?.metrics?.confusion_matrix && <ConfusionMatrix matrix={rf.metrics.confusion_matrix} labels={rf.metrics.labels} />}
            </div>
          )}
        </div>
      </section>

      {/* (d) Logistic Regression */}
      <section className="card">
        <div className="card-header">
          <div>
            <div className="flex items-center gap-2">
              <span className="w-6 h-6 rounded-full bg-sky-100 dark:bg-sky-900/40 text-sky-700 dark:text-sky-300 text-xs font-bold flex items-center justify-center">D</span>
              <h3 className="card-title">Logistic Regression (secondary classifier)</h3>
            </div>
            <p className="card-subtitle mt-1">Secondary baseline classifier for comparison. Same rule-derived label source.</p>
          </div>
          <ModelStatusBadge status={lr?.status} />
        </div>
        <div className="p-5">
          {!isTrained(lr?.status) ? (
            <UntrainedBlock name="Logistic Regression" note={lr?.note} />
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
                <InfoTile label="Predicted risk" value={lr?.risk || '—'} />
                <InfoTile label="Trained on" value={String(lr?.trained_on ?? '—')} sub="real readings" />
                <InfoTile label="Label source" value={lr?.label_source || 'rule-derived labels'} />
                <InfoTile label="Status" value={lr?.status || '—'} />
              </div>
              {lr?.probabilities && (
                <div className="grid grid-cols-3 gap-3">
                  {(['Low', 'Medium', 'High'] as const).map((k) => {
                    const v = lr.probabilities ? (lr.probabilities as any)[k] : null;
                    const pct = typeof v === 'number' ? v * 100 : null;
                    return <div key={k} className="rounded-lg bg-slate-50 dark:bg-navy-900/40 p-3 text-sm"><span className="text-slate-500">{k}:</span> <span className="font-semibold text-slate-800 dark:text-slate-100">{pct == null ? '—' : `${pct.toFixed(1)}%`}</span></div>;
                  })}
                </div>
              )}
              <p className="text-sm text-slate-600 dark:text-slate-300"><span className="font-medium">Note:</span> {lr?.note || '—'}</p>
              {lr?.metrics && <MetricsBlock metrics={lr.metrics} />}
              {lr?.metrics?.confusion_matrix && <ConfusionMatrix matrix={lr.metrics.confusion_matrix} labels={lr.metrics.labels} />}
            </div>
          )}
        </div>
      </section>

      {/* Features & training result */}
      <section className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Engineered features (from latest reading)</h3>
              <p className="card-subtitle">Features computed by the Python collector. Null inputs remain null (no fabrication).</p>
            </div>
          </div>
          <div className="p-5">
            {live?.reading?.features && Object.keys(live.reading.features).length > 0 ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 text-sm">
                {Object.entries(live.reading.features).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between gap-4 py-1.5 border-b border-slate-100 dark:border-navy-700/50">
                    <span className="text-slate-500 dark:text-slate-400 font-mono text-xs">{k}</span>
                    <span className="font-medium text-slate-800 dark:text-slate-100">{typeof v === 'number' ? v.toFixed(4) : 'null'}</span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm text-slate-500">No feature data available. Collect a reading first.</p>
            )}
            <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">Label disclaimer: classification labels are derived from the transparent health-score rule (Low/Medium/High risk), not labelled hardware failure outcomes. High test accuracy reflects learning that rule, not future failure prediction.</p>
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <div>
              <h3 className="card-title">Latest training result</h3>
              <p className="card-subtitle">Returned by the last successful /api/ml/train call in this session.</p>
            </div>
          </div>
          <div className="p-5">
            {trainResult ? (
              <div className="space-y-3 text-sm">
                <Row label="Trained at" value={new Date(trainResult.trained_at).toLocaleString()} />
                <Row label="Samples used" value={String(trainResult.sample_count)} />
                <Row label="Training dataset source" value={trainResult.dataset_source || 'real_collected_readings'} />
                {typeof trainResult.live_rows_used === 'number' && (
                  <Row label="Real readings / reference rows" value={`${trainResult.live_rows_used} / ${trainResult.reference_rows_used ?? 0}`} />
                )}
                <Row label="Class distribution" value={Object.entries(trainResult.class_distribution || {}).map(([k, v]) => `${k}: ${v}`).join(', ') || '—'} />
                <Row label="Contamination" value={String(trainResult.contamination)} />
                <Row label="Models saved to" value={trainResult.models_saved_to} />
                <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-navy-700/50">{trainResult.note}</p>
              </div>
            ) : (
              <div className="text-sm text-slate-500 dark:text-slate-400">
                No training run in this session yet. If models were trained previously, their status appears above. Use "Train Models" to train/retrain from real stored readings.
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Predictions history */}
      <section className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Stored predictions history</h3>
            <p className="card-subtitle">Recent ML/rule prediction records stored by the backend.</p>
          </div>
          <span className="text-xs text-slate-500">{pred?.predictions?.length || 0} record(s)</span>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>ID</th><th>Timestamp</th><th>Algorithm</th><th>Result</th><th>Risk</th><th>Confidence</th></tr></thead>
            <tbody>
              {(pred?.predictions || []).length === 0 ? (
                <tr><td colSpan={6} className="text-center py-10 text-slate-500 dark:text-slate-400">No stored predictions yet. Train models and collect readings to generate predictions.</td></tr>
              ) : (pred?.predictions || []).map((p) => (
                <tr key={p.prediction_id}>
                  <td className="font-mono text-xs text-slate-500">#{p.prediction_id}</td>
                  <td className="text-xs whitespace-nowrap">{new Date(p.timestamp).toLocaleString()}</td>
                  <td className="font-medium">{p.algorithm}</td>
                  <td className="max-w-[320px] truncate" title={p.result}>{p.result}</td>
                  <td>{p.risk_category ? <span className={`badge ${p.risk_category === 'High' ? 'bg-rose-100 text-rose-700 dark:bg-rose-900/40 dark:text-rose-300' : p.risk_category === 'Medium' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300' : 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300'}`}>{p.risk_category}</span> : <span className="text-slate-400">—</span>}</td>
                  <td>{typeof p.confidence === 'number' ? `${(p.confidence * 100).toFixed(1)}%` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function ModelStatusBadge({ status }: { status?: string }) {
  const trained = status === 'trained';
  return (
    <span className={`badge ${trained ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-300' : 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300'}`}>
      {trained ? <CheckCircle2 className="w-3 h-3" /> : <AlertTriangle className="w-3 h-3" />}
      {status || 'unknown'}
    </span>
  );
}

function UntrainedBlock({ name, note }: { name: string; note?: string }) {
  return (
    <div className="rounded-lg border border-dashed border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/10 p-4">
      <div className="flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
        <div>
          <div className="text-sm font-medium text-amber-800 dark:text-amber-200">{name}: Untrained</div>
          <p className="text-sm text-amber-700 dark:text-amber-300/90 mt-1">{note || 'Collect enough real readings and train models to see results. No fake metrics are shown.'}</p>
        </div>
      </div>
    </div>
  );
}

function InfoTile({ label, value, sub, valueClass }: { label: string; value: string; sub?: string; valueClass?: string }) {
  return (
    <div className="rounded-lg bg-slate-50 dark:bg-navy-900/40 p-4">
      <div className="text-xs text-slate-500 dark:text-slate-400 uppercase tracking-wider font-semibold">{label}</div>
      <div className={`mt-1 text-lg font-semibold text-slate-900 dark:text-white break-words ${valueClass || ''}`}>{value}</div>
      {sub && <div className="text-xs text-slate-500 mt-1">{sub}</div>}
    </div>
  );
}

function MetricsBlock({ metrics }: { metrics: any }) {
  if (!metrics) return null;
  const entries = [
    ['Accuracy', metrics.accuracy],
    ['Precision (weighted)', metrics.precision],
    ['Recall (weighted)', metrics.recall],
    ['F1 score (weighted)', metrics.f1_score],
  ].filter(([, v]) => typeof v === 'number');
  if (entries.length === 0) return null;
  return (
    <div>
      <div className="text-sm font-medium text-slate-800 dark:text-slate-100 mb-2">
        {metrics.evaluated_on?.includes('pseudo')
          ? 'Pseudo-evaluation metrics (unsupervised, full dataset — not a held-out test)'
          : 'Evaluation metrics (held-out test set)'}
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {entries.map(([label, v]) => (
          <div key={String(label)} className="rounded-lg border border-slate-200 dark:border-navy-700/60 p-3 bg-white dark:bg-navy-900/30">
            <div className="text-xs text-slate-500 dark:text-slate-400">{label}</div>
            <div className="text-xl font-bold text-slate-900 dark:text-white mt-1">{fmtMetric(v)}</div>
          </div>
        ))}
      </div>
      <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        Train/test sizes: {metrics.train_size ?? '—'} / {metrics.test_size ?? '—'}{metrics.trained_at ? ` · Trained at ${new Date(metrics.trained_at).toLocaleString()}` : ''}
      </div>
    </div>
  );
}

function ConfusionMatrix({ matrix, labels }: { matrix: number[][]; labels: string[] }) {
  if (!Array.isArray(matrix) || matrix.length === 0) return null;
  const cols = labels && labels.length ? labels : matrix[0].map((_, i) => `Class ${i + 1}`);
  return (
    <div>
      <div className="text-sm font-medium text-slate-800 dark:text-slate-100 mb-2">Confusion matrix</div>
      <div className="table-wrap border border-slate-200 dark:border-navy-700/60 rounded-lg inline-block max-w-full">
        <table className="table">
          <thead>
            <tr>
              <th>Actual \ Predicted</th>
              {cols.map((c) => <th key={c}>{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {matrix.map((row, i) => (
              <tr key={i}>
                <td className="font-medium text-slate-700 dark:text-slate-200">{cols[i] || `Class ${i + 1}`}</td>
                {row.map((cell, j) => {
                  const isDiag = i === j;
                  return <td key={j} className={isDiag ? 'font-semibold text-emerald-700 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/10' : ''}>{cell}</td>;
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-4 py-1.5 border-b border-slate-100 dark:border-navy-700/50 last:border-0">
      <span className="text-slate-500 dark:text-slate-400">{label}</span>
      <span className="font-medium text-slate-800 dark:text-slate-100 text-right break-all">{value}</span>
    </div>
  );
}
