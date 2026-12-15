import React, { useState } from 'react';
import { Eye, EyeOff, Phone, Store, User as UserIcon } from 'lucide-react';
import { useApp } from '../context/AppContext';
import {
  CRAFT_CATEGORIES,
  type CraftCategory,
  type UserRole,
} from '../types/domain';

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

  const resolveRedirect = (role: UserRole, defaultTarget: string) => {
    if (role === 'customer' && redirectTo && redirectTo.startsWith('/')) {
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

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-6 py-10 sm:py-14">
      <div className="text-center mb-6">
        <p className="text-xs font-semibold tracking-[0.14em] text-accent uppercase">
          {initialRole === 'provider'
            ? 'Di Sản Sống · Cổng Làng nghề (Provider)'
            : 'Di Sản Sống · Tài khoản thành viên'}
        </p>
        <h1 className="mt-2 font-display font-bold text-3xl text-ink">
          {initialRole === 'provider'
            ? 'Đăng nhập hoặc đăng ký Provider'
            : 'Đăng nhập bằng số điện thoại'}
        </h1>
        <p className="mt-2 text-sm text-ink-muted leading-relaxed">
          {initialRole === 'provider'
            ? 'Sau khi đăng nhập hoặc tạo tài khoản Provider, giao diện sẽ chuyển sang chế độ "Di Sản Sống · dành cho Provider" cùng bảng điều khiển riêng.'
            : 'Đăng nhập Khách (User) để đặt tour, theo dõi Hành trình và nhận Hộ chiếu Di sản; hoặc đăng nhập Provider để quản lý Làng nghề.'}
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Chế độ tài khoản"
        className="grid grid-cols-2 p-1 rounded-xl bg-parchment mb-4"
      >
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'login'}
          onClick={() => {
            setTab('login');
            setLoginError(null);
          }}
          className={`h-10 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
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
          className={`h-10 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
            tab === 'signup'
              ? 'bg-surface text-ink shadow-xs'
              : 'text-ink-muted hover:text-ink'
          }`}
        >
          Tạo tài khoản
        </button>
      </div>

      <div className="rounded-2xl border border-border-warm bg-surface p-6 sm:p-7">
        {tab === 'login' ? (
          <div className="space-y-5">
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-phone"
                  className="block text-sm font-medium text-ink mb-1.5"
                >
                  Số điện thoại hoặc Email
                </label>
                <div className="relative">
                  <Phone
                    className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="login-phone"
                    type="text"
                    value={loginPhone}
                    onChange={(e) => setLoginPhone(e.target.value)}
                    placeholder="0901 234 567"
                    className="w-full h-11 pl-10 pr-3.5 rounded-lg bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-medium text-ink mb-1.5"
                >
                  Mật khẩu
                </label>
                <div className="relative">
                  <input
                    id="login-password"
                    type={showLoginPw ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Nhập mật khẩu"
                    className="w-full h-11 pl-3.5 pr-10 rounded-lg bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:outline-none focus:border-accent"
                  />
                  <button
                    type="button"
                    aria-label={showLoginPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    onClick={() => setShowLoginPw((v) => !v)}
                    className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 inline-flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
                  >
                    {showLoginPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {loginError && (
                <p
                  role="alert"
                  className="text-xs font-medium text-danger-strong bg-danger-soft px-3 py-2 rounded-lg"
                >
                  {loginError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-60 text-surface text-sm font-medium transition-[background-color,transform] duration-200 ease-out active:scale-[0.97] cursor-pointer"
              >
                {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </button>
            </form>

            {import.meta.env.DEV && (
            <div className="pt-4 border-t border-parchment">
              <p className="text-xs font-medium text-ink-muted mb-2.5">
                Dùng thử nhanh với tài khoản mẫu (môi trường Dev):
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoLogin('0901234567', 'password123')}
                  className="px-3 py-2.5 rounded-lg border border-accent/40 bg-accent-soft hover:bg-accent/20 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-accent">
                    <UserIcon className="w-3.5 h-3.5" />
                    <span>Khách trải nghiệm (User)</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-ink">
                    0901234567 · password123
                  </p>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoLogin('0987654321', 'provider123')}
                  className="px-3 py-2.5 rounded-lg border border-border bg-canvas hover:bg-surface-muted text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
                    <Store className="w-3.5 h-3.5 text-accent" />
                    <span>Provider · Làng nghề</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-ink-muted">
                    0987654321 · provider123
                  </p>
                </button>
              </div>
              <p className="mt-3 text-[11px] text-ink-muted">
                Cổng Admin tách riêng tại{' '}
                <a
                  href="http://localhost:3001"
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-accent underline"
                >
                  http://localhost:3001
                </a>.
              </p>
            </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSignupSubmit} className="space-y-4">
            <div>
              <span className="block text-sm font-medium text-ink mb-2">
                Bạn đăng ký với tư cách
              </span>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setSignupRole('customer')}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    signupRole === 'customer'
                      ? 'border-accent bg-accent-soft'
                      : 'border-border-warm bg-canvas hover:border-[#CBBBA3]'
                  }`}
                >
                  <p className="text-sm font-semibold text-ink">Khách (User)</p>
                  <p className="mt-1 text-xs text-ink-muted leading-snug">
                    Đặt tour, theo dõi Hành trình và viết đánh giá.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setSignupRole('provider')}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    signupRole === 'provider'
                      ? 'border-accent bg-accent-soft'
                      : 'border-border-warm bg-canvas hover:border-[#CBBBA3]'
                  }`}
                >
                  <p className="text-sm font-semibold text-ink">Provider (Làng nghề)</p>
                  <p className="mt-1 text-xs text-ink-muted leading-snug">
                    Đăng tour, check-in QR, phản hồi khách và sao kê.
                  </p>
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="signup-name" className="block text-sm font-medium text-ink mb-1.5">
                {signupRole === 'provider' ? 'Tên làng nghề / Xưởng thủ công' : 'Họ và tên'}
              </label>
              <input
                id="signup-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={signupRole === 'provider' ? 'Ví dụ: Lò gốm Chu Đậu' : 'Nguyễn Văn A'}
                className="w-full h-11 px-3.5 rounded-lg bg-canvas border border-border text-sm text-ink focus:outline-none focus:border-accent"
              />
            </div>

            {signupRole === 'customer' && (
              <div>
                <label htmlFor="signup-cccd" className="block text-sm font-medium text-ink mb-1.5">
                  Số Căn cước công dân (12 số, không bắt buộc)
                </label>
                <input
                  id="signup-cccd"
                  type="text"
                  inputMode="numeric"
                  value={cccd}
                  onChange={(e) => setCccd(e.target.value)}
                  placeholder="001201012345"
                  className="w-full h-11 px-3.5 rounded-lg bg-canvas border border-border font-mono text-sm text-ink focus:outline-none focus:border-accent"
                />
              </div>
            )}

            {signupRole === 'provider' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="signup-craft" className="block text-sm font-medium text-ink mb-1.5">
                    Loại hình làng nghề
                  </label>
                  <select
                    id="signup-craft"
                    value={craft}
                    onChange={(e) => setCraft(e.target.value as CraftCategory)}
                    className="w-full h-11 px-3 rounded-lg bg-canvas border border-border text-sm text-ink focus:outline-none focus:border-accent"
                  >
                    {CRAFT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="signup-artisan" className="block text-sm font-medium text-ink mb-1.5">
                    Nghệ nhân đại diện
                  </label>
                  <input
                    id="signup-artisan"
                    type="text"
                    value={artisanName}
                    onChange={(e) => setArtisanName(e.target.value)}
                    placeholder="Nghệ nhân Trần Văn B"
                    className="w-full h-11 px-3.5 rounded-lg bg-canvas border border-border text-sm text-ink focus:outline-none focus:border-accent"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="signup-address" className="block text-sm font-medium text-ink mb-1.5">
                    Địa chỉ làng nghề
                  </label>
                  <input
                    id="signup-address"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Thôn Chu Đậu, Nam Sách, Hải Dương"
                    className="w-full h-11 px-3.5 rounded-lg bg-canvas border border-border text-sm text-ink focus:outline-none focus:border-accent"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="signup-phone" className="block text-sm font-medium text-ink mb-1.5">
                Số điện thoại (dùng để đăng nhập)
              </label>
              <input
                id="signup-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0912 345 678"
                className="w-full h-11 px-3.5 rounded-lg bg-canvas border border-border text-sm text-ink focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="signup-email" className="block text-sm font-medium text-ink mb-1.5">
                Email (không bắt buộc)
              </label>
              <input
                id="signup-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ten@example.com"
                className="w-full h-11 px-3.5 rounded-lg bg-canvas border border-border text-sm text-ink focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="signup-password" className="block text-sm font-medium text-ink mb-1.5">
                Mật khẩu (ít nhất 8 ký tự)
              </label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showSignupPw ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Tạo mật khẩu"
                  className="w-full h-11 pl-3.5 pr-10 rounded-lg bg-canvas border border-border text-sm text-ink focus:outline-none focus:border-accent"
                />
                <button
                  type="button"
                  aria-label={showSignupPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  onClick={() => setShowSignupPw((v) => !v)}
                  className="absolute right-1 top-1/2 -translate-y-1/2 w-11 h-11 inline-flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
                >
                  {showSignupPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {signupError && (
              <p
                role="alert"
                className="text-xs font-medium text-danger-strong bg-danger-soft px-3 py-2 rounded-lg"
              >
                {signupError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-60 text-surface text-sm font-medium transition-[background-color,transform] duration-200 ease-out active:scale-[0.97] cursor-pointer"
            >
              {submitting
                ? 'Đang tạo tài khoản...'
                : signupRole === 'provider'
                  ? 'Tạo tài khoản Provider & Vào Dashboard'
                  : 'Tạo tài khoản User & Xem Hành trình'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
