import React, { Suspense, lazy } from 'react';
import { AdminAuthProvider, useAdminAuth } from './context/AdminAuthContext';
import { AdminLoginPage } from './pages/AdminLoginPage';

const AdminLayout = lazy(() =>
  import('./components/AdminLayout').then((m) => ({ default: m.AdminLayout }))
);

function AdminLoadingScreen({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="min-h-screen bg-canvas flex flex-col items-center justify-center gap-3 text-sm text-ink-muted"
    >
      <div className="skeleton w-10 h-10 rounded-xl" aria-hidden="true" />
      {label}
    </div>
  );
}

function AdminRoot() {
  const { adminUser, loading } = useAdminAuth();

  if (loading) {
    return <AdminLoadingScreen label="Đang kiểm tra phiên Admin..." />;
  }

  return adminUser ? (
    <Suspense fallback={<AdminLoadingScreen label="Đang tải không gian quản trị..." />}>
      <AdminLayout />
    </Suspense>
  ) : (
    <AdminLoginPage />
  );
}

export default function App() {
  return (
    <AdminAuthProvider>
      <AdminRoot />
    </AdminAuthProvider>
  );
}
