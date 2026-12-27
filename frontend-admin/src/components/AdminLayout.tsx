import React, { Suspense, lazy, useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  Check,
  ChevronRight,
  Copy,
  CreditCard,
  FileCheck2,
  KeyRound,
  LogOut,
  Menu,
  RotateCcw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Store,
  Users,
  X,
} from 'lucide-react';
import { adminFetch } from '../api/adminApi';
import { useAdminAuth } from '../context/AdminAuthContext';
import { AdminThemeToggle, Button, LotusLogoIcon, Skeleton } from './ui';

const AnalyticsOverviewTab = lazy(() =>
  import('./tabs/AnalyticsOverviewTab').then((m) => ({ default: m.AnalyticsOverviewTab }))
);
const AuditLogsTab = lazy(() =>
  import('./tabs/AuditLogsTab').then((m) => ({ default: m.AuditLogsTab }))
);
const BookingsManagementTab = lazy(() =>
  import('./tabs/BookingsManagementTab').then((m) => ({ default: m.BookingsManagementTab }))
);
const ProvidersModerationTab = lazy(() =>
  import('./tabs/ProvidersModerationTab').then((m) => ({ default: m.ProvidersModerationTab }))
);
const RefundsManagementTab = lazy(() =>
  import('./tabs/RefundsManagementTab').then((m) => ({ default: m.RefundsManagementTab }))
);
const SystemConfigTab = lazy(() =>
  import('./tabs/SystemConfigTab').then((m) => ({ default: m.SystemConfigTab }))
);
const ToursModerationTab = lazy(() =>
  import('./tabs/ToursModerationTab').then((m) => ({ default: m.ToursModerationTab }))
);
const UsersManagementTab = lazy(() =>
  import('./tabs/UsersManagementTab').then((m) => ({ default: m.UsersManagementTab }))
);

function TabFallback() {
  return (
    <div className="space-y-4" role="status" aria-label="Đang tải phân hệ quản trị">
      <Skeleton className="h-24 w-full" />
      <Skeleton className="h-14 w-full" />
      <Skeleton className="h-72 w-full" />
    </div>
  );
}

type AdminTabId =
  | 'analytics'
  | 'bookings'
  | 'refunds'
  | 'providers'
  | 'tours'
  | 'users'
  | 'config'
  | 'audit';

const VALID_TABS: AdminTabId[] = [
  'analytics',
  'bookings',
  'refunds',
  'providers',
  'tours',
  'users',
  'config',
  'audit',
];

function readTabFromUrl(): AdminTabId {
  if (typeof window === 'undefined') return 'analytics';
  const param = new URLSearchParams(window.location.search).get('tab');
  return VALID_TABS.includes(param as AdminTabId) ? (param as AdminTabId) : 'analytics';
}

