import React from 'react';
import { AdminLayout } from './components/AdminLayout';
import { AdminAuthProvider, useAdminAuth } from './context/AdminAuthContext';
import { AdminLoginPage } from './pages/AdminLoginPage';

function AdminRoot() {
  const { adminUser, loading } = useAdminAuth();

  if (loading) {
    return (
      <div
        role="status"
        className="min-h-screen bg-canvas flex flex-col items-center justify-center gap-3 text-sm text-ink-muted"
      >
        <div className="skeleton w-10 h-10 rounded-xl" aria-hidden="true" />
        Đang kiểm tra phiên Admin...
      </div>
    );
  }

  return adminUser ? <AdminLayout /> : <AdminLoginPage />;
}

export default function App() {
  return (
    <AdminAuthProvider>
      <AdminRoot />
    </AdminAuthProvider>
  );
}
