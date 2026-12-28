import React, { useEffect, useRef, useState } from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  Mail,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useAdminAuth } from '../context/AdminAuthContext';
import { AdminThemeToggle, Button, LotusLogoIcon } from '../components/ui';

const REMEMBER_EMAIL_KEY = 'dss_admin_remember_email';

/** Subtle Vietnamese temple pavilion, misty mountains & cloud motif (ref-2.png + ref-1.png) */
function HeritagePavilionFooterArt() {
  return (
    <svg
      viewBox="0 0 1440 240"
      fill="none"
      preserveAspectRatio="xMidYMax slice"
      className="block w-full h-full"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="dss-sky-glow" x1="720" y1="0" x2="720" y2="240" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--color-gold-bright)" stopOpacity="0.0" />
          <stop offset="100%" stopColor="var(--color-gold-bright)" stopOpacity="0.16" />
        </linearGradient>
        <linearGradient id="dss-hill-back" x1="720" y1="60" x2="720" y2="240" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--color-moss)" stopOpacity="0.14" />
          <stop offset="100%" stopColor="var(--color-moss)" stopOpacity="0.28" />
        </linearGradient>
        <linearGradient id="dss-hill-front" x1="720" y1="110" x2="720" y2="240" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.10" />
          <stop offset="100%" stopColor="var(--color-burgundy)" stopOpacity="0.22" />
        </linearGradient>
      </defs>

      <rect width="1440" height="240" fill="url(#dss-sky-glow)" />

      {/* Auspicious clouds */}
      <g stroke="var(--color-gold)" strokeOpacity="0.24" strokeWidth="1.5" strokeLinecap="round">
        <path d="M90 128c22-14 48-12 66 2 14-12 36-10 48 3 12-6 26-3 36 6" />
        <path d="M140 100c14-10 32-8 42 3 10-7 22-5 28 3" />
        <path d="M1130 116c20-12 44-10 60 3 14-11 34-9 44 2 12-5 24-2 34 6" />
        <path d="M1196 88c14-9 30-7 40 3" />
      </g>

      {/* Distant misty mountain layers */}
      <path
        d="M0 176 Q140 94 310 138 T680 118 Q870 86 1050 132 T1440 110 V240 H0 Z"
        fill="url(#dss-hill-back)"
      />
      <path
        d="M0 198 Q220 142 460 176 T940 154 Q1180 128 1440 174 V240 H0 Z"
        fill="url(#dss-hill-front)"
      />

      {/* Stylized left Vietnamese pagoda pavilion */}
      <g transform="translate(210 82)" fill="var(--color-burgundy)" fillOpacity="0.28">
        {/* Upper finial */}
        <rect x="74" y="6" width="4" height="14" rx="2" />
        <circle cx="76" cy="5" r="3" />
        {/* Upper curved roof */}
        <path d="M16 48 Q46 42 76 18 Q106 42 136 48 Q144 46 149 38 Q138 56 122 55 H30 Q14 56 3 38 Q8 46 16 48 Z" />
        {/* Middle tier */}
        <rect x="38" y="55" width="76" height="14" rx="2" fillOpacity="0.18" />
        {/* Lower curved roof */}
        <path d="M0 88 Q38 80 76 62 Q114 80 152 88 Q162 85 168 74 Q154 96 134 95 H18 Q-2 96 -16 74 Q-10 85 0 88 Z" />
        {/* Pillars & base */}
        <rect x="30" y="95" width="8" height="60" />
        <rect x="54" y="95" width="8" height="60" />
        <rect x="90" y="95" width="8" height="60" />
        <rect x="114" y="95" width="8" height="60" />
        <rect x="16" y="148" width="120" height="10" rx="2" />
      </g>

      {/* Stylized right temple silhouette & pine trees */}
      <g transform="translate(1000 96)" fill="var(--color-moss)" fillOpacity="0.30">
        <path d="M40 46 Q84 36 128 10 Q172 36 216 46 Q226 43 232 34 Q218 54 198 54 H58 Q38 54 24 34 Q30 43 40 46 Z" />
        <rect x="66" y="54" width="124" height="12" fillOpacity="0.18" />
        <path d="M18 82 Q72 72 128 54 Q184 72 238 82 Q248 79 254 68 Q238 92 214 90 H42 Q18 92 2 68 Q8 79 18 82 Z" />
        <rect x="56" y="90" width="9" height="54" />
        <rect x="92" y="90" width="9" height="54" />
        <rect x="155" y="90" width="9" height="54" />
        <rect x="191" y="90" width="9" height="54" />
        <rect x="38" y="138" width="180" height="10" rx="2" />
      </g>

      {/* Subtle lotus leaves & water ripples near center bottom */}
      <g stroke="var(--color-moss)" strokeOpacity="0.20" strokeWidth="1.4" strokeLinecap="round">
        <path d="M520 210h120M680 210h64M790 210h110" />
        <path d="M580 224h88M720 224h140" />
      </g>
    </svg>
  );
}

