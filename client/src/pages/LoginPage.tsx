import React from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, Activity, Cpu, BrainCircuit, Lock, User as UserIcon, ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { ApiError } from '../api';

export default function LoginPage() {
  const { login, register, loginDemo } = useApp();
  const navigate = useNavigate();
  const [mode, setMode] = React.useState<'login' | 'register'>('login');
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [displayName, setDisplayName] = React.useState('');
  const [showPw, setShowPw] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const u = username.trim();
    if (!u || !password) { setError('Username and password are required.'); return; }
    if (mode === 'register' && password.length < 6) { setError('Password must be at least 6 characters.'); return; }
    setLoading(true);
    try {
      if (mode === 'login') await login(u, password);
      else await register(u, password, displayName.trim() || undefined);
      navigate('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Authentication failed. Check the API server.');
    } finally {
      setLoading(false);
    }
  };

  const demo = async () => {
    setError(null);
    setLoading(true);
    try { await loginDemo(); navigate('/'); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Demo login failed. Ensure the backend is running and the demo user is seeded.'); }
    finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen bg-slate-950 flex">
      <div className="hidden lg:flex lg:w-[52%] relative overflow-hidden bg-gradient-to-br from-navy-950 via-navy-900 to-blue-950 p-12 flex-col justify-between border-r border-navy-700/40">
        <div className="absolute inset-0 opacity-30" style={{ backgroundImage: 'radial-gradient(circle at 1px 1px, rgba(59,130,246,0.35) 1px, transparent 0)', backgroundSize: '28px 28px' }} />
        <div className="absolute top-20 right-10 w-72 h-72 bg-blue-600/20 rounded-full blur-3xl" />
        <div className="absolute bottom-20 left-10 w-80 h-80 bg-cyan-500/10 rounded-full blur-3xl" />
        <div className="relative">
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center shadow-lg shadow-blue-900/40">
              <ShieldCheck className="w-7 h-7 text-white" />
            </div>
            <div>
              <div className="text-white text-2xl font-bold tracking-tight">PulseGuard</div>
              <div className="text-blue-200/80 text-sm">Device Health Prognostics Framework</div>
            </div>
          </div>

          <div className="mt-20 max-w-xl">
            <p className="text-blue-300 text-sm font-semibold tracking-[0.2em] uppercase">Continuous condition monitoring</p>
            <h1 className="mt-4 text-4xl xl:text-5xl font-bold text-white leading-tight tracking-tight">
              See device health problems <span className="text-blue-400">before they become failures.</span>
            </h1>
            <p className="mt-6 text-slate-300 text-lg leading-relaxed max-w-lg">
              Real-time system monitoring, transparent rule-based fault diagnosis, ML-assisted anomaly detection, and actionable maintenance recommendations — all grounded in actual collected data.
            </p>
          </div>
        </div>

        <div className="relative grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            { icon: Activity, title: 'Live Monitoring', desc: 'CPU, RAM, disk, storage, temperature, battery, network and processes.' },
            { icon: Cpu, title: 'Fault Diagnosis', desc: 'Threshold rules detect real issues with cause and recommended action.' },
            { icon: BrainCircuit, title: 'ML Risk Analysis', desc: 'Isolation Forest + Random Forest on real collected readings.' },
          ].map((f) => {
            const Icon = f.icon;
            return (
              <div key={f.title} className="rounded-2xl bg-white/5 border border-white/10 p-4 backdrop-blur-sm">
                <div className="w-9 h-9 rounded-lg bg-blue-500/20 text-blue-300 flex items-center justify-center mb-3">
                  <Icon className="w-5 h-5" />
                </div>
                <div className="text-white font-semibold text-sm">{f.title}</div>
                <div className="text-slate-400 text-xs mt-1 leading-relaxed">{f.desc}</div>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-6 sm:p-10 bg-slate-50 dark:bg-navy-950">
        <div className="w-full max-w-md">
          <div className="lg:hidden flex items-center gap-3 mb-10">
            <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6 text-white" />
            </div>
            <div>
              <div className="text-slate-900 dark:text-white text-xl font-bold">PulseGuard</div>
              <div className="text-slate-500 dark:text-slate-400 text-sm">Device Health Prognostics</div>
            </div>
          </div>

          <div className="bg-white dark:bg-navy-900 rounded-2xl border border-slate-200 dark:border-navy-700/60 shadow-xl shadow-slate-200/50 dark:shadow-none p-8">
            <div className="mb-6">
              <h2 className="text-2xl font-bold text-slate-900 dark:text-white tracking-tight">
                {mode === 'login' ? 'Sign in to your console' : 'Create an account'}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400 mt-1.5">
                {mode === 'login' ? 'Access live monitoring, diagnostics, and reports.' : 'Register to start monitoring this device.'}
              </p>
            </div>

            <div className="flex rounded-lg bg-slate-100 dark:bg-navy-800 p-1 mb-6">
              {(['login', 'register'] as const).map((m) => (
                <button
                  key={m}
                  onClick={() => { setMode(m); setError(null); }}
                  className={`flex-1 py-2 text-sm font-medium rounded-md transition-colors ${mode === m ? 'bg-white dark:bg-navy-700 text-slate-900 dark:text-white shadow-sm' : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'}`}
                >
                  {m === 'login' ? 'Sign in' : 'Register'}
                </button>
              ))}
            </div>

            {error && (
              <div className="mb-4 rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 px-4 py-3 text-sm text-rose-700 dark:text-rose-300">
                {error}
              </div>
            )}

            <form onSubmit={submit} className="space-y-4">
              {mode === 'register' && (
                <div>
                  <label className="label" htmlFor="displayName">Display name (optional)</label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input id="displayName" className="input !pl-9" value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="e.g. Alex" autoComplete="name" />
                  </div>
                </div>
              )}
              <div>
                <label className="label" htmlFor="username">Username</label>
                <div className="relative">
                  <UserIcon className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input id="username" className="input !pl-9" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="Enter username" autoComplete="username" required />
                </div>
              </div>
              <div>
                <label className="label" htmlFor="password">Password</label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input id="password" type={showPw ? 'text' : 'password'} className="input !pl-9 !pr-10" value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === 'register' ? 'At least 6 characters' : 'Enter password'} autoComplete={mode === 'login' ? 'current-password' : 'new-password'} required />
                  <button type="button" onClick={() => setShowPw((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200" aria-label={showPw ? 'Hide password' : 'Show password'}>
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button type="submit" disabled={loading} className="btn-primary w-full !py-2.5 justify-center">
                {loading ? 'Please wait...' : mode === 'login' ? 'Sign in' : 'Create account'}
                {!loading && <ArrowRight className="w-4 h-4" />}
              </button>
            </form>

            <div className="mt-5">
              <div className="relative">
                <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-slate-200 dark:border-navy-700/60" /></div>
                <div className="relative flex justify-center text-xs"><span className="px-2 bg-white dark:bg-navy-900 text-slate-400">or</span></div>
              </div>
              <button onClick={demo} disabled={loading} className="btn-secondary w-full mt-4 justify-center">
                Use demo account <span className="text-slate-400 dark:text-slate-500 font-normal">(demo / demo1234)</span>
              </button>
            </div>
          </div>

          <p className="mt-6 text-xs text-slate-500 dark:text-slate-400 text-center leading-relaxed">
            Real data only. Missing sensors are shown as Unavailable. ML predictions are shown only after training on collected data.
          </p>
        </div>
      </div>
    </div>
  );
}
