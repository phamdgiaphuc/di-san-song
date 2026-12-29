import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  Mail,
  Phone,
  QrCode,
  ShieldCheck,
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
import { validateCccd, validatePhoneInput } from '../utils/auth';
import {
  ConicalHatLotusArtwork,
  LotusLogoIcon,
  RiverBoatMotif,
} from '../components/HeritageVisuals';
import {
  Button,
  FormField,
  Modal,
  StatusBadge,
} from '../components/ui/DesignSystem';

function GoogleMark() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path
        fill="#EA4335"
        d="M12 10.2v3.9h5.5c-.24 1.25-.96 2.3-2.04 3.01l3.3 2.56c1.92-1.77 3.04-4.38 3.04-7.47 0-.72-.06-1.41-.19-2.08H12Z"
      />
      <path
        fill="#34A853"
        d="M12 22c2.76 0 5.07-.91 6.76-2.47l-3.3-2.56c-.91.61-2.08.98-3.46.98-2.66 0-4.91-1.8-5.72-4.21H2.87v2.64A10 10 0 0 0 12 22Z"
      />
      <path
        fill="#4A90E2"
        d="M6.28 13.74A6 6 0 0 1 5.97 12c0-.6.11-1.19.31-1.74V7.62H2.87A10 10 0 0 0 2 12c0 1.61.39 3.14 1.07 4.38l3.21-2.64Z"
      />
      <path
        fill="#FBBC05"
        d="M12 6.05c1.5 0 2.85.52 3.91 1.53l2.93-2.93C17.06 2.99 14.76 2 12 2a10 10 0 0 0-9.13 5.62l3.41 2.64C7.09 7.85 9.34 6.05 12 6.05Z"
      />
    </svg>
  );
}

function FacebookMark() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
      <circle cx="12" cy="12" r="10" fill="#1877F2" />
      <path
        fill="#FFFFFF"
        d="M13.4 18.5v-5.7h1.9l.3-2.2h-2.2V9.2c0-.64.18-1.08 1.1-1.08h1.18V6.14c-.2-.03-.9-.09-1.71-.09-1.7 0-2.86 1.04-2.86 2.94v1.61H9.2v2.2h1.91v5.7h2.29Z"
      />
    </svg>
  );
}

