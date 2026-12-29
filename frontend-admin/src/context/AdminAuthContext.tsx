import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { ShieldCheck, X } from 'lucide-react';
import {
  AdminApiError,
  adminFetch,
  clearAdminSession,
  getAdminSession,
  saveAdminSession,
  setOnAdminUnauthorized,
} from '../api/adminApi';

export type AdminRole = 'super_admin';

export interface AdminUser {
  id: string;
  email: string;
  fullName: string;
  roles: AdminRole[];
  mfaEnabled: boolean;
  mfaSetupRequired: boolean;
}

interface ConfirmPromptState {
  title: string;
  resolve: (ok: boolean) => void;
}

interface AdminAuthContextValue {
  adminUser: AdminUser | null;
  isSuperAdmin: boolean;
  loading: boolean;
  login: (
    email: string,
    password: string,
    mfaCode?: string
  ) => Promise<{ ok: true } | { ok: false; error: string; mfaRequired?: boolean }>;
  refreshAdminProfile: () => Promise<void>;
  logout: () => Promise<void>;
  confirmAction: (actionTitle: string) => Promise<boolean>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

export function AdminAuthProvider({ children }: { children: React.ReactNode }) {
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [confirmPrompt, setConfirmPrompt] = useState<ConfirmPromptState | null>(null);
  const promptResolvedRef = useRef(false);
  const confirmDialogRef = useRef<HTMLDialogElement | null>(null);
  const confirmTitleId = useId();
  const confirmDescId = useId();

  const settleConfirm = useCallback((ok: boolean) => {
    if (promptResolvedRef.current) return;
    promptResolvedRef.current = true;
    setConfirmPrompt((cur) => {
      cur?.resolve(ok);
      return null;
    });
  }, []);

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
        mfaEnabled: Boolean(res.mfa_enabled ?? res.user?.mfa_enabled),
        mfaSetupRequired: Boolean(res.mfa_setup_required),
      });
    } catch {
      clearAdminSession();
      setAdminUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setOnAdminUnauthorized(() => {
      setAdminUser(null);
      setConfirmPrompt((prev) => {
        if (prev && !promptResolvedRef.current) {
          promptResolvedRef.current = true;
          prev.resolve(false);
        }
        return null;
      });
    });
    return () => setOnAdminUnauthorized(null);
  }, []);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  useEffect(() => {
    const dialog = confirmDialogRef.current;
    if (!dialog) return;
    if (confirmPrompt && adminUser) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [confirmPrompt, adminUser]);

  const login = async (email: string, password: string, mfaCode?: string) => {
    try {
      const payload: Record<string, string> = { email, password };
      if (mfaCode && mfaCode.trim()) {
        payload.mfa_code = mfaCode.trim();
      }
      const res = await adminFetch('/api/v1/admin/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(payload),
      });
      saveAdminSession(res.access_token);
      setAdminUser({
        id: res.user.id,
        email: res.user.email,
        fullName: res.user.full_name,
        roles: res.roles || res.user.roles || [],
        mfaEnabled: Boolean(res.mfa_enabled),
        mfaSetupRequired: Boolean(res.mfa_setup_required),
      });
      return { ok: true as const };
    } catch (err) {
      const isMfaReq = err instanceof AdminApiError && err.code === 'MFA_REQUIRED';
      const msg = err instanceof AdminApiError ? err.message : 'Đăng nhập Admin thất bại.';
      return { ok: false as const, error: msg, mfaRequired: isMfaReq };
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
      setConfirmPrompt((prev) => {
        if (prev && !promptResolvedRef.current) {
          prev.resolve(false);
        }
        promptResolvedRef.current = false;
        return { title: actionTitle, resolve };
      });
    });
  };

  const roles = adminUser?.roles || [];
  const isSuperAdmin = roles.includes('super_admin');

  return (
    <AdminAuthContext.Provider
      value={{
        adminUser,
        isSuperAdmin,
        loading,
        login,
        refreshAdminProfile: restoreSession,
        logout,
        confirmAction,
      }}
    >
      {children}

      {confirmPrompt && adminUser && (
        <dialog
          ref={confirmDialogRef}
          {...({ closedby: 'closerequest' } as Record<string, unknown>)}
          aria-labelledby={confirmTitleId}
          aria-describedby={confirmDescId}
          onCancel={(e) => {
            e.preventDefault();
            settleConfirm(false);
          }}
          onClose={() => {
            if (!promptResolvedRef.current) {
              settleConfirm(false);
            }
          }}
          className="dss-dialog max-w-md"
        >
          <div className="w-full rounded-3xl bg-surface border border-border-warm overflow-hidden shadow-[var(--shadow-lift)]">
            <div className="bg-night text-white px-5 py-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-[#F0C66F]" aria-hidden="true" />
                <h3 id={confirmTitleId} className="font-display font-bold text-base text-white">
                  Xác nhận thao tác có ghi Audit Log
                </h3>
              </div>
              <button
                type="button"
                onClick={() => settleConfirm(false)}
                aria-label="Đóng hộp thoại"
                className="p-1.5 rounded-lg text-night-text hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div
                id={confirmDescId}
                className="rounded-xl bg-canvas border border-border-warm p-3.5 text-xs text-ink-body space-y-1"
              >
                <p className="text-ink-muted">Hành động chuẩn bị thực thi:</p>
                <p className="font-semibold text-sm text-ink">{confirmPrompt.title}</p>
              </div>
              <p className="text-[11px] text-ink-muted leading-relaxed">
                Thao tác này sẽ được lưu vĩnh viễn vào nhật ký kiểm toán dưới tài khoản{' '}
                <strong className="font-mono text-ink">{adminUser.email}</strong>.
              </p>
              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  autoFocus
                  onClick={() => settleConfirm(false)}
                  className="px-4 min-h-10 py-2 rounded-xl border border-border bg-canvas hover:bg-surface-muted text-xs font-semibold text-ink transition-colors cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="button"
                  onClick={() => settleConfirm(true)}
                  className="px-4 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold shadow-2xs transition-colors active:scale-[0.985] cursor-pointer"
                >
                  Xác nhận thực thi
                </button>
              </div>
            </div>
          </div>
        </dialog>
      )}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth() {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used inside AdminAuthProvider');
  return ctx;
}