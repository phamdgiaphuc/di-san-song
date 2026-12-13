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
        <p className="text-xs font-semibold tracking-[0.14em] text-[#AD421E] uppercase">
          {initialRole === 'provider'
            ? 'Di Sản Sống · Cổng Làng nghề (Provider)'
            : 'Di Sản Sống · Tài khoản thành viên'}
        </p>
        <h1 className="mt-2 font-display font-bold text-3xl text-[#2C221A]">
          {initialRole === 'provider'
            ? 'Đăng nhập hoặc đăng ký Provider'
            : 'Đăng nhập bằng số điện thoại'}
        </h1>
        <p className="mt-2 text-sm text-[#6C5E52] leading-relaxed">
          {initialRole === 'provider'
            ? 'Sau khi đăng nhập hoặc tạo tài khoản Provider, giao diện sẽ chuyển sang chế độ "Di Sản Sống · dành cho Provider" cùng bảng điều khiển riêng.'
            : 'Đăng nhập Khách (User) để đặt tour, theo dõi Hành trình và nhận Hộ chiếu Di sản; hoặc đăng nhập Provider để quản lý Làng nghề.'}
        </p>
      </div>

      <div
        role="tablist"
        aria-label="Chế độ tài khoản"
        className="grid grid-cols-2 p-1 rounded-xl bg-[#EFE6D6] mb-4"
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
              ? 'bg-[#FFFDF8] text-[#2C221A] shadow-xs'
              : 'text-[#6C5E52] hover:text-[#2C221A]'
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
              ? 'bg-[#FFFDF8] text-[#2C221A] shadow-xs'
              : 'text-[#6C5E52] hover:text-[#2C221A]'
          }`}
        >
          Tạo tài khoản
        </button>
      </div>

      <div className="rounded-2xl border border-[#E4DAC9] bg-[#FFFDF8] p-6 sm:p-7">
        {tab === 'login' ? (
          <div className="space-y-5">
            <form onSubmit={handleLoginSubmit} className="space-y-4">
              <div>
                <label
                  htmlFor="login-phone"
                  className="block text-sm font-medium text-[#2C221A] mb-1.5"
                >
                  Số điện thoại hoặc Email
                </label>
                <div className="relative">
                  <Phone
                    className="w-4 h-4 text-[#6C5E52] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="login-phone"
                    type="text"
                    value={loginPhone}
                    onChange={(e) => setLoginPhone(e.target.value)}
                    placeholder="0901 234 567"
                    className="w-full h-11 pl-10 pr-3.5 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-sm text-[#2C221A] placeholder:text-[#8E7F71] focus:outline-none focus:border-[#AD421E]"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="login-password"
                  className="block text-sm font-medium text-[#2C221A] mb-1.5"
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
                    className="w-full h-11 pl-3.5 pr-10 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-sm text-[#2C221A] placeholder:text-[#8E7F71] focus:outline-none focus:border-[#AD421E]"
                  />
                  <button
                    type="button"
                    aria-label={showLoginPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    onClick={() => setShowLoginPw((v) => !v)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#6C5E52] hover:text-[#2C221A] cursor-pointer"
                  >
                    {showLoginPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {loginError && (
                <p
                  role="alert"
                  className="text-xs font-medium text-[#B91C1C] bg-[#FEE2E2] px-3 py-2 rounded-lg"
                >
                  {loginError}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full h-11 rounded-lg bg-[#AD421E] hover:bg-[#913415] disabled:opacity-60 text-[#FFFDF8] text-sm font-medium transition-colors cursor-pointer"
              >
                {submitting ? 'Đang đăng nhập...' : 'Đăng nhập'}
              </button>
            </form>

            <div className="pt-4 border-t border-[#EFE6D6]">
              <p className="text-xs font-medium text-[#6C5E52] mb-2.5">
                Dùng thử nhanh với tài khoản mẫu:
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoLogin('0901234567', 'password123')}
                  className="px-3 py-2.5 rounded-lg border border-[#AD421E]/40 bg-[#F9EBE4] hover:bg-[#F3DCD0] text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#AD421E]">
                    <UserIcon className="w-3.5 h-3.5" />
                    <span>Khách trải nghiệm (User)</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-[#2C221A]">
                    0901234567 · password123
                  </p>
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => handleDemoLogin('0987654321', 'provider123')}
                  className="px-3 py-2.5 rounded-lg border border-[#DDD1BE] bg-[#FBF7EE] hover:bg-[#F2EADC] text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#2C221A]">
                    <Store className="w-3.5 h-3.5 text-[#AD421E]" />
                    <span>Provider · Làng nghề</span>
                  </div>
                  <p className="mt-0.5 font-mono text-[11px] text-[#6C5E52]">
                    0987654321 · provider123
                  </p>
                </button>
              </div>
              <p className="mt-3 text-[11px] text-[#6C5E52]">
                Cổng Admin tách riêng tại{' '}
                <a
                  href="http://localhost:3001"
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-[#AD421E] underline"
                >
                  http://localhost:3001
                </a>{' '}
                (yêu cầu TOTP MFA).
              </p>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSignupSubmit} className="space-y-4">
            <div>
              <span className="block text-sm font-medium text-[#2C221A] mb-2">
                Bạn đăng ký với tư cách
              </span>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setSignupRole('customer')}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    signupRole === 'customer'
                      ? 'border-[#AD421E] bg-[#F9EBE4]'
                      : 'border-[#E4DAC9] bg-[#FBF7EE] hover:border-[#CBBBA3]'
                  }`}
                >
                  <p className="text-sm font-semibold text-[#2C221A]">Khách (User)</p>
                  <p className="mt-1 text-xs text-[#6C5E52] leading-snug">
                    Đặt tour, theo dõi Hành trình và viết đánh giá.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setSignupRole('provider')}
                  className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                    signupRole === 'provider'
                      ? 'border-[#AD421E] bg-[#F9EBE4]'
                      : 'border-[#E4DAC9] bg-[#FBF7EE] hover:border-[#CBBBA3]'
                  }`}
                >
                  <p className="text-sm font-semibold text-[#2C221A]">Provider (Làng nghề)</p>
                  <p className="mt-1 text-xs text-[#6C5E52] leading-snug">
                    Đăng tour, check-in QR, phản hồi khách và sao kê.
                  </p>
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="signup-name" className="block text-sm font-medium text-[#2C221A] mb-1.5">
                {signupRole === 'provider' ? 'Tên làng nghề / Xưởng thủ công' : 'Họ và tên'}
              </label>
              <input
                id="signup-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={signupRole === 'provider' ? 'Ví dụ: Lò gốm Chu Đậu' : 'Nguyễn Văn A'}
                className="w-full h-11 px-3.5 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-sm text-[#2C221A] focus:outline-none focus:border-[#AD421E]"
              />
            </div>

            {signupRole === 'customer' && (
              <div>
                <label htmlFor="signup-cccd" className="block text-sm font-medium text-[#2C221A] mb-1.5">
                  Số Căn cước công dân (12 số, không bắt buộc)
                </label>
                <input
                  id="signup-cccd"
                  type="text"
                  inputMode="numeric"
                  value={cccd}
                  onChange={(e) => setCccd(e.target.value)}
                  placeholder="001201012345"
                  className="w-full h-11 px-3.5 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] font-mono text-sm text-[#2C221A] focus:outline-none focus:border-[#AD421E]"
                />
              </div>
            )}

            {signupRole === 'provider' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="signup-craft" className="block text-sm font-medium text-[#2C221A] mb-1.5">
                    Loại hình làng nghề
                  </label>
                  <select
                    id="signup-craft"
                    value={craft}
                    onChange={(e) => setCraft(e.target.value as CraftCategory)}
                    className="w-full h-11 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-sm text-[#2C221A] focus:outline-none focus:border-[#AD421E]"
                  >
                    {CRAFT_CATEGORIES.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="signup-artisan" className="block text-sm font-medium text-[#2C221A] mb-1.5">
                    Nghệ nhân đại diện
                  </label>
                  <input
                    id="signup-artisan"
                    type="text"
                    value={artisanName}
                    onChange={(e) => setArtisanName(e.target.value)}
                    placeholder="Nghệ nhân Trần Văn B"
                    className="w-full h-11 px-3.5 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-sm text-[#2C221A] focus:outline-none focus:border-[#AD421E]"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="signup-address" className="block text-sm font-medium text-[#2C221A] mb-1.5">
                    Địa chỉ làng nghề
                  </label>
                  <input
                    id="signup-address"
                    type="text"
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Thôn Chu Đậu, Nam Sách, Hải Dương"
                    className="w-full h-11 px-3.5 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-sm text-[#2C221A] focus:outline-none focus:border-[#AD421E]"
                  />
                </div>
              </div>
            )}

            <div>
              <label htmlFor="signup-phone" className="block text-sm font-medium text-[#2C221A] mb-1.5">
                Số điện thoại (dùng để đăng nhập)
              </label>
              <input
                id="signup-phone"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="0912 345 678"
                className="w-full h-11 px-3.5 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-sm text-[#2C221A] focus:outline-none focus:border-[#AD421E]"
              />
            </div>

            <div>
              <label htmlFor="signup-email" className="block text-sm font-medium text-[#2C221A] mb-1.5">
                Email (không bắt buộc)
              </label>
              <input
                id="signup-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="ten@example.com"
                className="w-full h-11 px-3.5 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-sm text-[#2C221A] focus:outline-none focus:border-[#AD421E]"
              />
            </div>

            <div>
              <label htmlFor="signup-password" className="block text-sm font-medium text-[#2C221A] mb-1.5">
                Mật khẩu (ít nhất 8 ký tự)
              </label>
              <div className="relative">
                <input
                  id="signup-password"
                  type={showSignupPw ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Tạo mật khẩu"
                  className="w-full h-11 pl-3.5 pr-10 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-sm text-[#2C221A] focus:outline-none focus:border-[#AD421E]"
                />
                <button
                  type="button"
                  aria-label={showSignupPw ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                  onClick={() => setShowSignupPw((v) => !v)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 text-[#6C5E52] hover:text-[#2C221A] cursor-pointer"
                >
                  {showSignupPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            {signupError && (
              <p
                role="alert"
                className="text-xs font-medium text-[#B91C1C] bg-[#FEE2E2] px-3 py-2 rounded-lg"
              >
                {signupError}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full h-11 rounded-lg bg-[#AD421E] hover:bg-[#913415] disabled:opacity-60 text-[#FFFDF8] text-sm font-medium transition-colors cursor-pointer"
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