export function AdminLoginPage() {
  const { login } = useAdminAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaPrompted, setMfaPrompted] = useState(false);
  const [rememberEmail, setRememberEmail] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const mfaInputRef = useRef<HTMLInputElement | null>(null);

  // Restore remembered email only (NEVER tokens — per G-09 Single Active Session security)
  useEffect(() => {
    try {
      const saved = localStorage.getItem(REMEMBER_EMAIL_KEY);
      if (saved) {
        setEmail(saved);
        setRememberEmail(true);
      }
    } catch {
      // ignore storage errors
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setError(null);
    const cleanEmail = email.trim();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Email quản trị không hợp lệ.');
      return;
    }
    if (!password) {
      setError('Vui lòng nhập mật khẩu quản trị.');
      return;
    }
    if (mfaPrompted && !/^\d{6}$/.test(mfaCode.trim())) {
      setError('Vui lòng nhập mã xác thực 2 bước (MFA) gồm 6 chữ số.');
      return;
    }
    submittingRef.current = true;
    setSubmitting(true);

    try {
      if (rememberEmail && cleanEmail) {
        localStorage.setItem(REMEMBER_EMAIL_KEY, cleanEmail);
      } else {
        localStorage.removeItem(REMEMBER_EMAIL_KEY);
      }
    } catch {
      // ignore storage errors
    }

    try {
      const res = await login(cleanEmail, password, mfaCode);
      if ('error' in res) {
        if (res.mfaRequired) {
          setMfaPrompted(true);
          setTimeout(() => mfaInputRef.current?.focus(), 40);
        }
        setError(res.error);
      }
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full h-11 pl-10 pr-3.5 rounded-xl bg-canvas/70 border border-border text-sm text-ink placeholder:text-ink-muted focus:bg-surface focus:border-moss transition-colors';

  return (
    <div className="relative min-h-screen flex flex-col justify-between bg-canvas paper-grain overflow-hidden">
      {/* Subtle decorative heritage top-right / top-left lattice glow */}
      <div
        className="pointer-events-none absolute -top-32 -left-32 w-96 h-96 rounded-full bg-accent/8 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -top-24 -right-24 w-80 h-80 rounded-full bg-moss/10 blur-3xl"
        aria-hidden="true"
      />

      {/* Top utility bar */}
      <header className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-8 pt-4 sm:pt-5 flex items-center justify-between gap-3">
        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-surface/85 border border-border-warm text-[11px] font-medium text-ink-muted shadow-[var(--shadow-soft)]">
          <ShieldCheck className="w-3.5 h-3.5 text-moss shrink-0" aria-hidden="true" />
          <span className="hidden sm:inline">Cổng quản trị tách biệt</span>
          <span className="font-mono text-[10px] font-semibold text-ink">Zero-Trust</span>
        </div>
        <AdminThemeToggle />
      </header>

      {/* Centered Crisp Ivory Login Card (ref-2.png primary layout) */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 sm:px-6 pt-3 pb-16 sm:pb-24">
        <div className="w-full max-w-[408px] tab-enter">
          <div className="rounded-3xl border border-border-warm bg-surface px-6 py-6 sm:px-8 sm:py-7 shadow-[var(--shadow-card)]">

            {/* Lotus Logo + Brand Heading */}
            <div className="text-center">
              <div className="mx-auto inline-flex items-center justify-center w-14 h-12 rounded-2xl bg-accent-soft/80 border border-accent-border/70 text-accent shadow-[var(--shadow-soft)]">
                <LotusLogoIcon className="w-10 h-8" />
              </div>
              <p className="mt-3 font-display font-bold text-[28px] text-accent tracking-tight leading-none">
                Di Sản Sống
              </p>
              <p className="mt-1 text-[11px] font-semibold uppercase tracking-[0.22em] text-ink-muted">
                Admin
              </p>
            </div>

            <div className="mt-4 pt-4 border-t border-border-warm/80 text-center">
              <h1 className="font-display font-bold text-xl text-ink">
                Đăng nhập quản trị
              </h1>
              <p className="mt-1 text-xs text-ink-muted leading-relaxed">
                Sử dụng tài khoản <strong>Super Admin</strong> để điều hành kiểm duyệt, tài chính và an toàn hệ thống.
              </p>
            </div>

            <form onSubmit={handleSubmit} className="mt-4 space-y-3.5" noValidate>
              <div>
                <label
                  htmlFor="admin-email"
                  className="block text-xs font-semibold text-ink-body mb-1.5"
                >
                  Tài khoản email
                </label>
                <div className="relative">
                  <Mail
                    className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="admin-email"
                    name="email"
                    type="email"
                    required
                    inputMode="email"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'admin-login-error' : undefined}
                    placeholder="superadmin1@disansong.vn"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputCls}
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="admin-password"
                  className="block text-xs font-semibold text-ink-body mb-1.5"
                >
                  Mật khẩu
                </label>
                <div className="relative">
                  <Lock
                    className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="admin-password"
                    name="password"
                    type={showPw ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'admin-login-error' : undefined}
                    placeholder="Nhập mật khẩu quản trị"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className={`${inputCls} pr-11`}
                  />
                  <button
                    type="button"
                    aria-label={showPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    aria-pressed={showPw}
                    onClick={() => setShowPw((v) => !v)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
                  >
                    {showPw ? (
                      <EyeOff className="w-4 h-4" aria-hidden="true" />
                    ) : (
                      <Eye className="w-4 h-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>

              {mfaPrompted && (
                <div className="rounded-2xl border border-moss-border/80 bg-moss-soft/45 p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-moss">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                      Bước 2/2 · Xác thực 2 lớp
                    </span>
                    <span className="font-mono text-[10px] font-semibold text-ink-muted">
                      TOTP · 6 chữ số
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-body leading-relaxed">
                    Mở ứng dụng Authenticator và nhập mã xác thực 6 chữ số đang hiển thị để hoàn tất
                    đăng nhập quản trị.
                  </p>
                  <div>
                    <label
                      htmlFor="admin-mfa-code"
                      className="block text-xs font-semibold text-ink-body mb-1.5"
                    >
                      Mã xác thực 2 bước (TOTP 6 số)
                    </label>
                    <div className="relative">
                      <ShieldCheck
                        className="w-4 h-4 text-moss absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        ref={mfaInputRef}
                        id="admin-mfa-code"
                        name="mfaCode"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        pattern="[0-9]*"
                        maxLength={6}
                        aria-invalid={Boolean(error)}
                        aria-describedby={error ? 'admin-login-error' : undefined}
                        placeholder="Nhập 6 chữ số từ ứng dụng Authenticator"
                        value={mfaCode}
                        onChange={(e) => setMfaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        className={`${inputCls} font-mono tracking-widest`}
                      />
                    </div>
                  </div>
                </div>
              )}

              {/* Remember login checkbox (G-09: client-side email convenience only, never stores tokens) */}
              <div className="flex items-center justify-between gap-2 pt-0.5">
                <label
                  htmlFor="admin-remember-email"
                  className="inline-flex items-center gap-2 text-xs text-ink-body cursor-pointer select-none"
                  title="Chỉ ghi nhớ email đăng nhập trên máy cục bộ. Token phiên không bao giờ lưu vào localStorage."
                >
                  <input
                    id="admin-remember-email"
                    type="checkbox"
                    checked={rememberEmail}
                    onChange={(e) => setRememberEmail(e.target.checked)}
                    className="w-4 h-4 rounded border-border accent-moss cursor-pointer"
                  />
                  <span>Ghi nhớ đăng nhập</span>
                </label>
                <span className="text-[11px] font-mono text-ink-muted">Single Session</span>
              </div>

              {error && (
                <div
                  id="admin-login-error"
                  role="alert"
                  className="flex items-start gap-2 text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-3 rounded-xl"
                >
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{error}</span>
                </div>
              )}

              <Button
                type="submit"
                variant="moss"
                size="lg"
                loading={submitting}
                leftIcon={!submitting ? <Lock className="w-4 h-4" aria-hidden="true" /> : undefined}
                className="w-full mt-2"
              >
                {submitting
                  ? 'Đang thiết lập phiên...'
                  : mfaPrompted
                    ? 'Xác thực & Đăng nhập'
                    : 'Đăng nhập'}
              </Button>
            </form>

            {/* Subtle security disclaimer */}
            <p className="mt-5 pt-4 border-t border-border-warm/70 text-center text-[11px] text-ink-muted leading-relaxed">
              Mọi phiên truy cập đều được kiểm soát IP Allowlist, lưu phiên ngắn hạn và ghi nhật ký
              băm nối chuỗi <span className="font-mono text-ink-body">SHA-256</span>.
            </p>
          </div>
        </div>
      </main>

      {/* Bottom Vietnamese Heritage Pavilion & Cloud Illustration (ref-2.png) */}
      <div className="pointer-events-none select-none absolute inset-x-0 bottom-0 z-0 h-44 sm:h-52 lg:h-56 overflow-hidden">
        <HeritagePavilionFooterArt />
        <p className="sr-only">
          Minh họa mái đình truyền thống và mây lành Di Sản Sống
        </p>
      </div>
    </div>
  );
}
