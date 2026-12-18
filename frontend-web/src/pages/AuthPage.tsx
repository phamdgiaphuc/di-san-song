import React, { useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Phone,
  QrCode,
  Stamp,
  Store,
  User as UserIcon,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  CRAFT_CATEGORIES,
  type CraftCategory,
  type UserRole,
} from '../types/domain';
import { BrandSealIcon } from '../components/HeritageVisuals';

export function AuthPage({
  initialTab = 'login',
  initialRole = 'customer',
  redirectTo,
  onNavigate,
}: {
  initialTab?: 'login' | 'signup';
  initialRole?: UserRole;
  redirectTo?: string;
  onNavigate: (to: string) => void;
}) {
  const { login, register } = useApp();
  const [tab, setTab] = useState<'login' | 'signup'>(initialTab);
  const [submitting, setSubmitting] = useState(false);

  // Login state
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Signup state
  const [signupRole, setSignupRole] = useState<UserRole>(initialRole);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [cccd, setCccd] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showSignupPw, setShowSignupPw] = useState(false);
  const [craft, setCraft] = useState<CraftCategory>('Gốm');
  const [artisanName, setArtisanName] = useState('');
  const [address, setAddress] = useState('');
  const [signupError, setSignupError] = useState<string | null>(null);

  const activeFocusRole: UserRole = tab === 'signup' ? signupRole : initialRole;

  const resolveRedirect = (role: UserRole, defaultTarget: string) => {
    if (
      role === 'customer' &&
      redirectTo &&
      redirectTo.startsWith('/') &&
      !redirectTo.startsWith('//') &&
      !redirectTo.includes('\\')
    ) {
      return redirectTo;
    }
    return defaultTarget;
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setSubmitting(true);
    const res = await login(loginPhone, loginPassword);
    setSubmitting(false);
    if ('error' in res) {
      setLoginError(res.error);
      return;
    }
    onNavigate(resolveRedirect(res.user.role, res.redirectTo));
  };

  const handleDemoLogin = async (demoPhone: string, demoPw: string) => {
    setLoginError(null);
    setLoginPhone(demoPhone);
    setLoginPassword(demoPw);
    setSubmitting(true);
    const res = await login(demoPhone, demoPw);
    setSubmitting(false);
    if ('error' in res) {
      setLoginError(res.error);
      return;
    }
    onNavigate(resolveRedirect(res.user.role, res.redirectTo));
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSignupError(null);
    setSubmitting(true);
    const res = await register({
      role: signupRole,
      name,
      phone,
      password,
      email,
      cccd: signupRole === 'customer' ? cccd : undefined,
      craft,
      artisanName,
      address,
    });
    setSubmitting(false);
    if ('error' in res) {
      setSignupError(res.error);
      return;
    }
    onNavigate(resolveRedirect(res.user.role, res.redirectTo));
  };

  const inputCls =
    'w-full h-11 px-3.5 rounded-xl bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:border-accent';

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12">
      <div className="rounded-3xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-lift)] grid grid-cols-1 lg:grid-cols-12">
        {/* Left Lacquer Heritage Story Panel */}
        <aside className="lg:col-span-5 relative overflow-hidden bg-night text-white p-7 sm:p-9 flex flex-col justify-between gap-8">
          <div className="absolute inset-0 lattice-light opacity-65 pointer-events-none" aria-hidden="true" />
          <div
            className="absolute -bottom-24 -left-24 w-64 h-64 rounded-full bg-accent/30 blur-3xl pointer-events-none"
            aria-hidden="true"
          />

          <div className="relative">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold tracking-[0.14em] text-night-accent uppercase">
              <BrandSealIcon className="w-3.5 h-3.5" />
              <span>
                {activeFocusRole === 'provider'
                  ? 'Cổng Nghệ nhân · Provider'
                  : 'Thành viên · Du khách'}
              </span>
            </div>

            <h1 className="mt-5 font-display font-bold text-2xl sm:text-3xl leading-snug text-white text-balance">
              {activeFocusRole === 'provider'
                ? 'Vận hành xưởng nghề truyền thống trên một nền tảng duy nhất.'
                : 'Mở sổ Hộ chiếu Di sản, lưu dấu từng làng nghề Việt.'}
            </h1>

            <p className="mt-3 text-xs sm:text-sm text-night-text leading-relaxed">
              {activeFocusRole === 'provider'
                ? 'Sau khi đăng nhập, giao diện tự động chuyển sang chế độ "Di Sản Sống · dành cho Provider" với đầy đủ công cụ quản lý suất học, điểm danh QR và đối soát.'
                : 'Đặt suất trải nghiệm trực tiếp cùng nghệ nhân, nhận vé QR ký số ES256 và mở khóa mã giảm giá tới 15%.'}
            </p>
          </div>

          <ul className="relative space-y-3.5 text-xs text-night-text">
            {(activeFocusRole === 'provider'
              ? [
                  [Store, 'Tạo trải nghiệm & mở lịch suất lặp định kỳ theo tuần'],
                  [QrCode, 'Quét camera QR ES256 điểm danh khách 1 chạm tại xưởng'],
                  [CheckCircle2, 'Theo dõi hàng đợi nung/giao thành phẩm & xuất sao kê CSV'],
                ]
              : [
                  [QrCode, 'Giữ chỗ nguyên tử 15 phút & vé điện tử ký số ES256'],
                  [Stamp, 'Đóng ấn triện định danh tự động khi hoàn thành buổi học'],
                  [CheckCircle2, 'Mở khóa ưu đãi DISAN10 (3 nghề) & DISAN15 (5 con dấu)'],
                ]
            ).map(([Icon, label], idx) => {
              const I = Icon as React.ComponentType<{ className?: string }>;
              return (
                <li key={idx} className="flex items-start gap-3">
                  <span className="w-8 h-8 rounded-xl bg-white/10 border border-white/10 flex items-center justify-center shrink-0">
                    <I className="w-4 h-4 text-night-accent" />
                  </span>
                  <span className="pt-1 leading-relaxed">{label as string}</span>
                </li>
              );
            })}
          </ul>
        </aside>

        {/* Right Form Panel */}
        <div className="lg:col-span-7 p-6 sm:p-9">
          {/* Segmented Mode Tabs */}
          <div
            role="tablist"
            aria-label="Chế độ tài khoản"
            className="grid grid-cols-2 p-1 rounded-2xl bg-surface-muted border border-border-warm mb-6"
          >
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'login'}
              onClick={() => {
                setTab('login');
                setLoginError(null);
              }}
              className={`h-10 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                tab === 'login'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Đăng nhập
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'signup'}
              onClick={() => {
                setTab('signup');
                setSignupError(null);
              }}
              className={`h-10 rounded-xl text-xs sm:text-sm font-semibold transition-all cursor-pointer ${
                tab === 'signup'
                  ? 'bg-surface text-ink shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              Tạo tài khoản mới
            </button>
          </div>

          {tab === 'login' ? (
            <div className="space-y-6">
              <form onSubmit={handleLoginSubmit} className="space-y-4">
                <div>
                  <label
                    htmlFor="login-phone"
                    className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-1.5"
                  >
                    Số điện thoại hoặc Email
                  </label>
                  <div className="relative">
                    <Phone
                      className="w-4 h-4 text-accent absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="login-phone"
                      type="text"
                      required
                      value={loginPhone}
                      onChange={(e) => setLoginPhone(e.target.value)}
                      placeholder="0901 234 567 hoặc email..."
                      className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:border-accent"
                    />
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-1.5"
                  >
                    Mật khẩu
                  </label>
                  <div className="relative">
                    <Lock
                      className="w-4 h-4 text-accent absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="login-password"
                      type={showLoginPw ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Nhập mật khẩu của bạn"
                      className="w-full h-11 pl-10 pr-11 rounded-xl bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:border-accent"
                    />
                    <button
                      type="button"
                      aria-label={showLoginPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      onClick={() => setShowLoginPw((v) => !v)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
                    >
                      {showLoginPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {loginError && (
                  <p
                    role="alert"
                    className="text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-2.5 rounded-xl"
                  >
                    {loginError}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full h-12 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-sm font-semibold shadow-xs transition-all duration-200 active:scale-[0.98] cursor-pointer"
                >
                  {submitting ? 'Đang xác thực...' : 'Đăng nhập vào Di Sản Sống'}
                </button>
              </form>

              {import.meta.env.DEV && (
                <div className="pt-5 border-t border-dashed border-border-warm">
                  <p className="text-xs font-bold uppercase tracking-wider text-ink-muted mb-3">
                    Đăng nhập nhanh tài khoản mẫu (Môi trường Dev)
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleDemoLogin('0901234567', 'password123')}
                      className="p-3.5 rounded-2xl border border-accent-border bg-accent-soft/75 hover:border-accent text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold text-accent">
                        <UserIcon className="w-3.5 h-3.5" />
                        <span>Du khách · Minh Anh</span>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-ink">
                        0901234567 · Có sẵn 3 dấu (DISAN10)
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleDemoLogin('0987654321', 'provider123')}
                      className="p-3.5 rounded-2xl border border-border bg-canvas hover:border-accent text-left transition-colors cursor-pointer"
                    >
                      <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                        <Store className="w-3.5 h-3.5 text-accent" />
                        <span>Provider · Xưởng gốm Hùng</span>
                      </div>
                      <p className="mt-1 font-mono text-[11px] text-ink-muted">
                        0987654321 · Làng gốm Bát Tràng
                      </p>
                    </button>
                  </div>
                  <p className="mt-3 text-[11px] text-ink-muted">
                    Cổng Quản trị Admin độc lập vận hành tại{' '}
                    <a
                      href="http://localhost:3001"
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-accent underline"
                    >
                      http://localhost:3001
                    </a>
                    .
                  </p>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleSignupSubmit} className="space-y-4">
              <div>
                <span className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-2">
                  Chọn loại tài khoản đăng ký
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setSignupRole('customer')}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      signupRole === 'customer'
                        ? 'border-accent bg-accent-soft'
                        : 'border-border-warm bg-canvas hover:border-border-strong'
                    }`}
                  >
                    <p className="text-sm font-bold text-ink flex items-center gap-1.5">
                      <UserIcon className="w-4 h-4 text-accent" />
                      Du khách (User)
                    </p>
                    <p className="mt-1 text-xs text-ink-muted leading-snug">
                      Đặt suất học nghề, nhận vé QR và sưu tầm Hộ chiếu Di sản.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSignupRole('provider')}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                      signupRole === 'provider'
                        ? 'border-accent bg-accent-soft'
                        : 'border-border-warm bg-canvas hover:border-border-strong'
                    }`}
                  >
                    <p className="text-sm font-bold text-ink flex items-center gap-1.5">
                      <Store className="w-4 h-4 text-accent" />
                      Làng nghề (Provider)
                    </p>
                    <p className="mt-1 text-xs text-ink-muted leading-snug">
                      Mở lịch xưởng, quét QR đón khách và đối soát doanh thu.
                    </p>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label htmlFor="signup-name" className="block text-xs font-semibold text-ink mb-1">
                    {signupRole === 'provider' ? 'Tên làng nghề / Xưởng thủ công *' : 'Họ và tên *'}
                  </label>
                  <input
                    id="signup-name"
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={signupRole === 'provider' ? 'VD: Lò gốm cổ Chu Đậu' : 'Nguyễn Văn A'}
                    className={inputCls}
                  />
                </div>

                {signupRole === 'provider' && (
                  <>
                    <div>
                      <label htmlFor="signup-craft" className="block text-xs font-semibold text-ink mb-1">
                        Nhóm nghề truyền thống *
                      </label>
                      <select
                        id="signup-craft"
                        value={craft}
                        onChange={(e) => setCraft(e.target.value as CraftCategory)}
                        className={inputCls}
                      >
                        {CRAFT_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="signup-artisan" className="block text-xs font-semibold text-ink mb-1">
                        Nghệ nhân đại diện *
                      </label>
                      <input
                        id="signup-artisan"
                        type="text"
                        required
                        value={artisanName}
                        onChange={(e) => setArtisanName(e.target.value)}
                        placeholder="Nghệ nhân Trần Văn B"
                        className={inputCls}
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="signup-address" className="block text-xs font-semibold text-ink mb-1">
                        Địa chỉ xưởng đón khách *
                      </label>
                      <input
                        id="signup-address"
                        type="text"
                        required
                        value={address}
                        onChange={(e) => setAddress(e.target.value)}
                        placeholder="Thôn Chu Đậu, Nam Sách, Hải Dương"
                        className={inputCls}
                      />
                    </div>
                  </>
                )}

                <div>
                  <label htmlFor="signup-phone" className="block text-xs font-semibold text-ink mb-1">
                    Số điện thoại đăng nhập *
                  </label>
                  <input
                    id="signup-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="0912 345 678"
                    className={inputCls}
                  />
                </div>

                <div>
                  <label htmlFor="signup-email" className="block text-xs font-semibold text-ink mb-1">
                    Email liên hệ (tùy chọn)
                  </label>
                  <input
                    id="signup-email"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="ten@example.vn"
                    className={inputCls}
                  />
                </div>

                {signupRole === 'customer' && (
                  <div className="sm:col-span-2">
                    <label htmlFor="signup-cccd" className="block text-xs font-semibold text-ink mb-1">
                      Số CCCD 12 số (tùy chọn, tự điền nhanh khi đặt vé)
                    </label>
                    <input
                      id="signup-cccd"
                      type="text"
                      inputMode="numeric"
                      value={cccd}
                      onChange={(e) => setCccd(e.target.value)}
                      placeholder="001201012345"
                      className={`${inputCls} font-mono`}
                    />
                  </div>
                )}

                <div className="sm:col-span-2">
                  <label htmlFor="signup-password" className="block text-xs font-semibold text-ink mb-1">
                    Mật khẩu (tối thiểu 8 ký tự) *
                  </label>
                  <div className="relative">
                    <input
                      id="signup-password"
                      type={showSignupPw ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Tạo mật khẩu bảo mật"
                      className="w-full h-11 pl-3.5 pr-11 rounded-xl bg-canvas border border-border text-sm text-ink focus:border-accent"
                    />
                    <button
                      type="button"
                      aria-label={showSignupPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                      onClick={() => setShowSignupPw((v) => !v)}
                      className="absolute right-1 top-1/2 -translate-y-1/2 w-10 h-10 inline-flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
                    >
                      {showSignupPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              {signupError && (
                <p
                  role="alert"
                  className="text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-2.5 rounded-xl"
                >
                  {signupError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-12 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-sm font-semibold shadow-xs transition-all duration-200 active:scale-[0.98] cursor-pointer"
              >
                {submitting
                  ? 'Đang khởi tạo tài khoản...'
                  : signupRole === 'provider'
                    ? 'Tạo hồ sơ Làng nghề & Vào Dashboard'
                    : 'Tạo tài khoản & Mở Hộ chiếu Di sản'}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
