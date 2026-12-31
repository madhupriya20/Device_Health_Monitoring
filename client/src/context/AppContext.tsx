import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, clearToken, getToken, setToken, setUnauthorizedHandler } from '../api';
import type { Settings, User } from '../types';

export type Theme = 'dark' | 'light';

export interface ToastItem {
  id: string;
  type: 'success' | 'error' | 'info' | 'warning';
  message: string;
}

interface AppContextValue {
  user: User | null;
  token: string | null;
  authLoading: boolean;
  login: (username: string, password: string) => Promise<void>;
  register: (username: string, password: string, displayName?: string) => Promise<void>;
  loginDemo: () => Promise<void>;
  logout: () => void;
  theme: Theme;
  toggleTheme: () => void;
  settings: Settings | null;
  settingsLoading: boolean;
  refreshSettings: () => Promise<void>;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  toasts: ToastItem[];
  pushToast: (type: ToastItem['type'], message: string) => void;
  dismissToast: (id: string) => void;
  refreshKey: number;
  triggerRefresh: () => void;
}

const defaultSettings: Settings = {
  interval_ms: 5000,
  auto_refresh: true,
  thresholds: {
    cpu_high: 85,
    ram_high: 85,
    storage_free_low: 15,
    temperature_high: 80,
    temperature_warn: 70,
    battery_low: 20,
    disk_activity_high: 85,
    process_count_high: 120,
    top_process_cpu_high: 70,
  },
};

const AppContext = createContext<AppContextValue | null>(null);

function loadTheme(): Theme {
  const stored = localStorage.getItem('pulseguard_theme');
  if (stored === 'light' || stored === 'dark') return stored;
  return 'dark';
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setTokenState] = useState<string | null>(getToken());
  const [authLoading, setAuthLoading] = useState(true);
  const [theme, setTheme] = useState<Theme>(loadTheme);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [settingsLoading, setSettingsLoading] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);

  const pushToast = useCallback((type: ToastItem['type'], message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((prev) => [...prev.slice(-4), { id, type, message }]);
    window.setTimeout(() => setToasts((prev) => prev.filter((t) => t.id !== id)), 4500);
  }, []);

  const dismissToast = useCallback((id: string) => setToasts((prev) => prev.filter((t) => t.id !== id)), []);

  const logout = useCallback(() => {
    clearToken();
    setTokenState(null);
    setUser(null);
    setSettings(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setTokenState(null);
      setUser(null);
      setSettings(null);
      pushToast('warning', 'Session expired. Please sign in again.');
    });
    return () => setUnauthorizedHandler(null);
  }, [pushToast]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('pulseguard_theme', theme);
  }, [theme]);

  const toggleTheme = useCallback(() => setTheme((t) => (t === 'dark' ? 'light' : 'dark')), []);
  const triggerRefresh = useCallback(() => setRefreshKey((k) => k + 1), []);

  const refreshSettings = useCallback(async () => {
    if (!getToken()) return;
    setSettingsLoading(true);
    try {
      const res = await api.getSettings();
      setSettings(res.settings);
    } catch (err) {
      // fall back to defaults but keep visible in UI; don't toast-loop on mount
      setSettings((prev) => prev ?? defaultSettings);
      console.error('Failed to load settings', err);
    } finally {
      setSettingsLoading(false);
    }
  }, []);

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    const res = await api.updateSettings(patch);
    setSettings(res.settings);
    pushToast('success', 'Settings saved.');
  }, [pushToast]);

  useEffect(() => {
    let cancelled = false;
    async function boot() {
      const existing = getToken();
      if (!existing) {
        if (!cancelled) setAuthLoading(false);
        return;
      }
      try {
        const res = await api.me();
        if (!cancelled) {
          setUser(res.user);
          setTokenState(existing);
        }
      } catch {
        clearToken();
        if (!cancelled) {
          setTokenState(null);
          setUser(null);
        }
      } finally {
        if (!cancelled) setAuthLoading(false);
      }
    }
    boot();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (user) void refreshSettings();
  }, [user, refreshSettings]);

  const login = useCallback(async (username: string, password: string) => {
    const res = await api.login({ username, password });
    setToken(res.token);
    setTokenState(res.token);
    setUser(res.user);
    pushToast('success', `Welcome back, ${res.user.displayName || res.user.username}.`);
  }, [pushToast]);

  const register = useCallback(async (username: string, password: string, displayName?: string) => {
    const res = await api.register({ username, password, displayName });
    setToken(res.token);
    setTokenState(res.token);
    setUser(res.user);
    pushToast('success', 'Account created.');
  }, [pushToast]);

  const loginDemo = useCallback(async () => {
    await login('demo', 'demo1234');
  }, [login]);

  const value = useMemo<AppContextValue>(() => ({
    user, token, authLoading, login, register, loginDemo, logout,
    theme, toggleTheme, settings, settingsLoading, refreshSettings, updateSettings,
    toasts, pushToast, dismissToast, refreshKey, triggerRefresh,
  }), [user, token, authLoading, login, register, loginDemo, logout, theme, toggleTheme, settings, settingsLoading, refreshSettings, updateSettings, toasts, pushToast, dismissToast, refreshKey, triggerRefresh]);

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used within AppProvider');
  return ctx;
}
