import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { KeyRound, ShieldCheck, X } from 'lucide-react';
import {
  AdminApiError,
  adminFetch,
  clearAdminSession,
  fetchDevTotp,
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

interface MfaPromptState {
  title: string;
  resolve: (code: string | null) => void;
}

interface AdminAuthContextValue {
  adminUser: AdminUser | null;
  isSuperAdmin: boolean;
  isContentManager: boolean;
  expiresAt: string | null;
  loading: boolean;
  login: (email: string, password: string, mfaCode: string) => Promise<{ ok: true } | { ok: false; error: string }>;
  logout: () => Promise<void>;
  requestMfaCode: (actionTitle: string) => Promise<string | null>;
}

const AdminAuthContext = createContext<AdminAuthContextValue | null>(null);

export function AdminAuthProvider({ children }: { children: React.ReactNode }) {
  const [adminUser, setAdminUser] = useState<AdminUser | null>(null);
  const [expiresAt, setExpiresAt] = useState<string | null>(() => getAdminSession().expiresAt);
  const [loading, setLoading] = useState(true);
  const [mfaPrompt, setMfaPrompt] = useState<MfaPromptState | null>(null);
  const [mfaInput, setMfaInput] = useState('');

  const restoreSession = useCallback(async () => {
    const { token, expiresAt: exp } = getAdminSession();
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
      setExpiresAt(exp);
    } catch {
      clearAdminSession();
      setAdminUser(null);
      setExpiresAt(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    restoreSession();
  }, [restoreSession]);

  const login = async (email: string, password: string, mfaCode: string) => {
    try {
      const res = await adminFetch('/api/v1/admin/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ email, password, mfa_code: mfaCode }),
      });
      saveAdminSession(res.access_token, res.expires_at);
      setExpiresAt(res.expires_at);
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
    setExpiresAt(null);
  };

  const requestMfaCode = (actionTitle: string) => {
    return new Promise<string | null>((resolve) => {
      setMfaInput('');
      setMfaPrompt({ title: actionTitle, resolve });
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
        expiresAt,
        loading,
        login,
        logout,
        requestMfaCode,
      }}
    >
      {children}

      {mfaPrompt && adminUser && (
        <div className="fixed inset-0 z-50 bg-[#2C221A]/55 backdrop-blur-sm flex items-center justify-center p-4">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Xác thực MFA"
            className="tab-enter w-full max-w-md rounded-2xl bg-[#FFFDF8] border border-[#E4DAC9] p-6 space-y-4 shadow-[var(--shadow-lift)]"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2 text-[#AD421E]">
                <ShieldCheck className="w-5 h-5" />
                <h3 className="font-display font-bold text-lg text-[#2C221A]">
                  Xác thực MFA
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  mfaPrompt.resolve(null);
                  setMfaPrompt(null);
                }}
                aria-label="Đóng"
                className="p-1 text-[#6C5E52] hover:text-[#2C221A] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#6C5E52]">
              Đây là thao tác nhạy cảm. Nhập mã MFA để xác nhận:{' '}
              <strong className="text-[#2C221A]">{mfaPrompt.title}</strong>
            </p>
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                autoFocus
                value={mfaInput}
                onChange={(e) => setMfaInput(e.target.value)}
                placeholder="Nhập mã TOTP 6 chữ số"
                className="flex-1 h-11 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] font-mono text-base tracking-[0.3em] text-center"
              />
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await fetchDevTotp(adminUser.email);
                    setMfaInput(res.totp);
                  } catch {
                    // ignore
                  }
                }}
                className="px-3 h-10 rounded-lg border border-[#DDD1BE] bg-[#F7F0E3] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <KeyRound className="w-3.5 h-3.5 text-[#AD421E]" />
                <span>Lấy mã (Dev)</span>
              </button>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  mfaPrompt.resolve(null);
                  setMfaPrompt(null);
                }}
                className="px-4 py-2 rounded-lg border border-[#DDD1BE] text-xs cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="button"
                disabled={!/^\d{6}$/.test(mfaInput.trim())}
                onClick={() => {
                  mfaPrompt.resolve(mfaInput.trim());
                  setMfaPrompt(null);
                }}
                className="px-4 py-2 rounded-lg bg-[#AD421E] disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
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
