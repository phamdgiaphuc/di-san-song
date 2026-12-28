import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  BookOpenCheck,
  Check,
  ChevronRight,
  Command,
  Copy,
  CreditCard,
  FileCheck2,
  KeyRound,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  RotateCcw,
  Search,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Store,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { adminFetch } from '../api/adminApi';
import { useAdminAuth } from '../context/AdminAuthContext';
import {
  AdminThemeToggle,
  Button,
  LotusLogoIcon,
  Modal,
  Skeleton,
  setAdminTheme,
} from './ui';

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

const NAV_ITEMS: Array<{
  id: AdminTabId;
  label: string;
  title: string;
  icon: React.ComponentType<{ className?: string }>;
  keywords: string;
}> = [
  {
    id: 'analytics',
    label: 'Tổng quan & Phân tích',
    title: 'Tổng quan & Phân tích',
    icon: BarChart3,
    keywords: 'tong quan phan tich dashboard analytics doanh thu bieu do',
  },
  {
    id: 'bookings',
    label: 'Đơn đặt & Thanh toán',
    title: 'Quản lý Đơn đặt',
    icon: CreditCard,
    keywords: 'don dat thanh toan booking payments xac nhan',
  },
  {
    id: 'refunds',
    label: 'Phê duyệt Hoàn tiền',
    title: 'Quản lý Hoàn tiền',
    icon: RotateCcw,
    keywords: 'hoan tien refund phe duyet dry-run hmac',
  },
  {
    id: 'providers',
    label: 'Hồ sơ Làng nghề',
    title: 'Duyệt Hồ sơ Làng nghề',
    icon: Store,
    keywords: 'ho so lang nghe provider xưởng xuong duyet kiem duyet',
  },
  {
    id: 'tours',
    label: 'Kiểm duyệt Tour',
    title: 'Kiểm duyệt Tour',
    icon: BookOpenCheck,
    keywords: 'kiem duyet tour trai nghiem noi dung sua doi',
  },
  {
    id: 'users',
    label: 'Tài khoản người dùng',
    title: 'Quản lý Người dùng',
    icon: Users,
    keywords: 'tai khoan nguoi dung users khoa mo khoa',
  },
  {
    id: 'config',
    label: 'Cấu hình hệ thống',
    title: 'Cấu hình Hệ thống',
    icon: Settings,
    keywords: 'cau hinh he thong config tham so chinh sach hoan tien giao dien theme',
  },
  {
    id: 'audit',
    label: 'Nhật ký WORM Audit',
    title: 'Nhật ký WORM Audit',
    icon: FileCheck2,
    keywords: 'nhat ky worm audit log chuoi bam sha-256 bao mat',
  },
];

const QUEUE_UPDATED_EVENT = 'dss-admin-queue-updated';
const SIDEBAR_COLLAPSED_KEY = 'dss_admin_sidebar_collapsed';

function readCollapsedFromStorage(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1';
  } catch {
    return false;
  }
}

function normalizeSearchText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

