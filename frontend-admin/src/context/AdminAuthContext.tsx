import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import {
  AdminApiError,
  adminFetch,
  clearAdminSession,
  getAdminSession,
  saveAdminSession,
} from '../api/adminApi';

export type AdminRole = 'content_manager' | 'super_admin';

export interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  roles: AdminRole[];
}

interface ConfirmPromptState {
  title: string;
  resolve: (ok: boolean) => void;
}

interface AdminAuthContextValue {
  adminUser: AdminUser | null;
  isSuperAdmin: boolean;
  isContentManager: boolean;
  loading: boolean;
  login: (email: string, password: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  logout: () => Promise<void>;
  confirmAction: (actionTitle: string) => Promise<boolean>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

export function AdminAuthProvider({ children }: { children: React.ReactNode }) {
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmPrompt, setConfirmPrompt] = useState<ConfirmPromptState | null>(null);

  const restoreSession = useCallback(async () => {
    const { token } = getAdminSession();
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const res = await adminFetch('/api/v1/admin/me');
      setAdminUser({
        id: res.user.id,
        email: res.user.email,
        fullName: res.user.full_name,
        roles: res.roles || res.user.roles || [],
      });
    } catch {
      clearAdminSession();
      setAdminUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  const login = async (email: string, password: string) => {
    try {
      const res = await adminFetch('/api/v1/admin/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ email, password }),
      });
      saveAdminSession(res.access_token);
      setAdminUser({
        id: res.user.id,
        email: res.user.email,
        fullName: res.user.full_name,
        roles: res.user.roles || [],
      });
      return { ok: true as const };
    } catch (err) {
      const msg = err instanceof AdminApiError ? err.message : 'Đăng nhập Admin thất bại.';
      return { ok: false as const, error: msg };
    }
  };

  const logout = async () => {
    try {
      await adminFetch('/api/v1/admin/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    clearAdminSession();
    setAdminUser(null);
  };

  const confirmAction = (actionTitle: string) => {
    return new Promise<boolean>((resolve) => {
      setConfirmPrompt({ title: actionTitle, resolve });
    });
  };

  const roles = adminUser?.roles || [];
  const isSuperAdmin = roles.includes('super_admin');
  const isContentManager = roles.includes('content_manager');

  return (
    <AdminAuthContext.Provider
      value={{
        adminUser,
        isSuperAdmin,
        isContentManager,
        loading,
        login,
        logout,
        confirmAction,
      }}
    >
      {children}

      {confirmPrompt && adminUser && (
        <div className="fixed inset-0 z-50 bg-night/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Xác nhận thao tác"
            className="tab-enter w-full max-w-md rounded-2xl bg-surface border border-border-warm p-6 space-y-4 shadow-[var(--shadow-lift)]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-accent">
                <ShieldCheck className="w-5 h-5" />
                <h3 className="font-display font-bold text-lg text-ink">
                  Xác nhận thao tác
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  confirmPrompt.resolve(false);
                  setConfirmPrompt(null);
                }}
                aria-label="Đóng"
                className="p-1 text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-ink-muted">
              Đây là thao tác nhạy cảm. Xác nhận để thực hiện:{' '}
              <strong className="text-ink">{confirmPrompt.title}</strong>
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  confirmPrompt.resolve(false);
                  setConfirmPrompt(null);
                }}
                className="px-4 min-h-11 py-2 rounded-lg border border-border text-xs cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                autoFocus
                onClick={() => {
                  confirmPrompt.resolve(true);
                  setConfirmPrompt(null);
                }}
                className="px-4 min-h-11 py-2 rounded-lg bg-accent text-white text-xs font-medium cursor-pointer"
              >
                Xác nhận thực thi
              </button>
            </div>
          </div>
        </div>
      )}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth() {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  return ctx;
}
