import React, { useState } from 'react';
import { Eye, EyeOff, FileCheck2, KeyRound, Lock, ShieldAlert, ShieldCheck, Users } from 'lucide-react';
import { useAdminAuth } from '../context/AdminAuthContext';
import { AdminThemeToggle } from '../components/ui';

export function AdminLoginPage() {
  const { login } = useAdminAuth();
  const [email, setEmail] = useState('superadmin1@disansong.vn');
  const [password, setPassword] = useState('Admin@123456');
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectPreset = (presetEmail: string, presetPw: string) => {
    setEmail(presetEmail);
    setPassword(presetPw);
    setError(null);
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
    'w-full h-11 px-3.5 rounded-xl bg-surface border border-border text-sm text-ink placeholder:text-ink-muted focus:border-accent';

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-canvas">
      {/* Left Lacquer Night Security Architecture Panel */}
      <aside className="relative hidden lg:flex lg:col-span-5 flex-col justify-between overflow-hidden bg-night p-11 text-white border-r border-white/10">
        <div className="absolute inset-0 lattice opacity-75 pointer-events-none" aria-hidden="true" />
        <div
          className="absolute -bottom-24 -right-24 w-80 h-80 rounded-full bg-accent/25 blur-3xl pointer-events-none"
          aria-hidden="true"
        />

        <div className="relative flex items-center gap-3">
          <span className="w-11 h-11 rounded-2xl bg-white/10 border border-[#D49B35]/40 flex items-center justify-center shadow-sm">
            <ShieldCheck className="w-5 h-5 text-[#F0C66F]" aria-hidden="true" />
          </span>
          <div>
            <span className="font-display font-bold text-xl block leading-none">
              Di Sản Sống · Admin
            </span>
            <span className="font-mono text-[11px] text-night-accent mt-1 block">
              ISOLATED CONTROL PLANE (:8001)
            </span>
          </div>
        </div>

        <div className="relative max-w-md space-y-6">
          <div>
            <span className="inline-block px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold tracking-[0.14em] uppercase text-[#F0C66F]">
              Kiến trúc Zero-Trust nội bộ
            </span>
            <h2 className="mt-4 font-display font-bold text-3xl xl:text-4xl leading-tight text-balance">
              Điều hành kiểm duyệt, đối soát &amp; an toàn hệ thống.
            </h2>
          </div>

          <ul className="space-y-3.5 text-xs text-night-text">
            {[
              [KeyRound, 'Giới hạn kết nối theo danh sách IP Allowlist được cấp phép.'],
              [Lock, 'Cơ chế Single Active Session (30 phút) chống chiếm quyền phiên.'],
              [Users, 'Hoàn tiền vượt ngưỡng bắt buộc Dry-run HMAC & 2 Super Admin ký duyệt.'],
              [FileCheck2, 'Nhật ký WORM Audit nối chuỗi băm SHA-256 khóa sửa/xóa tại CSDL.'],
            ].map(([Icon, text], i) => {
              const I = Icon as React.ComponentType<{ className?: string }>;
              return (
                <li key={i} className="flex items-start gap-3">
                  <span className="w-8 h-8 shrink-0 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center">
                    <I className="w-4 h-4 text-night-accent" />
                  </span>
                  <span className="pt-1 leading-relaxed">{text as string}</span>
                </li>
              );
            })}
          </ul>
        </div>

        <p className="relative text-xs text-[#A89A8A] font-mono">
          admin-api :8001 · Phân tách độc lập với Public Web (:3000)
        </p>
      </aside>

      {/* Right Login Studio */}
      <div className="lg:col-span-7 flex flex-col justify-between px-4 sm:px-8 py-8 paper-grain">
        <div className="flex items-center justify-between">
          <div className="lg:hidden flex items-center gap-2 text-xs font-bold tracking-widest uppercase text-accent">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>Di Sản Sống · Admin</span>
          </div>
          <div className="ml-auto">
            <AdminThemeToggle />
          </div>
        </div>

        <div className="w-full max-w-md mx-auto my-8 tab-enter">
          <div className="rounded-3xl border border-border-warm bg-surface p-7 sm:p-8 shadow-[var(--shadow-card)]">
            <p className="text-[11px] font-bold tracking-[0.14em] uppercase text-accent">
              Xác thực Quản trị viên
            </p>
            <h1 className="mt-1.5 font-display font-bold text-3xl text-ink">
              Đăng nhập Cổng Admin
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-ink-muted leading-relaxed">
              Vai trò <strong>Super Admin</strong> tích hợp toàn quyền Tài chính &amp; Analyst;{' '}
              <strong>Content Manager</strong> phụ trách kiểm duyệt Làng nghề &amp; Tour.
            </p>

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label htmlFor="admin-email" className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-1.5">
                  Email công vụ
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
                <label htmlFor="admin-password" className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-1.5">
                  Mật khẩu
                </label>
                <div className="relative">
                  <input
                    id="admin-password"
                    type={showPw ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${inputCls} pr-11`}
                  />
                  <button
                    type="button"
                    aria-label={showPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
                  >
                    {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-3 rounded-xl"
                >
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-12 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-all cursor-pointer"
              >
                <Lock className="w-4 h-4" aria-hidden="true" />
                <span>{submitting ? 'Đang thiết lập phiên bảo mật...' : 'Đăng nhập Cổng Admin'}</span>
              </button>
            </form>

            {import.meta.env.DEV && (
              <div className="mt-6 pt-5 border-t border-dashed border-border-warm">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  Tài khoản kiểm thử nhanh (Dev):
                </p>
                <div className="mt-2.5 grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => selectPreset('superadmin1@disansong.vn', 'Admin@123456')}
                    className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      email === 'superadmin1@disansong.vn'
                        ? 'border-accent bg-accent-soft'
                        : 'border-border bg-canvas hover:border-accent'
                    }`}
                  >
                    <p className="text-xs font-bold text-accent">Super Admin 1</p>
                    <p className="text-[10px] text-ink-muted mt-0.5">Analyst + Duyệt 1/2</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPreset('superadmin2@disansong.vn', 'Admin@123456')}
                    className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      email === 'superadmin2@disansong.vn'
                        ? 'border-accent bg-accent-soft'
                        : 'border-border bg-canvas hover:border-accent'
                    }`}
                  >
                    <p className="text-xs font-bold text-accent">Super Admin 2</p>
                    <p className="text-[10px] text-ink-muted mt-0.5">Dual-Approval 2/2</p>
                  </button>
                  <button
                    type="button"
                    onClick={() => selectPreset('content@disansong.vn', 'Content@123456')}
                    className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      email === 'content@disansong.vn'
                        ? 'border-accent bg-accent-soft'
                        : 'border-border bg-canvas hover:border-accent'
                    }`}
                  >
                    <p className="text-xs font-bold text-ink">Content Mgr</p>
                    <p className="text-[10px] text-ink-muted mt-0.5">Duyệt Xưởng / Tour</p>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="text-center text-[11px] text-ink-muted">
          Mọi phiên truy cập đều được ghi nhận IP và chữ ký phiên đơn lẻ.
        </div>
      </div>
    </div>
  );
}