function getPasswordStrength(pw: string): {
  score: number;
  label: string;
  barClass: string;
  textClass: string;
} {
  if (!pw) {
    return {
      score: 0,
      label: 'Yếu',
      barClass: 'bg-danger-strong',
      textClass: 'text-danger',
    };
  }
  const checks = [
    pw.length >= 8,
    /[a-z]/.test(pw) && /[A-Z]/.test(pw),
    /\d/.test(pw),
    /[^A-Za-z0-9]/.test(pw),
  ];
  const score = checks.filter(Boolean).length;
  if (score <= 1) {
    return {
      score,
      label: 'Yếu',
      barClass: 'bg-danger-strong',
      textClass: 'text-danger',
    };
  }
  if (score === 2) {
    return {
      score,
      label: 'Trung bình',
      barClass: 'bg-warning-strong',
      textClass: 'text-warning-strong',
    };
  }
  if (score === 3) {
    return {
      score,
      label: 'Khá',
      barClass: 'bg-gold-bright',
      textClass: 'text-gold',
    };
  }
  return {
    score: 4,
    label: 'Mạnh',
    barClass: 'bg-moss',
    textClass: 'text-moss',
  };
}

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
  const submittingRef = useRef(false);
  const [forgotOpen, setForgotOpen] = useState(false);

  // Role focus for storytelling panel & signup role
  const [loginRoleFocus, setLoginRoleFocus] = useState<UserRole>(initialRole);
  const [signupRole, setSignupRole] = useState<UserRole>(initialRole);

  // Login state
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPw, setShowLoginPw] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);

  // Signup state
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

  const activeFocusRole: UserRole = tab === 'signup' ? signupRole : loginRoleFocus;
  const pwStrength = getPasswordStrength(password);
  const pwStrengthFilled =
    password.length > 0 ? Math.max(1, pwStrength.score) : 0;

  const resolveRedirect = (role: UserRole, defaultTarget: string) => {
    if (
      redirectTo &&
      redirectTo.startsWith('/') &&
      !redirectTo.startsWith('//') &&
      !redirectTo.includes('\\')
    ) {
      const cleanPath = redirectTo.split('?')[0];
      if (cleanPath === '/auth') return defaultTarget;
      if (role === 'customer' && cleanPath.startsWith('/provider')) {
        return defaultTarget;
      }
      if (role === 'customer') {
        return redirectTo;
      }
    }
    return defaultTarget;
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setLoginError(null);
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await login(loginPhone, loginPassword);
      if ('error' in res) {
        setLoginError(res.error);
        return;
      }
      onNavigate(resolveRedirect(res.user.role, res.redirectTo));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSignupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    setSignupError(null);

    const cleanName = name.trim();
    if (cleanName.length < 2) {
      setSignupError(
        signupRole === 'provider'
          ? 'Tên làng nghề / xưởng cần có ít nhất 2 ký tự.'
          : 'Họ và tên cần có ít nhất 2 ký tự.'
      );
      return;
    }

    const cleanArtisan = artisanName.trim();
    const cleanAddress = address.trim();
    if (signupRole === 'provider') {
      if (cleanArtisan.length < 2) {
        setSignupError('Tên nghệ nhân đại diện cần có ít nhất 2 ký tự.');
        return;
      }
      if (cleanAddress.length < 4) {
        setSignupError('Vui lòng nhập địa chỉ làng nghề hoặc xưởng (tối thiểu 4 ký tự).');
        return;
      }
    }

    const phoneCheck = validatePhoneInput(phone, { allowEmail: false });
    if (!phoneCheck.valid) {
      setSignupError(phoneCheck.error || 'Số điện thoại không hợp lệ.');
      return;
    }

    const cleanEmail = email.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setSignupError('Email không hợp lệ.');
      return;
    }

    const cccdCheck = validateCccd(cccd, { required: false });
    if (!cccdCheck.valid) {
      setSignupError(cccdCheck.error || 'Số CCCD không hợp lệ.');
      return;
    }

    if (password.length < 8) {
      setSignupError('Mật khẩu cần có ít nhất 8 ký tự.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await register({
        role: signupRole,
        name: cleanName,
        phone: phoneCheck.normalized,
        password,
        email: cleanEmail || undefined,
        cccd: cccdCheck.normalized || undefined,
        craft: signupRole === 'provider' ? craft : undefined,
        artisanName: signupRole === 'provider' ? cleanArtisan : undefined,
        address: signupRole === 'provider' ? cleanAddress : undefined,
      });
      if ('error' in res) {
        setSignupError(res.error);
        return;
      }
      onNavigate(resolveRedirect(res.user.role, res.redirectTo));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const inputCls =
    'w-full h-11 px-3.5 rounded-xl bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:border-accent transition-colors';

  const highlights =
    activeFocusRole === 'provider'
      ? [
          {
            icon: Store,
            text: 'Quản lý trải nghiệm & mở lịch suất lặp định kỳ theo tuần',
          },
          {
            icon: QrCode,
            text: 'Quét mã QR điểm danh khách 1 chạm tại xưởng',
          },
          {
            icon: CheckCircle2,
            text: 'Theo dõi giao thành phẩm & đối soát doanh thu minh bạch',
          },
        ]
      : [
          {
            icon: QrCode,
            text: 'Giữ chỗ trong 15 phút & vé QR điện tử bảo mật',
          },
          {
            icon: Stamp,
            text: 'Đóng ấn triện định danh tự động sau mỗi buổi trải nghiệm',
          },
          {
            icon: CheckCircle2,
            text: 'Mở khóa ưu đãi DISAN10 (3 nghề) & DISAN15 (5 con dấu)',
          },
        ];

  return (
    <div className="relative overflow-hidden py-8 sm:py-12 px-4 sm:px-6 page-enter">
      {/* Scenic warm heritage backdrop */}
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-cream via-canvas to-cream/70"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 w-[56rem] h-[22rem] rounded-full bg-gold-bright/10 blur-3xl"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute bottom-0 inset-x-0 flex justify-center text-moss/40 opacity-50 overflow-hidden"
        aria-hidden="true"
      >
        <RiverBoatMotif className="w-full max-w-4xl h-28 sm:h-36" />
      </div>

      <div className="relative max-w-5xl mx-auto">
        <div className="rounded-3xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-lift)] grid grid-cols-1 lg:grid-cols-12">
          {/* Left Scenic Heritage Artwork Panel */}
          <aside className="lg:col-span-5 relative overflow-hidden bg-gradient-to-b from-[#3A281E] via-[#2B1F19] to-[#211712] text-white p-6 sm:p-8 lg:p-9 flex flex-col justify-between gap-6">
            <div className="absolute inset-0 lattice-light opacity-50 pointer-events-none" aria-hidden="true" />
            <div
              className="absolute -top-20 -right-20 w-56 h-56 rounded-full bg-gold-bright/20 blur-3xl pointer-events-none"
              aria-hidden="true"
            />
            <div
              className="absolute -bottom-24 -left-24 w-64 h-64 rounded-full bg-accent/30 blur-3xl pointer-events-none"
              aria-hidden="true"
            />

            <div className="relative space-y-3">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 border border-white/15 text-[11px] font-bold tracking-[0.14em] text-night-accent uppercase">
                <LotusLogoIcon className="w-4 h-3.5 text-night-accent" />
                <span>
                  {activeFocusRole === 'provider'
                    ? 'Cổng Nghệ nhân · Làng nghề'
                    : 'Thành viên · Du khách'}
                </span>
              </div>

              <h1 className="font-display font-bold text-2xl sm:text-3xl leading-snug text-white text-balance">
                {activeFocusRole === 'provider'
                  ? 'Gìn giữ & lan tỏa tinh hoa xưởng nghề Việt.'
                  : 'Mở sổ Hộ chiếu Di sản, lưu dấu từng làng nghề.'}
              </h1>

              <p className="text-xs sm:text-sm text-night-text leading-relaxed">
                {activeFocusRole === 'provider'
                  ? 'Vận hành lịch trải nghiệm, đón khách bằng vé QR điện tử và đối soát doanh thu trên một nền tảng duy nhất.'
                  : 'Đặt suất trải nghiệm trực tiếp cùng nghệ nhân, nhận vé QR bảo mật và tích lũy ấn triện độc bản.'}
              </p>
            </div>

            {/* Conical Hat & Lotus Illustration */}
            <div className="relative mx-auto w-full max-w-[260px] lg:max-w-[280px] rounded-2xl bg-[#FFFDF9]/10 border border-white/15  p-3 shadow-inner">
              <div className="rounded-xl bg-[#F7F1E5] p-2 overflow-hidden">
                <ConicalHatLotusArtwork className="w-full h-auto max-h-[190px]" />
              </div>
              <p className="mt-2 text-center font-display italic text-xs text-night-accent tracking-wide">
                &ldquo;Di sản Việt — Sống mãi cùng thời gian&rdquo;
              </p>
            </div>

            <ul className="relative hidden sm:block space-y-2.5 text-xs text-night-text">
              {highlights.map(({ icon: Icon, text }, idx) => (
                <li key={idx} className="flex items-start gap-2.5">
                  <span className="w-7 h-7 rounded-lg bg-white/10 border border-white/10 flex items-center justify-center shrink-0">
                    <Icon className="w-3.5 h-3.5 text-night-accent" aria-hidden="true" />
                  </span>
                  <span className="pt-1 leading-relaxed">{text}</span>
                </li>
              ))}
            </ul>
          </aside>

          {/* Right Ivory Form Card */}
          <div className="lg:col-span-7 p-6 sm:p-8 lg:p-10 flex flex-col justify-center bg-surface">
            {/* Brand Lotus Header */}
            <div className="text-center mb-5">
              <div className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-accent-soft border border-accent-border/80 text-accent mb-3">
                <LotusLogoIcon className="w-7 h-6" />
              </div>
              <h2 className="font-display font-bold text-2xl sm:text-3xl text-ink leading-tight">
                {tab === 'login' ? 'Chào mừng trở lại' : 'Đăng ký tài khoản'}
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-ink-muted">
                {tab === 'login'
                  ? 'Đăng nhập để tiếp tục hành trình khám phá làng nghề truyền thống.'
                  : 'Chọn vai trò phù hợp để bắt đầu cùng Di Sản Sống.'}
              </p>
            </div>

            {/* Segmented Mode Tabs */}
            <div
              role="tablist"
              aria-label="Chế độ tài khoản"
              className="grid grid-cols-2 p-1 rounded-2xl bg-surface-muted border border-border-warm mb-5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'login'}
                onClick={() => {
                  setTab('login');
                  setLoginError(null);
                }}
                className={`h-10 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  tab === 'login'
                    ? 'bg-surface text-accent shadow-xs border border-border-warm/80'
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
                className={`h-10 rounded-xl text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  tab === 'signup'
                    ? 'bg-surface text-accent shadow-xs border border-border-warm/80'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                Đăng ký
              </button>
            </div>

            {tab === 'login' ? (
              <div className="space-y-5">
                {/* Role Context Toggle */}
                <div
                  role="group"
                  aria-label="Vai trò truy cập"
                  className="grid grid-cols-2 gap-2.5"
                >
                  <button
                    type="button"
                    aria-pressed={loginRoleFocus === 'customer'}
                    onClick={() => setLoginRoleFocus('customer')}
                    className={`h-10 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      loginRoleFocus === 'customer'
                        ? 'border-moss bg-moss-soft text-moss'
                        : 'border-border-warm bg-canvas text-ink-muted hover:text-ink hover:border-border-strong'
                    }`}
                  >
                    <UserIcon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Du khách</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={loginRoleFocus === 'provider'}
                    onClick={() => setLoginRoleFocus('provider')}
                    className={`h-10 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                      loginRoleFocus === 'provider'
                        ? 'border-moss bg-moss-soft text-moss'
                        : 'border-border-warm bg-canvas text-ink-muted hover:text-ink hover:border-border-strong'
                    }`}
                  >
                    <Store className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>Làng nghề</span>
                  </button>
                </div>

                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <FormField label="Số điện thoại hoặc Email" htmlFor="login-phone" required>
                    <div className="relative">
                      <Phone
                        className="w-4 h-4 text-accent absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="login-phone"
                        type="text"
                        required
                        autoComplete="username"
                        aria-invalid={Boolean(loginError)}
                        aria-describedby={loginError ? 'login-error' : undefined}
                        value={loginPhone}
                        onChange={(e) => setLoginPhone(e.target.value)}
                        placeholder="0901 234 567 hoặc email..."
                        className="w-full h-11 pl-10 pr-3.5 rounded-xl bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:border-accent"
                      />
                    </div>
                  </FormField>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="login-password" className="text-xs font-semibold text-ink-body">
                        Mật khẩu<span className="ml-1 text-accent">*</span>
                      </label>
                      <button
                        type="button"
                        onClick={() => setForgotOpen(true)}
                        className="text-xs font-medium text-accent hover:text-accent-hover hover:underline cursor-pointer"
                      >
                        Quên mật khẩu?
                      </button>
                    </div>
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
                        aria-invalid={Boolean(loginError)}
                        aria-describedby={loginError ? 'login-error' : undefined}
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
                      id="login-error"
                      role="alert"
                      className="text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-2.5 rounded-xl"
                    >
                      {loginError}
                    </p>
                  )}

                  <Button
                    type="submit"
                    variant="primary"
                    size="lg"
                    loading={submitting}
                    className="w-full"
                  >
                    {submitting ? 'Đang xác thực...' : 'Đăng nhập'}
                  </Button>
                </form>

                {/* Social OAuth Placeholder (UI Gap G-01) */}
                <div className="pt-1 space-y-3">
                  <div className="relative flex items-center justify-center">
                    <div className="border-t border-border-warm w-full" aria-hidden="true" />
                    <span className="absolute px-3 bg-surface text-[11px] font-medium text-ink-muted whitespace-nowrap">
                      Hoặc đăng nhập với
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-3 pt-1">
                    <button
                      type="button"
                      disabled
                      title="Chưa hỗ trợ (sắp ra mắt)"
                      aria-disabled="true"
                      className="h-11 rounded-xl border border-border-warm bg-surface-muted/55 text-ink-muted text-xs font-semibold inline-flex items-center justify-center gap-2 opacity-75 cursor-not-allowed"
                    >
                      <GoogleMark />
                      <span>Google</span>
                    </button>
                    <button
                      type="button"
                      disabled
                      title="Chưa hỗ trợ (sắp ra mắt)"
                      aria-disabled="true"
                      className="h-11 rounded-xl border border-border-warm bg-surface-muted/55 text-ink-muted text-xs font-semibold inline-flex items-center justify-center gap-2 opacity-75 cursor-not-allowed"
                    >
                      <FacebookMark />
                      <span>Facebook</span>
                    </button>
                  </div>
                  <p className="text-center text-[11px] text-ink-muted">
                    Đăng nhập mạng xã hội: <span className="font-medium">Chưa hỗ trợ (sắp ra mắt)</span>
                  </p>
                </div>

                <p className="text-center text-xs sm:text-sm text-ink-muted pt-1">
                  Chưa có tài khoản?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setSignupRole(loginRoleFocus);
                      setTab('signup');
                      setSignupError(null);
                    }}
                    className="font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
                  >
                    Đăng ký ngay
                  </button>
                </p>
              </div>
            ) : (
              <form onSubmit={handleSignupSubmit} className="space-y-4">
                <div>
                  <span className="block text-xs font-semibold text-ink-body mb-2">
                    Chọn loại tài khoản đăng ký
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSignupRole('customer');
                        setSignupError(null);
                      }}
                      className={`p-3 rounded-2xl border text-left transition-colors cursor-pointer ${
                        signupRole === 'customer'
                          ? 'border-accent bg-accent-soft/80'
                          : 'border-border-warm bg-canvas hover:border-border-strong'
                      }`}
                    >
                      <p className="text-sm font-bold text-ink flex items-center gap-1.5">
                        <UserIcon className="w-4 h-4 text-accent" aria-hidden="true" />
                        <span>Du khách</span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-muted leading-snug">
                        Đặt vé học nghề &amp; sưu tầm Hộ chiếu Di sản.
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSignupRole('provider');
                        setSignupError(null);
                      }}
                      className={`p-3 rounded-2xl border text-left transition-colors cursor-pointer ${
                        signupRole === 'provider'
                          ? 'border-accent bg-accent-soft/80'
                          : 'border-border-warm bg-canvas hover:border-border-strong'
                      }`}
                    >
                      <p className="text-sm font-bold text-ink flex items-center gap-1.5">
                        <Store className="w-4 h-4 text-accent" aria-hidden="true" />
                        <span>Làng nghề</span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-ink-muted leading-snug">
                        Mở lịch xưởng, quét QR &amp; đối soát doanh thu.
                      </p>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <FormField
                    className="sm:col-span-2"
                    label={signupRole === 'provider' ? 'Tên làng nghề / Xưởng thủ công' : 'Họ và tên'}
                    htmlFor="signup-name"
                    required
                  >
                    <input
                      id="signup-name"
                      type="text"
                      required
                      autoComplete="name"
                      aria-invalid={Boolean(signupError)}
                      aria-describedby={signupError ? 'signup-error' : undefined}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={signupRole === 'provider' ? 'VD: Lò gốm cổ Chu Đậu' : 'Nguyễn Văn A'}
                      className={inputCls}
                    />
                  </FormField>

                  {signupRole === 'provider' && (
                    <>
                      <FormField label="Nhóm nghề truyền thống" htmlFor="signup-craft" required>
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
                      </FormField>

                      <FormField label="Nghệ nhân đại diện" htmlFor="signup-artisan" required>
                        <input
                          id="signup-artisan"
                          type="text"
                          required
                          autoComplete="name"
                          aria-invalid={Boolean(signupError)}
                          aria-describedby={signupError ? 'signup-error' : undefined}
                          value={artisanName}
                          onChange={(e) => setArtisanName(e.target.value)}
                          placeholder="Nghệ nhân Trần Văn B"
                          className={inputCls}
                        />
                      </FormField>

                      <FormField
                        className="sm:col-span-2"
                        label="Địa chỉ xưởng đón khách"
                        htmlFor="signup-address"
                        required
                      >
                        <input
                          id="signup-address"
                          type="text"
                          required
                          autoComplete="street-address"
                          aria-invalid={Boolean(signupError)}
                          aria-describedby={signupError ? 'signup-error' : undefined}
                          value={address}
                          onChange={(e) => setAddress(e.target.value)}
                          placeholder="Thôn Chu Đậu, Nam Sách, Hải Dương"
                          className={inputCls}
                        />
                      </FormField>
                    </>
                  )}

                  <FormField label="Số điện thoại đăng nhập" htmlFor="signup-phone" required>
                    <input
                      id="signup-phone"
                      type="tel"
                      required
                      autoComplete="tel"
                      aria-invalid={Boolean(signupError)}
                      aria-describedby={signupError ? 'signup-error' : undefined}
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="0912 345 678"
                      className={inputCls}
                    />
                  </FormField>

                  <FormField label="Email liên hệ (tùy chọn)" htmlFor="signup-email">
                    <div className="relative">
                      <Mail
                        className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="signup-email"
                        type="email"
                        autoComplete="email"
                        aria-invalid={Boolean(signupError)}
                        aria-describedby={signupError ? 'signup-error' : undefined}
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="ten@example.vn"
                        className="w-full h-11 pl-9 pr-3.5 rounded-xl bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:border-accent"
                      />
                    </div>
                  </FormField>

                  <FormField
                    className="sm:col-span-2"
                    label={
                      signupRole === 'provider'
                        ? 'Số CCCD nghệ nhân / đại diện (tùy chọn, 12 chữ số)'
                        : 'Số CCCD 12 chữ số (tùy chọn)'
                    }
                    htmlFor="signup-cccd"
                    hint={
                      signupRole === 'customer'
                        ? 'Tự động điền nhanh khi đặt vé trải nghiệm.'
                        : undefined
                    }
                  >
                    <input
                      id="signup-cccd"
                      type="text"
                      inputMode="numeric"
                      maxLength={20}
                      autoComplete="off"
                      aria-invalid={Boolean(signupError)}
                      aria-describedby={signupError ? 'signup-error' : undefined}
                      value={cccd}
                      onChange={(e) => setCccd(e.target.value)}
                      placeholder="VD: 001201012345 (nhập đúng 12 chữ số)"
                      className={`${inputCls} font-mono`}
                    />
                  </FormField>

                  <FormField
                    className="sm:col-span-2"
                    label="Mật khẩu (tối thiểu 8 ký tự)"
                    htmlFor="signup-password"
                    required
                  >
                    <div className="relative">
                      <Lock
                        className="w-4 h-4 text-accent absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
                        aria-hidden="true"
                      />
                      <input
                        id="signup-password"
                        type={showSignupPw ? 'text' : 'password'}
                        required
                        minLength={8}
                        autoComplete="new-password"
                        aria-invalid={Boolean(signupError)}
                        aria-describedby={signupError ? 'signup-error' : undefined}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Tạo mật khẩu bảo mật"
                        className="w-full h-11 pl-10 pr-11 rounded-xl bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:border-accent"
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
                    <div className="mt-2 flex items-center gap-2.5">
                      <div
                        role="meter"
                        aria-label="Độ mạnh mật khẩu"
                        aria-valuemin={0}
                        aria-valuemax={4}
                        aria-valuenow={pwStrength.score}
                        className="flex-1 grid grid-cols-4 gap-1"
                      >
                        {[0, 1, 2, 3].map((i) => (
                          <span
                            key={i}
                            className={`h-1.5 rounded-full transition-colors ${
                              i < pwStrengthFilled ? pwStrength.barClass : 'bg-surface-muted'
                            }`}
                          />
                        ))}
                      </div>
                      <span
                        aria-live="polite"
                        className={`text-[11px] font-semibold shrink-0 min-w-[64px] text-right ${pwStrength.textClass}`}
                      >
                        {pwStrength.label}
                      </span>
                    </div>
                  </FormField>
                </div>

                {signupError && (
                  <p
                    id="signup-error"
                    role="alert"
                    className="text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-2.5 rounded-xl"
                  >
                    {signupError}
                  </p>
                )}

                <Button
                  type="submit"
                  variant="primary"
                  size="lg"
                  loading={submitting}
                  className="w-full"
                >
                  {submitting
                    ? 'Đang khởi tạo tài khoản...'
                    : signupRole === 'provider'
                      ? 'Tạo hồ sơ Làng nghề'
                      : 'Tạo tài khoản & Mở Hộ chiếu'}
                </Button>

                <p className="text-center text-xs sm:text-sm text-ink-muted pt-1">
                  Đã có tài khoản?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setTab('login');
                      setLoginError(null);
                    }}
                    className="font-semibold text-accent hover:text-accent-hover hover:underline cursor-pointer"
                  >
                    Đăng nhập
                  </button>
                </p>
              </form>
            )}
          </div>
        </div>
      </div>

      {/* Forgot Password Modal (UI Gap G-02 — no fake API call) */}
      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Hỗ trợ đặt lại mật khẩu"
        description="Tính năng tự khôi phục mật khẩu qua email/SMS chưa được kích hoạt trên hệ thống."
        size="sm"
        footer={
          <Button variant="primary" size="sm" onClick={() => setForgotOpen(false)}>
            Đã hiểu
          </Button>
        }
      >
        <div className="space-y-4 text-sm text-ink-body leading-relaxed">
          <div className="flex items-start gap-3 p-3.5 rounded-2xl bg-cream border border-border-warm">
            <ShieldCheck className="w-5 h-5 text-moss shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <p className="font-semibold text-ink">Liên hệ Quản trị viên để xác minh</p>
              <p className="mt-1 text-xs text-ink-muted">
                Vui lòng gửi yêu cầu kèm số điện thoại hoặc email đã đăng ký tới đội ngũ vận hành Di Sản Sống để được hỗ trợ đặt lại mật khẩu an toàn.
              </p>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="text-ink-muted">Trạng thái chức năng tự động:</span>
            <StatusBadge tone="warning" dot>
              Đang phát triển
            </StatusBadge>
          </div>
        </div>
      </Modal>
    </div>
  );
}