function fuzzyMatch(normalizedQuery: string, text: string): boolean {
  if (!normalizedQuery) return true;
  const haystack = normalizeSearchText(text);
  let qi = 0;
  for (let i = 0; i < haystack.length && qi < normalizedQuery.length; i += 1) {
    if (haystack[i] === normalizedQuery[qi]) qi += 1;
  }
  return qi === normalizedQuery.length;
}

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
      <div className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 sm:p-8 shadow-[var(--shadow-card)] space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-accent-soft border border-accent-border text-xs font-semibold text-accent">
            <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Bắt buộc kích hoạt MFA</span>
          </div>
          <AdminThemeToggle />
        </div>

        <div className="space-y-1.5">
          <h1 className="font-sans font-bold text-xl text-ink">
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
            <div className="rounded-2xl border border-border bg-canvas p-4 space-y-2.5">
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
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-moss" aria-hidden="true" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  )}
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
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() =>
    readCollapsedFromStorage()
  );
  const [queueCounts, setQueueCounts] = useState({ refunds: 0, providers: 0, tours: 0 });
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [paletteQuery, setPaletteQuery] = useState('');
  const [paletteIndex, setPaletteIndex] = useState(0);
  const paletteInputRef = useRef<HTMLInputElement | null>(null);

  const requiresMfaSetup = Boolean(adminUser?.mfaSetupRequired && !adminUser?.mfaEnabled);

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

  // Dynamic document title based on active tab
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const activeMeta = NAV_ITEMS.find((item) => item.id === activeTab);
    document.title = `${activeMeta?.title || 'Tổng quan'} — Di Sản Sống Admin`;
  }, [activeTab]);

  // Lightweight pending queue counters (fail silently if endpoint unavailable)
  useEffect(() => {
    if (!adminUser || requiresMfaSetup) return;
    let cancelled = false;

    const loadQueueCounts = async () => {
      try {
        const res = await adminFetch('/api/v1/admin/analytics/overview');
        if (cancelled) return;
        const ov = res?.overview ?? res ?? {};
        setQueueCounts({
          refunds: Math.max(0, Number(ov.pending_refunds ?? 0) || 0),
          providers: Math.max(0, Number(ov.pending_providers ?? 0) || 0),
          tours: Math.max(0, Number(ov.pending_tours ?? 0) || 0),
        });
      } catch {
        // fail silently — queue badges are an enhancement only
      }
    };

    void loadQueueCounts();
    const onQueueUpdated = () => {
      void loadQueueCounts();
    };
    window.addEventListener(QUEUE_UPDATED_EVENT, onQueueUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener(QUEUE_UPDATED_EVENT, onQueueUpdated);
    };
  }, [adminUser, requiresMfaSetup]);

  // Global Ctrl+K / ⌘K command palette shortcut
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        if (!adminUser || requiresMfaSetup) return;
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [adminUser, requiresMfaSetup]);

  // Reset palette state & focus its input when opened
  useEffect(() => {
    if (!paletteOpen) return;
    setPaletteQuery('');
    setPaletteIndex(0);
    const raf = window.requestAnimationFrame(() => paletteInputRef.current?.focus());
    return () => window.cancelAnimationFrame(raf);
  }, [paletteOpen]);

  // Close mobile drawer on Escape
  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);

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

  const navItems = NAV_ITEMS;
  const activeNavObj = navItems.find((i) => i.id === activeTab);

  const groups: Array<{ title: string; ids: AdminTabId[] }> = [
    { title: 'Điều hành & Tài chính', ids: ['analytics', 'bookings', 'refunds'] },
    { title: 'Kiểm duyệt nội dung', ids: ['providers', 'tours', 'users'] },
    { title: 'Cấu hình & Bảo mật', ids: ['config', 'audit'] },
  ];
  const initial = adminUser.fullName.trim().charAt(0).toUpperCase();

  const getQueueBadge = (tabId: AdminTabId): number => {
    if (tabId === 'refunds') return queueCounts.refunds;
    if (tabId === 'providers') return queueCounts.providers;
    if (tabId === 'tours') return queueCounts.tours;
    return 0;
  };

  const isDarkTheme =
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark';

  const paletteCommands: Array<{
    id: string;
    label: string;
    hint: string;
    keywords: string;
    icon: React.ReactNode;
    run: () => void;
  }> = [
    ...navItems.map((item) => {
      const Icon = item.icon;
      return {
        id: `tab-${item.id}`,
        label: item.label,
        hint: 'Chuyển phân hệ',
        keywords: `${item.label} ${item.id} ${item.keywords}`,
        icon: <Icon className="w-4 h-4" aria-hidden="true" />,
        run: () => selectTab(item.id),
      };
    }),
    {
      id: 'theme-toggle',
      label: isDarkTheme
        ? 'Chuyển sang giao diện Sáng (Lụa Kem)'
        : 'Chuyển sang giao diện Tối (Sơn Mài Đêm)',
      hint: 'Giao diện',
      keywords: `doi giao dien theme sang toi light dark lua kem son mai ${
        isDarkTheme ? 'light sang' : 'dark toi'
      }`,
      icon: isDarkTheme ? (
        <Sun className="w-4 h-4" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4" aria-hidden="true" />
      ),
      run: () => setAdminTheme(isDarkTheme ? 'light' : 'dark'),
    },
  ];

  const normalizedPaletteQuery = normalizeSearchText(paletteQuery);
  const filteredPaletteCommands = paletteCommands.filter((cmd) =>
    fuzzyMatch(normalizedPaletteQuery, cmd.keywords)
  );
  const safePaletteIndex =
    filteredPaletteCommands.length === 0
      ? 0
      : Math.min(paletteIndex, filteredPaletteCommands.length - 1);

  const runPaletteCommand = (cmd: (typeof paletteCommands)[number]) => {
    cmd.run();
    setPaletteOpen(false);
  };

  const handlePaletteKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setPaletteIndex((prev) =>
        filteredPaletteCommands.length === 0
          ? 0
          : Math.min(filteredPaletteCommands.length - 1, prev + 1)
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setPaletteIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const target = filteredPaletteCommands[safePaletteIndex];
      if (target) runPaletteCommand(target);
    }
  };

  const renderBadge = (count: number, active: boolean, collapsed: boolean) => {
    if (count <= 0) return null;
    const label = `${count} mục chờ duyệt`;
    return (
      <span
        aria-label={label}
        className={
          collapsed
            ? `absolute top-0.5 right-0.5 min-w-[17px] h-[17px] px-1 rounded-full text-[9px] font-bold leading-none inline-flex items-center justify-center border ${
                active
                  ? 'bg-accent text-white border-accent'
                  : 'bg-warning-soft text-warning-strong border-warning-border'
              }`
            : `ml-auto inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full text-[10px] font-bold tabular-nums border ${
                active
                  ? 'bg-accent text-white border-accent'
                  : 'bg-warning-soft text-warning-strong border-warning-border'
              }`
        }
      >
        {count > 99 ? '99+' : count}
      </span>
    );
  };

  const renderSidebarContent = (showCloseButton = false, collapsed = false) => (
    <div className="h-full flex flex-col bg-sidebar text-[#E8E2D8]">
      {/* Brand Lockup */}
      <div
        className={`${
          collapsed ? 'px-2 justify-center' : 'px-5 justify-between'
        } h-16 border-b border-white/10 flex items-center gap-2 shrink-0`}
      >
        <div className={`flex items-center gap-2.5 min-w-0 ${collapsed ? 'justify-center' : ''}`}>
          <span className="text-[#E06D65] shrink-0" aria-hidden="true">
            <LotusLogoIcon className="w-8 h-6" />
          </span>
          {!collapsed && (
            <div className="min-w-0 leading-none">
              <p className="font-sans font-bold text-base text-white truncate">
                Di Sản Sống
              </p>
              <p className="text-[10px] font-semibold tracking-[0.12em] uppercase text-[#9FB899] mt-1 truncate">
                Admin Console
              </p>
            </div>
          )}
        </div>
        {showCloseButton && (
          <button
            type="button"
            onClick={() => setDrawerOpen(false)}
            aria-label="Đóng menu điều hướng"
            className="w-9 h-9 rounded-lg hover:bg-sidebar-hover text-[#C8C0B4] hover:text-white inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Navigation Groups */}
      <nav
        aria-label="Điều hướng quản trị"
        className={`flex-1 overflow-y-auto heritage-scroll-dark py-4 space-y-5 ${
          collapsed ? 'px-2' : 'px-3'
        }`}
      >
        {groups.map((g, groupIdx) => {
          const items = navItems.filter((i) => g.ids.includes(i.id));
          if (items.length === 0) return null;
          return (
            <div
              key={g.title}
              className={collapsed && groupIdx > 0 ? 'pt-4 border-t border-white/10' : ''}
            >
              {!collapsed && (
                <p className="px-3 pb-2 text-[10px] font-bold tracking-[0.14em] uppercase text-[#9E9485]">
                  {g.title}
                </p>
              )}
              <div className="space-y-1">
                {items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  const badgeCount = getQueueBadge(item.id);
                  const accessibleLabel = `${item.label}${
                    badgeCount > 0 ? `, ${badgeCount} mục chờ duyệt` : ''
                  }`;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => selectTab(item.id)}
                      aria-current={active ? 'page' : undefined}
                      aria-label={collapsed ? accessibleLabel : undefined}
                      title={
                        collapsed
                          ? `${item.label}${badgeCount > 0 ? ` (${badgeCount} chờ duyệt)` : ''}`
                          : undefined
                      }
                      className={`w-full flex items-center min-h-[42px] py-2.5 rounded-xl text-xs text-left transition-colors cursor-pointer relative ${
                        collapsed ? 'justify-center px-0' : 'gap-3 px-3.5'
                      } ${
                        active
                          ? 'bg-white/[0.11] text-white font-semibold'
                          : 'text-[#CFC6B9] font-medium hover:bg-sidebar-hover hover:text-white'
                      }`}
                    >
                      {active && (
                        <span
                          className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r-full bg-accent"
                          aria-hidden="true"
                        />
                      )}
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active ? 'text-white' : 'text-[#A19787]'
                        }`}
                        aria-hidden="true"
                      />
                      <span className={collapsed ? 'sr-only' : 'truncate'}>
                        {item.label}
                      </span>
                      {renderBadge(badgeCount, active, collapsed)}
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </nav>

      {/* Isolated Security Footer */}
      <div
        className={`${collapsed ? 'p-2' : 'p-4'} border-t border-white/10 shrink-0 space-y-2.5`}
      >
        {collapsed ? (
          <div
            className="flex items-center justify-center py-1 text-[#D8E2D5]"
            title="Isolated Admin Control Plane · Phiên đơn bảo mật · Chuỗi băm Audit SHA-256"
          >
            <ShieldCheck className="w-4 h-4 text-[#9FB899]" aria-hidden="true" />
          </div>
        ) : (
          <div className="rounded-xl bg-white/[0.04] border border-white/10 p-3 text-[11px] text-[#B8AEA0] space-y-1">
            <div className="flex items-center gap-1.5 text-[#E5DDD0] font-semibold">
              <ShieldCheck className="w-3.5 h-3.5 text-[#9FB899] shrink-0" aria-hidden="true" />
              <span>Isolated Admin Control Plane</span>
            </div>
            <p className="leading-snug text-[10px]">
              Phiên đơn bảo mật · Chuỗi băm Audit SHA-256.
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={logout}
          title={collapsed ? 'Đăng xuất' : undefined}
          className={`w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl bg-white/[0.04] hover:bg-white/10 border border-white/10 hover:border-white/20 text-xs font-semibold text-[#E8E2D8] hover:text-white transition-colors cursor-pointer ${
            collapsed ? 'px-0' : ''
          }`}
        >
          <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
          <span className={collapsed ? 'sr-only' : ''}>Đăng xuất</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-canvas paper-grain">
      <a href="#admin-main" className="skip-link">
        Chuyển đến nội dung chính
      </a>

      {/* Desktop Fixed Warm Lacquer Sidebar (DESIGN.md v2.0) */}
      <aside
        className={`hidden lg:block shrink-0 sticky top-0 h-screen border-r border-white/10 z-30 transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[76px]' : 'w-64'
        }`}
      >
        {renderSidebarContent(false, sidebarCollapsed)}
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
            {renderSidebarContent(true, false)}
          </aside>
        </div>
      )}

      {/* Right Workspace Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Crisp Flat Enterprise Top Bar */}
        <header className="sticky top-0 z-20 bg-surface border-b border-border h-16">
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

              <button
                type="button"
                onClick={toggleSidebarCollapsed}
                aria-label={
                  sidebarCollapsed
                    ? 'Mở rộng thanh điều hướng'
                    : 'Thu gọn thanh điều hướng'
                }
                title={
                  sidebarCollapsed
                    ? 'Mở rộng thanh điều hướng'
                    : 'Thu gọn thanh điều hướng'
                }
                aria-pressed={sidebarCollapsed}
                className="hidden lg:inline-flex w-10 h-10 rounded-xl border border-border bg-surface hover:border-accent text-ink-muted hover:text-ink items-center justify-center shrink-0 cursor-pointer transition-colors"
              >
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="w-4 h-4" aria-hidden="true" />
                ) : (
                  <PanelLeftClose className="w-4 h-4" aria-hidden="true" />
                )}
              </button>

              <div className="flex items-center gap-2 min-w-0 text-xs sm:text-sm">
                <span className="text-ink-muted font-medium hidden sm:inline">
                  Control Plane
                </span>
                <ChevronRight
                  className="w-3.5 h-3.5 text-ink-muted/70 hidden sm:inline shrink-0"
                  aria-hidden="true"
                />
                <span className="font-sans font-semibold text-sm sm:text-[15px] text-ink truncate">
                  {activeNavObj?.label || 'Tổng quan'}
                </span>
              </div>
            </div>

            <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
              <div className="hidden xl:inline-flex items-center gap-1.5 h-10 px-3 rounded-xl border border-border bg-cream/60 text-[11px] font-medium text-ink-muted">
                <span className="w-1.5 h-1.5 rounded-full bg-moss" aria-hidden="true" />
                <span>Hệ thống ổn định</span>
              </div>

              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label="Mở bảng lệnh nhanh (Ctrl+K)"
                title="Bảng lệnh nhanh (Ctrl+K)"
                className="inline-flex items-center gap-2 h-10 px-2.5 sm:px-3 rounded-xl border border-border bg-canvas hover:border-accent text-ink-muted hover:text-ink transition-colors cursor-pointer shrink-0"
              >
                <Search className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span className="hidden xl:inline text-xs font-medium">Tìm lệnh...</span>
                <kbd className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border border-border bg-surface font-mono text-[10px] font-semibold text-ink-muted leading-none">
                  <Command className="w-3 h-3" aria-hidden="true" />
                  <span>Ctrl+K</span>
                </kbd>
              </button>

              <AdminThemeToggle />

              <div className="hidden md:flex items-center gap-2.5 pl-1.5 pr-3 py-1 rounded-xl border border-border bg-cream/60">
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
          id="admin-main"
          tabIndex={-1}
          key={activeTab}
          className="flex-1 w-full max-w-[1600px] mx-auto p-4 sm:p-6 lg:p-8 tab-enter min-w-0 focus:outline-none"
        >
          <Suspense fallback={<TabFallback />}>
            {activeTab === 'analytics' && (
              <AnalyticsOverviewTab onSelectTab={(tab) => selectTab(tab)} />
            )}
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

      {/* Quick Command Palette (Ctrl+K / ⌘K) */}
      <Modal
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        title="Bảng lệnh nhanh"
        description="Chuyển nhanh giữa các phân hệ quản trị hoặc đổi giao diện."
        size="md"
        footer={
          <div className="w-full flex flex-wrap items-center justify-between gap-2 text-[11px] text-ink-muted">
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded border border-border bg-canvas font-mono text-[10px]">↑</kbd>
              <kbd className="px-1.5 py-0.5 rounded border border-border bg-canvas font-mono text-[10px]">↓</kbd>
              di chuyển
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded border border-border bg-canvas font-mono text-[10px]">Enter</kbd>
              chọn
            </span>
            <span className="inline-flex items-center gap-1.5">
              <kbd className="px-1.5 py-0.5 rounded border border-border bg-canvas font-mono text-[10px]">Esc</kbd>
              đóng
            </span>
          </div>
        }
      >
        <div className="space-y-3">
          <div className="relative">
            <Search
              className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              ref={paletteInputRef}
              type="text"
              value={paletteQuery}
              onChange={(e) => {
                setPaletteQuery(e.target.value);
                setPaletteIndex(0);
              }}
              onKeyDown={handlePaletteKeyDown}
              placeholder="Nhập tên phân hệ hoặc hành động..."
              aria-label="Tìm lệnh nhanh"
              role="combobox"
              aria-expanded="true"
              aria-controls="admin-command-list"
              aria-autocomplete="list"
              autoComplete="off"
              className="w-full h-11 pl-9 pr-3 rounded-xl bg-canvas border border-border text-sm text-ink placeholder:text-ink-muted focus:bg-surface"
            />
          </div>

          <div
            id="admin-command-list"
            role="listbox"
            aria-label="Danh sách lệnh nhanh"
            className="space-y-1 max-h-[52vh] overflow-y-auto heritage-scroll pr-0.5"
          >
            {filteredPaletteCommands.length === 0 ? (
              <p className="text-xs text-ink-muted text-center py-6">
                Không tìm thấy lệnh phù hợp với “{paletteQuery}”.
              </p>
            ) : (
              filteredPaletteCommands.map((cmd, idx) => {
                const selected = idx === safePaletteIndex;
                return (
                  <button
                    key={cmd.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onMouseEnter={() => setPaletteIndex(idx)}
                    onClick={() => runPaletteCommand(cmd)}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                      selected
                        ? 'bg-moss-soft border-moss-border text-ink'
                        : 'bg-surface border-transparent hover:bg-surface-muted text-ink-body'
                    }`}
                  >
                    <span
                      className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center shrink-0 ${
                        selected
                          ? 'bg-moss text-white border-moss'
                          : 'bg-canvas text-ink-muted border-border'
                      }`}
                      aria-hidden="true"
                    >
                      {cmd.icon}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-xs sm:text-sm font-semibold text-ink truncate">
                        {cmd.label}
                      </span>
                      <span className="block text-[11px] text-ink-muted">{cmd.hint}</span>
                    </span>
                    {selected && (
                      <span className="text-[10px] font-mono text-ink-muted shrink-0">
                        Enter ↵
                      </span>
                    )}
                  </button>
                );
              })
            )}
          </div>
        </div>
      </Modal>
    </div>
  );
}
