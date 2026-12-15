import React, { useState } from 'react';
import { KeyRound, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { useAdminAuth } from '../context/AdminAuthContext';

export function AdminLoginPage() {
  const { login } = useAdminAuth();
  const [email, setEmail] = useState('superadmin1@disansong.vn');
  const [password, setPassword] = useState('Admin@123456');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectPreset = (presetEmail: string, presetPw: string) => {
    setEmail(presetEmail);
    setPassword(presetPw);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await login(email, password);
    setSubmitting(false);
    if ('error' in res) {
      setError(res.error);
    }
  };

  const inputCls =
    'w-full h-11 px-3.5 rounded-lg bg-surface border border-border text-sm text-ink placeholder:text-ink-muted';

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-canvas">
      {/* Brand / trust panel */}
      <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-night p-12 text-white">
        <div className="absolute inset-0 lattice" aria-hidden="true" />
        <div className="relative flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center">
            <ShieldCheck className="w-5 h-5 text-[#F59E0B]" aria-hidden="true" />
          </span>
          <span className="font-display font-bold text-xl">Di Sản Sống · Admin</span>
        </div>

        <div className="relative max-w-md">
          <h2 className="font-display font-bold text-4xl leading-tight text-balance">
            Cổng quản trị an toàn cho nền tảng làng nghề.
          </h2>
          <ul className="mt-8 space-y-4 text-sm text-[#E4D8C8]">
            {[
              [KeyRound, 'Chỉ chấp nhận kết nối từ địa chỉ IP trong danh sách cho phép.'],
              [Lock, 'Một phiên duy nhất mỗi tài khoản.'],
              [ShieldCheck, 'Mọi thao tác được ghi vào nhật ký Audit không thể sửa.'],
            ].map(([Icon, text], i) => {
              const I = Icon as React.ComponentType<{ className?: string }>;
              return (
                <li key={i} className="flex gap-3">
                  <span className="w-8 h-8 shrink-0 rounded-lg bg-white/10 flex items-center justify-center">
                    <I className="w-4 h-4 text-[#F2B48F]" />
                  </span>
                  <span className="pt-1 leading-relaxed">{text as string}</span>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="relative text-xs text-[#A89A8A]">
          Kết nối riêng tới <code className="font-mono">admin-api :8001</code> · Chỉ cho phép IP trong danh sách.
        </p>
      </aside>

      {/* Form */}
      <div className="flex items-center justify-center px-4 py-12 paper-grain">
        <div className="w-full max-w-md tab-enter">
          <div className="lg:hidden flex items-center gap-2.5 text-xs font-semibold tracking-widest uppercase text-accent">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>Di Sản Sống · Admin</span>
          </div>
          <h1 className="mt-2 lg:mt-0 font-display font-bold text-3xl text-ink">
            Đăng nhập Quản trị viên
          </h1>
          <p className="mt-2 text-sm text-ink-muted leading-relaxed">
            Nhập thông tin tài khoản để vào cổng quản trị. Super Admin có đầy đủ quyền Analyst.
          </p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div>
              <label htmlFor="admin-email" className="block text-sm font-medium text-ink mb-1.5">
                Email quản trị
              </label>
              <input
                id="admin-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputCls}
              />
            </div>

            <div>
              <label htmlFor="admin-password" className="block text-sm font-medium text-ink mb-1.5">
                Mật khẩu
              </label>
              <input
                id="admin-password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className={inputCls}
              />
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 text-sm font-medium text-danger bg-danger-soft px-3.5 py-3 rounded-lg"
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4" aria-hidden="true" />
              <span>{submitting ? 'Đang đăng nhập...' : 'Đăng nhập cổng Admin'}</span>
            </button>
          </form>

          <div className="mt-8 pt-6 border-t border-border-warm">
            <p className="text-xs font-semibold text-ink-muted">
              Tài khoản mẫu (tự điền mật khẩu):
            </p>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => selectPreset('superadmin1@disansong.vn', 'Admin@123456')}
                className="p-3 rounded-xl border border-accent/40 bg-accent-soft hover:border-accent text-left transition-colors cursor-pointer"
              >
                <p className="text-sm font-semibold text-accent">Super Admin</p>
                <p className="text-xs text-ink">Kiêm Analyst</p>
              </button>
              <button
                type="button"
                onClick={() => selectPreset('content@disansong.vn', 'Content@123456')}
                className="p-3 rounded-xl border border-border bg-surface hover:border-accent text-left transition-colors cursor-pointer"
              >
                <p className="text-sm font-semibold text-ink">Content Manager</p>
                <p className="text-xs text-ink-muted">Duyệt Provider / Tour</p>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
