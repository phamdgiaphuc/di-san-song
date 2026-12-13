import React, { useState } from 'react';
import { KeyRound, Lock, ShieldAlert, ShieldCheck } from 'lucide-react';
import { fetchDevTotp } from '../api/adminApi';
import { useAdminAuth } from '../context/AdminAuthContext';

export function AdminLoginPage() {
  const { login } = useAdminAuth();
  const [email, setEmail] = useState('superadmin1@disansong.vn');
  const [password, setPassword] = useState('Admin@123456');
  const [mfaCode, setMfaCode] = useState('');
  const [totpHint, setTotpHint] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const loadDevTotp = async (targetEmail: string) => {
    setError(null);
    try {
      const res = await fetchDevTotp(targetEmail);
      setMfaCode(res.totp);
      setTotpHint(`Mã TOTP dev còn hiệu lực ${res.expires_in_seconds}s`);
    } catch {
      setTotpHint('Không lấy được mã TOTP dev (chỉ hỗ trợ ở môi trường dev).');
    }
  };

  const selectPreset = async (presetEmail: string, presetPw: string) => {
    setEmail(presetEmail);
    setPassword(presetPw);
    await loadDevTotp(presetEmail);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const res = await login(email, password, mfaCode);
    setSubmitting(false);
    if ('error' in res) {
      setError(res.error);
    }
  };

  const inputCls =
    'w-full h-11 px-3.5 rounded-lg bg-[#FFFDF8] border border-[#DDD1BE] text-sm text-[#2C221A] placeholder:text-[#9A8B7B]';

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-2 bg-[#FBF7EE]">
      {/* Brand / trust panel */}
      <aside className="relative hidden lg:flex flex-col justify-between overflow-hidden bg-[#2C221A] p-12 text-[#FFFDF8]">
        <div className="absolute inset-0 lattice" aria-hidden="true" />
        <div
          className="absolute -top-32 -right-32 w-96 h-96 rounded-full bg-[#AD421E]/30 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative flex items-center gap-3">
          <span className="w-10 h-10 rounded-xl bg-[#FFFDF8]/10 border border-white/15 flex items-center justify-center">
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
              [KeyRound, 'Bắt buộc xác thực hai lớp (MFA TOTP) cho mọi thao tác nhạy cảm.'],
              [Lock, 'Một phiên duy nhất mỗi tài khoản, tự hết hạn sau 30 phút.'],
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
          <div className="lg:hidden flex items-center gap-2.5 text-xs font-semibold tracking-widest uppercase text-[#AD421E]">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
            <span>Di Sản Sống · Admin</span>
          </div>
          <h1 className="mt-2 lg:mt-0 font-display font-bold text-3xl text-[#2C221A]">
            Đăng nhập Quản trị viên
          </h1>
          <p className="mt-2 text-sm text-[#6C5E52] leading-relaxed">
            Nhập thông tin tài khoản và mã MFA để vào cổng quản trị. Super Admin có đầy đủ quyền Analyst.
          </p>

          <form onSubmit={handleSubmit} className="mt-7 space-y-5">
            <div>
              <label htmlFor="admin-email" className="block text-sm font-medium text-[#2C221A] mb-1.5">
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
              <label htmlFor="admin-password" className="block text-sm font-medium text-[#2C221A] mb-1.5">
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

            <div>
              <label htmlFor="admin-mfa" className="block text-sm font-medium text-[#2C221A] mb-1.5">
                Mã xác thực MFA (6 chữ số)
              </label>
              <div className="flex gap-2">
                <input
                  id="admin-mfa"
                  type="text"
                  inputMode="numeric"
                  pattern="\d{6}"
                  maxLength={6}
                  required
                  autoComplete="one-time-code"
                  value={mfaCode}
                  onChange={(e) => setMfaCode(e.target.value)}
                  placeholder="123456"
                  className={`${inputCls} flex-1 font-mono tracking-[0.35em] text-center`}
                />
                <button
                  type="button"
                  onClick={() => loadDevTotp(email)}
                  className="px-3.5 h-11 rounded-lg border border-[#DDD1BE] bg-[#FFFDF8] hover:border-[#AD421E] text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
                >
                  <KeyRound className="w-3.5 h-3.5 text-[#AD421E]" aria-hidden="true" />
                  <span>Lấy mã (Dev)</span>
                </button>
              </div>
              {totpHint && <p className="mt-1.5 text-xs text-[#25613A]">{totpHint}</p>}
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 text-sm font-medium text-[#9B2C20] bg-[#FBE4E1] px-3.5 py-3 rounded-lg"
              >
                <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-12 rounded-lg bg-[#AD421E] hover:bg-[#913415] disabled:opacity-60 text-white text-sm font-semibold shadow-sm inline-flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Lock className="w-4 h-4" aria-hidden="true" />
              <span>{submitting ? 'Đang xác thực MFA...' : 'Đăng nhập cổng Admin'}</span>
            </button>
          </form>

          <div className="mt-8 pt-6 border-t border-[#E4DAC9]">
            <p className="text-xs font-semibold text-[#6C5E52]">
              Tài khoản mẫu (tự điền mật khẩu và lấy mã MFA dev):
            </p>
            <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => selectPreset('superadmin1@disansong.vn', 'Admin@123456')}
                className="p-3 rounded-xl border border-[#AD421E]/40 bg-[#F9EBE4] hover:border-[#AD421E] text-left transition-colors cursor-pointer"
              >
                <p className="text-sm font-semibold text-[#AD421E]">Super Admin</p>
                <p className="text-xs text-[#2C221A]">Kiêm Analyst</p>
              </button>
              <button
                type="button"
                onClick={() => selectPreset('content@disansong.vn', 'Content@123456')}
                className="p-3 rounded-xl border border-[#DDD1BE] bg-[#FFFDF8] hover:border-[#AD421E] text-left transition-colors cursor-pointer"
              >
                <p className="text-sm font-semibold text-[#2C221A]">Content Manager</p>
                <p className="text-xs text-[#6C5E52]">Duyệt Provider / Tour</p>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
