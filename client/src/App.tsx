import React, { Suspense } from 'react';
import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { useApp } from './context/AppContext';
import Sidebar from './components/Sidebar';
import Topbar from './components/Topbar';
import ToastHost from './components/Toast';
import Loading from './components/Loading';
import LoginPage from './pages/LoginPage';
import DashboardPage from './pages/DashboardPage';
import LiveMonitoringPage from './pages/LiveMonitoringPage';
import FaultDiagnosisPage from './pages/FaultDiagnosisPage';
import PredictiveAnalysisPage from './pages/PredictiveAnalysisPage';
import AlertsPage from './pages/AlertsPage';
import HistoryPage from './pages/HistoryPage';
import ReportsSettingsPage from './pages/ReportsSettingsPage';

function ProtectedLayout() {
  const { user, authLoading } = useApp();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-navy-950 flex items-center justify-center">
        <Loading label="Loading PulseGuard..." />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-navy-950 text-slate-900 dark:text-slate-100">
      <div className="flex min-h-screen">
        <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
        <div className="flex-1 min-w-0 flex flex-col">
          <Topbar onMenu={() => setMobileOpen(true)} />
          <main className="flex-1 p-4 sm:p-6 lg:p-8 min-w-0">
            <div className="max-w-[1680px] mx-auto">
              <Suspense fallback={<Loading label="Loading page..." />}>
                <Outlet />
              </Suspense>
            </div>
          </main>
          <footer className="px-6 py-4 text-xs text-slate-500 dark:text-slate-500 border-t border-slate-200/70 dark:border-navy-700/60">
            PulseGuard Device Health Prognostics Framework — real-time monitoring, rule-based fault diagnosis, and ML-assisted risk analysis. No fake sensor values or future-failure claims.
          </footer>
        </div>
      </div>
    </div>
  );
}

function PublicOnly({ children }: { children: React.ReactNode }) {
  const { user, authLoading } = useApp();
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-navy-950 flex items-center justify-center">
        <Loading label="Loading..." />
      </div>
    );
  }
  if (user) return <Navigate to="/" replace />;
  return <>{children}</>;
}

export default function App() {
  return (
    <>
      <Routes>
        <Route path="/login" element={<PublicOnly><LoginPage /></PublicOnly>} />
        <Route element={<ProtectedLayout />}>
          <Route path="/" element={<DashboardPage />} />
          <Route path="/monitoring" element={<LiveMonitoringPage />} />
          <Route path="/faults" element={<FaultDiagnosisPage />} />
          <Route path="/predictions" element={<PredictiveAnalysisPage />} />
          <Route path="/alerts" element={<AlertsPage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/reports" element={<ReportsSettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ToastHost />
    </>
  );
}
