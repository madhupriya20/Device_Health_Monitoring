import React from 'react';
import { NavLink } from 'react-router-dom';
import {
  Activity, AlertTriangle, Bell, FileBarChart2, Gauge, History, LayoutDashboard, LogOut, Settings2, ShieldCheck, X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';

const nav = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/monitoring', label: 'Live Monitoring', icon: Activity },
  { to: '/faults', label: 'Fault Diagnosis', icon: AlertTriangle },
  { to: '/predictions', label: 'Predictive Analysis', icon: Gauge },
  { to: '/alerts', label: 'Alerts', icon: Bell },
  { to: '/history', label: 'History', icon: History },
  { to: '/reports', label: 'Reports & Settings', icon: FileBarChart2 },
];

export default function Sidebar({ mobileOpen, onClose }: { mobileOpen: boolean; onClose: () => void }) {
  const { logout, user } = useApp();

  const content = (
    <div className="flex flex-col h-full bg-white dark:bg-navy-900 border-r border-slate-200 dark:border-navy-700/60">
      <div className="h-16 px-5 flex items-center justify-between border-b border-slate-200 dark:border-navy-700/60">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-500 to-blue-700 flex items-center justify-center shadow-sm flex-shrink-0">
            <ShieldCheck className="w-5 h-5 text-white" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold text-slate-900 dark:text-white leading-tight tracking-tight">PulseGuard</div>
            <div className="text-[10px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">Device Prognostics</div>
          </div>
        </div>
        <button className="lg:hidden p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-navy-800 text-slate-500" onClick={onClose} aria-label="Close menu">
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
        <div className="px-3 pt-2 pb-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-400 dark:text-slate-500">Monitoring Console</div>
        {nav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onClose}
              className={({ isActive }) =>
                `group flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                  isActive
                    ? 'bg-brand-600 text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-navy-800 hover:text-slate-900 dark:hover:text-white'
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <Icon className={`w-4.5 h-4.5 flex-shrink-0 ${isActive ? 'text-white' : 'text-slate-400 dark:text-slate-400 group-hover:text-slate-600 dark:group-hover:text-slate-200'}`} />
                  <span className="truncate">{item.label}</span>
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-3 border-t border-slate-200 dark:border-navy-700/60 space-y-1">
        <div className="px-3 py-3 rounded-lg bg-slate-50 dark:bg-navy-800/70 border border-slate-100 dark:border-navy-700/40">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-full bg-blue-100 dark:bg-blue-900/40 text-blue-700 dark:text-blue-300 flex items-center justify-center text-sm font-bold flex-shrink-0">
              {(user?.displayName || user?.username || 'U').slice(0, 1).toUpperCase()}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-medium text-slate-800 dark:text-slate-100 truncate">{user?.displayName || user?.username}</div>
              <div className="text-xs text-slate-500 dark:text-slate-400 truncate">@{user?.username}</div>
            </div>
          </div>
        </div>
        <button onClick={logout} className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-rose-50 hover:text-rose-700 dark:hover:bg-rose-950/30 dark:hover:text-rose-300 transition-colors">
          <LogOut className="w-4.5 h-4.5" />
          Sign out
        </button>
        <div className="px-3 pt-2 flex items-center gap-2 text-[11px] text-slate-400 dark:text-slate-500">
          <Settings2 className="w-3.5 h-3.5" />
          <span>v1.0 &middot; Local monitoring</span>
        </div>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:flex lg:w-72 lg:flex-col lg:flex-shrink-0 lg:sticky lg:top-0 lg:h-screen">{content}</aside>
      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div className="fixed inset-0 bg-slate-950/50 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />
          <aside className="relative w-80 max-w-[85vw] h-full shadow-2xl">{content}</aside>
        </div>
      )}
    </>
  );
}