function MandatoryMfaSetupGate({
  email,
  onCompleted,
  onLogout,
}: {
  email: string;
  onCompleted: () => Promise<void>;
  onLogout: () => Promise<void>;
}) {
  const [secret, setSecret] = useState<string | null>(null);
  const [otpauthUri, setOtpauthUri] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [loadingSetup, setLoadingSetup] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const initSetup = useCallback(async () => {
    setLoadingSetup(true);
    setError(null);
    try {
      const res = await adminFetch('/api/v1/admin/mfa/setup', { method: 'POST' });
      setSecret(res.secret);
      setOtpauthUri(res.otpauth_uri);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể khởi tạo khóa TOTP MFA.');
    } finally {
      setLoadingSetup(false);
    }
  }, []);

  useEffect(() => {
    void initSetup();
  }, [initSetup]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{6}$/.test(code.trim())) {
      setError('Vui lòng nhập đúng 6 chữ số từ ứng dụng xác thực.');
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      await adminFetch('/api/v1/admin/mfa/verify-enable', {
        method: 'POST',
        body: JSON.stringify({ code: code.trim() }),
      });
      await onCompleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Mã xác thực 2 bước chưa hợp lệ.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-canvas paper-grain p-4">
      <div className="w-full max-w-md rounded-3xl border border-border-warm bg-surface p-6 sm:p-8 shadow-[var(--shadow-card)] space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-accent-soft border border-accent-border text-xs font-semibold text-accent">
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Bắt buộc kích hoạt MFA</span>
          </div>
          <AdminThemeToggle />
        </div>

        <div className="space-y-1.5">
          <h1 className="font-display font-bold text-xl text-ink">
            Thiết lập xác thực 2 bước (TOTP)
          </h1>
          <p className="text-xs text-ink-muted leading-relaxed">
            Để bảo vệ quyền quản trị tối cao (<strong className="font-mono text-ink">{email}</strong>),
            hệ thống yêu cầu bật xác thực 2 bước trước khi truy cập dữ liệu và phê duyệt tài chính.
          </p>
        </div>

        {loadingSetup ? (
          <Skeleton className="h-28 w-full" />
        ) : (
          secret && (
            <div className="rounded-2xl border border-border-warm bg-canvas p-4 space-y-2.5">
              <p className="text-[11px] font-semibold text-ink-muted uppercase tracking-wider">
                Khóa bí mật Base32 (Google Authenticator / Authy / 1Password)
              </p>
              <div className="flex items-center justify-between gap-2">
                <code className="font-mono text-xs font-bold text-ink break-all">{secret}</code>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(secret).catch(() => undefined);
                    setCopied(true);
                    setTimeout(() => setCopied(false), 1800);
                  }}
                  className="px-2.5 py-1.5 rounded-lg border border-border bg-surface hover:border-moss text-xs font-semibold text-ink inline-flex items-center gap-1 shrink-0 cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-moss" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Đã chép' : 'Sao chép'}</span>
                </button>
              </div>
              {otpauthUri && (
                <p className="text-[11px] text-ink-muted break-all">
                  URI: <span className="font-mono">{otpauthUri}</span>
                </p>
              )}
            </div>
          )
        )}

        <form onSubmit={handleVerify} className="space-y-3.5">
          <div>
            <label htmlFor="enroll-mfa-code" className="block text-xs font-semibold text-ink-body mb-1.5">
              Nhập mã 6 chữ số để kích hoạt
            </label>
            <input
              id="enroll-mfa-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder="000000"
              className="w-full h-11 px-3.5 rounded-xl bg-canvas border border-border font-mono text-sm tracking-widest text-ink focus:border-moss"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-2.5 rounded-xl"
            >
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <Button type="submit" variant="moss" size="md" loading={verifying} className="flex-1">
              {verifying ? 'Đang kích hoạt...' : 'Xác nhận & Kích hoạt MFA'}
            </Button>
            <button
              type="button"
              onClick={onLogout}
              className="px-3.5 min-h-10 py-2 rounded-xl border border-border bg-canvas text-xs font-semibold text-ink hover:border-accent hover:text-accent cursor-pointer"
            >
              Đăng xuất
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function AdminLayout() {
  const { adminUser, refreshAdminProfile, logout } = useAdminAuth();
  const [activeTab, setActiveTabState] = useState<AdminTabId>(() => readTabFromUrl());
  const [drawerOpen, setDrawerOpen] = useState(false);

  const selectTab = useCallback((tab: AdminTabId) => {
    setActiveTabState(tab);
    setDrawerOpen(false);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState({}, '', `${url.pathname}${url.search}${url.hash}`);
    } catch {
      // ignore history errors
    }
  }, []);

  // Ensure URL reflects initial tab query param & keep in sync on browser back/forward
  useEffect(() => {
    const syncFromUrl = () => setActiveTabState(readTabFromUrl());
    window.addEventListener('popstate', syncFromUrl);
    return () => window.removeEventListener('popstate', syncFromUrl);
  }, []);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  if (!adminUser) return null;

  if (adminUser.mfaSetupRequired && !adminUser.mfaEnabled) {
    return (
      <MandatoryMfaSetupGate
        email={adminUser.email}
        onCompleted={refreshAdminProfile}
        onLogout={logout}
      />
    );
  }

  const navItems: Array<{
    id: AdminTabId;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
  }> = [
    { id: 'analytics', label: 'Tổng quan & Phân tích', icon: BarChart3 },
    { id: 'bookings', label: 'Đơn đặt & Thanh toán', icon: CreditCard },
    { id: 'refunds', label: 'Phê duyệt Hoàn tiền', icon: RotateCcw },
    { id: 'providers', label: 'Hồ sơ Làng nghề', icon: Store },
    { id: 'tours', label: 'Kiểm duyệt Tour', icon: BookOpenCheck },
    { id: 'users', label: 'Tài khoản người dùng', icon: Users },
    { id: 'config', label: 'Cấu hình hệ thống', icon: Settings },
    { id: 'audit', label: 'Nhật ký WORM Audit', icon: FileCheck2 },
  ];

  const activeNavObj = navItems.find((i) => i.id === activeTab);

  const groups: Array<{ title: string; ids: AdminTabId[] }> = [
    { title: 'Điều hành & Tài chính', ids: ['analytics', 'bookings', 'refunds'] },
    { title: 'Kiểm duyệt nội dung', ids: ['providers', 'tours', 'users'] },
    { title: 'Cấu hình & Bảo mật', ids: ['config', 'audit'] },
  ];
  const initial = adminUser.fullName.trim().charAt(0).toUpperCase();

  const renderSidebarContent = (showCloseButton = false) => (
    <div className="h-full flex flex-col bg-sidebar text-[#E8E2D8]">
      {/* Brand Lockup */}
      <div className="px-5 h-16 border-b border-white/10 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="text-[#E06D65] shrink-0" aria-hidden="true">
            <LotusLogoIcon className="w-8 h-6" />
          </span>
          <div className="min-w-0 leading-none">
            <p className="font-display font-bold text-base text-white truncate">
              Di Sản Sống
            </p>
            <p className="text-[10px] font-semibold tracking-[0.12em] uppercase text-[#9FB899] mt-1 truncate">
              Admin Console
            </p>
          </div>
        </div>
        {showCloseButton && (
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Đóng menu điều hướng"
            className="w-9 h-9 rounded-lg hover:bg-sidebar-hover text-[#C8C0B4] hover:text-white inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {/* Navigation Groups */}
      <nav
        aria-label="Điều hướng quản trị"
        className="flex-1 overflow-y-auto heritage-scroll-dark px-3 py-4 space-y-5"
      >
        {groups.map((g) => {
          const items = navItems.filter((i) => g.ids.includes(i.id));
          if (items.length === 0) return null;
          return (
            <div key={g.title}>
              <p className="px-3 pb-2 text-[10px] font-bold tracking-[0.14em] uppercase text-[#8C939E]">
                {g.title}
              </p>
              <div className="space-y-1">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTab(item.id)}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full flex items-center gap-3 px-3.5 min-h-[42px] py-2.5 rounded-xl text-xs font-semibold text-left transition-all cursor-pointer relative ${
                        active
                          ? 'bg-accent text-white shadow-sm'
                          : 'text-[#C8CDD6] hover:bg-sidebar-hover hover:text-white'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-white' : 'text-[#9BA3B0]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Isolated Security Footer */}
      <div className="p-4 border-t border-white/10 shrink-0 space-y-2.5">
        <div className="rounded-xl bg-white/5 border border-white/10 p-3 text-[11px] text-[#AEB6C2] space-y-1">
          <div className="flex items-center gap-1.5 text-[#D8E2D5] font-semibold">
            <ShieldCheck className="w-3.5 h-3.5 text-[#9FB899] shrink-0" aria-hidden="true" />
            <span>Isolated Admin Control Plane</span>
          </div>
          <p className="leading-snug text-[10px]">
            Phiên đơn bảo mật · Chuỗi băm Audit SHA-256.
          </p>
        </div>
        <button
          type="button"
          onClick={logout}
          className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-white/5 hover:bg-accent/90 border border-white/10 hover:border-transparent text-xs font-semibold text-[#E8E2D8] hover:text-white transition-colors cursor-pointer"
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Đăng xuất</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-canvas paper-grain">
      {/* Desktop Fixed Vertical Dark Sidebar (#23272E from ref-2.png) */}
      <aside className="hidden lg:block lg:w-64 xl:w-[272px] shrink-0 sticky top-0 h-screen border-r border-black/15 shadow-lg z-30">
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile / Tablet Slide-Over Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex"
          role="dialog"
          aria-modal="true"
          aria-label="Menu điều hướng quản trị"
        >
          <div
            className="fixed inset-0 bg-black/55 backdrop-blur-xs"
            onClick={() => setDrawerOpen(false)}
          />
          <aside className="relative w-72 max-w-[85vw] h-full shadow-2xl z-10">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Right Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Crisp Top Bar */}
        <header className="sticky top-0 z-20 bg-surface/92 backdrop-blur-md border-b border-border-warm shadow-[var(--shadow-soft)]">
          <div className="px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                aria-label="Mở menu điều hướng"
                className="lg:hidden w-10 h-10 rounded-xl border border-border bg-surface hover:border-accent text-ink inline-flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Menu className="w-5 h-5" aria-hidden="true" />
              </button>

              <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm">
                <span className="text-ink-muted font-medium hidden sm:inline">
                  Quản trị
                </span>
                <ChevronRight
                  className="w-3.5 h-3.5 text-ink-muted/70 hidden sm:inline shrink-0"
                  aria-hidden="true"
                />
                <span className="font-display font-bold text-base sm:text-lg text-ink truncate">
                  {activeNavObj?.label || 'Tổng quan'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              <AdminThemeToggle />

              <div className="hidden md:flex items-center gap-2.5 pl-1.5 pr-3 py-1 rounded-xl border border-border-warm bg-cream/60">
                <span
                  className="w-7 h-7 rounded-lg bg-moss text-white inline-flex items-center justify-center text-xs font-bold shrink-0"
                  aria-hidden="true"
                >
                  {initial}
                </span>
                <div className="leading-tight min-w-0">
                  <p className="text-xs font-semibold text-ink max-w-[160px] truncate">
                    {adminUser.fullName}
                  </p>
                  <p className="font-mono text-[10px] text-ink-muted max-w-[160px] truncate">
                    {adminUser.email}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={logout}
                aria-label="Đăng xuất"
                className="inline-flex items-center gap-1.5 px-3 min-h-10 py-2 rounded-xl border border-border bg-surface hover:border-accent hover:text-accent text-xs font-semibold text-ink transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Đăng xuất</span>
              </button>
            </div>
          </div>
        </header>

        {/* Main Content */}
        <main
          key={activeTab}
          className="flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 tab-enter min-w-0"
        >
          <Suspense fallback={<TabFallback />}>
            {activeTab === 'analytics' && <AnalyticsOverviewTab />}
            {activeTab === 'bookings' && <BookingsManagementTab />}
            {activeTab === 'refunds' && <RefundsManagementTab />}
            {activeTab === 'providers' && <ProvidersModerationTab />}
            {activeTab === 'tours' && <ToursModerationTab />}
            {activeTab === 'users' && <UsersManagementTab />}
            {activeTab === 'config' && <SystemConfigTab />}
            {activeTab === 'audit' && <AuditLogsTab />}
          </Suspense>
        </main>
      </div>
    </div>
  );
}
