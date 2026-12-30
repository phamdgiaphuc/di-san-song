import React, { Suspense, lazy, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  LayoutDashboard,
  MessageSquare,
  QrCode,
  Star,
  Store,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { computeProviderDashboardMetrics } from '../utils/business';
import { isBookingActionableNow } from '../utils/workflow';
import { LotusLogoIcon } from '../components/HeritageVisuals';
import { HorizontalScrollArea, SkeletonState } from '../components/ui/DesignSystem';

const ProviderOverviewTab = lazy(() =>
  import('../components/provider/ProviderOverviewTab').then((m) => ({
    default: m.ProviderOverviewTab,
  }))
);
const ProviderBookingsTab = lazy(() =>
  import('../components/provider/ProviderBookingsTab').then((m) => ({
    default: m.ProviderBookingsTab,
  }))
);
const ProviderToursTab = lazy(() =>
  import('../components/provider/ProviderToursTab').then((m) => ({
    default: m.ProviderToursTab,
  }))
);
const ProviderStatementTab = lazy(() =>
  import('../components/provider/ProviderStatementTab').then((m) => ({
    default: m.ProviderStatementTab,
  }))
);
const ProviderReviewsTab = lazy(() =>
  import('../components/provider/ProviderReviewsTab').then((m) => ({
    default: m.ProviderReviewsTab,
  }))
);

type ProviderTab = 'overview' | 'bookings' | 'tours' | 'statement' | 'reviews';

const PROVIDER_TABS: ProviderTab[] = [
  'overview',
  'bookings',
  'tours',
  'statement',
  'reviews',
];

const TAB_DESCRIPTIONS: Record<ProviderTab, string> = {
  overview: 'Theo dõi đơn đặt, doanh thu, dòng tiền ký quỹ và nhịp vận hành xưởng.',
  bookings: 'Quét vé QR điện tử, xác nhận check-in và đóng dấu hoàn tất trải nghiệm.',
  tours: 'Thiết kế trải nghiệm, quản lý lịch mở xưởng và trạng thái kiểm duyệt.',
  statement: 'Đối soát doanh thu, phí nền tảng và xuất bảng kê CSV.',
  reviews: 'Phản hồi đánh giá từ khách đã tham gia trải nghiệm.',
};

function readTabFromUrl(): ProviderTab {
  if (typeof window === 'undefined') return 'overview';
  const param = new URLSearchParams(window.location.search).get('tab');
  return param && (PROVIDER_TABS as string[]).includes(param)
    ? (param as ProviderTab)
    : 'overview';
}

export function ProviderDashboardPage({
  onNavigate,
}: {
  onNavigate: (to: string) => void;
}) {
  const { data, currentUser, currentProvider } = useApp();
  const [activeTab, setActiveTab] = useState<ProviderTab>(() => readTabFromUrl());
  const [attentionDismissed, setAttentionDismissed] = useState(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.sessionStorage.getItem('provider-attention-dismissed') === '1';
    } catch {
      return false;
    }
  });
  const desktopTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const mobileTabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    const handlePopState = () => {
      setActiveTab(readTabFromUrl());
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  if (!currentUser || currentUser.role !== 'provider' || !currentProvider) {
    return null;
  }

  const providerTours = data.tours.filter((t) => t.providerId === currentProvider.id);
  const providerTourIds = new Set(providerTours.map((t) => t.id));
  const providerSlots = data.slots.filter((s) => providerTourIds.has(s.tourId));
  const providerBookings = data.bookings.filter(
    (b) => b.providerId === currentProvider.id
  );
  const providerReviews = data.reviews.filter(
    (r) => r.providerId === currentProvider.id
  );

  const metrics = computeProviderDashboardMetrics(
    currentProvider.id,
    providerTours,
    providerSlots,
    providerBookings,
    providerReviews,
    currentProvider.commissionRate
  );

  const nowDate = new Date(nowMs);
  const providerTourMap = new Map(providerTours.map((t) => [t.id, t]));
  const providerSlotMap = new Map(providerSlots.map((s) => [s.id, s]));
  const actionableBookingsCount = providerBookings.filter((b) =>
    isBookingActionableNow(
      b,
      providerSlotMap.get(b.slotId),
      providerTourMap.get(b.tourId),
      nowDate
    )
  ).length;
  const unrepliedReviewsCount = providerReviews.filter((r) => !r.providerReply).length;

  const selectTab = (tab: ProviderTab) => {
    setActiveTab(tab);
    try {
      const url = new URL(window.location.href);
      url.searchParams.set('tab', tab);
      window.history.replaceState(
        null,
        '',
        `${url.pathname}${url.search}${url.hash}`
      );
    } catch {
      // ignore history API failures in restricted environments
    }
  };

  const dismissAttention = () => {
    setAttentionDismissed(true);
    try {
      window.sessionStorage.setItem('provider-attention-dismissed', '1');
    } catch {
      // ignore storage failures
    }
  };

  const tabs: Array<{
    id: ProviderTab;
    label: string;
    shortLabel: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Tổng quan xưởng', shortLabel: 'Tổng quan', icon: LayoutDashboard },
    {
      id: 'bookings',
      label: 'Đơn đặt & Check-in QR',
      shortLabel: 'Đơn đặt & QR',
      icon: QrCode,
      badge: actionableBookingsCount,
    },
    {
      id: 'tours',
      label: 'Tour & Lịch suất',
      shortLabel: 'Tour & Lịch',
      icon: Calendar,
      badge: providerTours.length,
    },
    { id: 'statement', label: 'Sao kê đối soát', shortLabel: 'Sao kê', icon: FileSpreadsheet },
    {
      id: 'reviews',
      label: 'Đánh giá khách',
      shortLabel: 'Đánh giá',
      icon: MessageSquare,
      badge: unrepliedReviewsCount,
    },
  ];

  const activeTabMeta = tabs.find((t) => t.id === activeTab) || tabs[0];

  const handleTabKeyDown = (
    e: React.KeyboardEvent<HTMLButtonElement>,
    idx: number,
    group: 'desktop' | 'mobile'
  ) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      nextIdx = (idx + 1) % tabs.length;
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      nextIdx = (idx - 1 + tabs.length) % tabs.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = tabs.length - 1;
    }
    if (nextIdx === null) return;
    e.preventDefault();
    selectTab(tabs[nextIdx].id);
    const refs = group === 'desktop' ? desktopTabRefs : mobileTabRefs;
    refs.current[nextIdx]?.focus();
  };

  const statusPill =
    currentProvider.verificationStatus === 'approved' ? (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#2E6B47]/25 text-[#94D9AD] border border-[#2E6B47]/50">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        Hồ sơ đã xác minh
      </span>
    ) : currentProvider.verificationStatus === 'pending' ? (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#D8A242]/20 text-[#F1CC80] border border-[#D8A242]/45">
        Chờ Hội đồng duyệt
      </span>
    ) : (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#9E2A1F]/25 text-[#F49B91] border border-[#9E2A1F]/50">
        Hồ sơ bị từ chối
      </span>
    );

  const showAttentionBanner =
    !attentionDismissed &&
    (actionableBookingsCount > 0 || unrepliedReviewsCount > 0);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-24 lg:pb-10">
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Desktop Calm Studio Navigation Sidebar */}
        <aside
          aria-label="Điều hướng quản lý làng nghề"
          className="hidden lg:flex lg:flex-col w-64 shrink-0 rounded-2xl bg-sidebar text-white border border-white/10 overflow-hidden lg:sticky lg:top-24"
        >
          <div
            className="h-1 bg-gradient-to-r from-moss via-gold-bright/70 to-transparent"
            aria-hidden="true"
          />
          <div className="p-5 space-y-5 flex-1">
            {/* Brand & Studio Identity */}
            <div className="space-y-3 pb-4 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <LotusLogoIcon className="w-9 h-7 text-gold-bright shrink-0" />
                <div className="min-w-0">
                  <p className="font-display font-bold text-base text-white leading-tight truncate">
                    Kênh Làng nghề
                  </p>
                  <p className="text-xs text-white/80 truncate">Nghề {currentProvider.craft}</p>
                </div>
              </div>
              <div>
                <h2 className="font-display font-bold text-lg text-white leading-snug line-clamp-2">
                  {currentProvider.name}
                </h2>
                <p className="mt-1 text-xs text-white/80 truncate">
                  {currentProvider.artisanName} · Phí{' '}
                  <span className="font-mono text-gold-bright">{currentProvider.commissionRate}%</span>
                </p>
              </div>
              <div>{statusPill}</div>
            </div>

            {/* Vertical Tab Navigation */}
            <nav role="tablist" aria-label="Chức năng quản lý làng nghề" className="space-y-1.5">
              {tabs.map((t, idx) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    ref={(el) => {
                      desktopTabRefs.current[idx] = el;
                    }}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-current={active ? 'page' : undefined}
                    tabIndex={active ? 0 : -1}
                    onKeyDown={(e) => handleTabKeyDown(e, idx, 'desktop')}
                    onClick={() => selectTab(t.id)}
                    className={`relative w-full flex items-center justify-between gap-2 pl-4 pr-3.5 min-h-11 py-2.5 rounded-xl text-[13px] font-semibold transition-colors cursor-pointer before:content-[''] before:absolute before:left-0 before:top-2 before:bottom-2 before:w-[3px] before:rounded-r-full ${
                      active
                        ? 'bg-white/10 text-white before:bg-gold-bright'
                        : 'text-white/85 hover:text-white hover:bg-sidebar-hover before:bg-transparent'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${active ? 'text-gold-bright' : 'text-white/75'}`}
                        aria-hidden="true"
                      />
                      <span className="truncate">{t.label}</span>
                    </span>
                    {typeof t.badge === 'number' && t.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] tabular-nums shrink-0 ${
                          active ? 'bg-white/15 text-white' : 'bg-white/10 text-gold-bright/80'
                        }`}
                      >
                        {t.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Workshop Health Snapshot */}
            <div className="rounded-2xl border border-white/12 bg-white/6 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gold-bright/90">
                  Sức khỏe xưởng
                </p>
                <span
                  className="w-7 h-7 rounded-lg bg-white/10 border border-white/10 inline-flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <Star className="w-3.5 h-3.5 fill-gold-bright text-gold-bright" />
                </span>
              </div>
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-xs text-white/85">Đánh giá TB</span>
                <span className="font-mono text-sm font-bold text-white tabular-nums">
                  {metrics.avgRating > 0 ? `${metrics.avgRating.toFixed(1)} / 5` : '—'}
                </span>
              </div>
              <div className="space-y-1.5 pt-0.5 border-t border-white/10">
                <div className="flex items-center justify-between text-xs pt-2">
                  <span className="text-white/85">Lấp đầy suất</span>
                  <span className="font-mono font-bold text-gold-bright tabular-nums">
                    {metrics.occupancyRate}%
                  </span>
                </div>
                <div
                  className="h-1.5 rounded-full bg-white/12 overflow-hidden"
                  role="progressbar"
                  aria-valuenow={metrics.occupancyRate}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label="Tỷ lệ lấp đầy suất trải nghiệm"
                >
                  <div
                    className="h-full rounded-full bg-gold-bright transition-[width] duration-500"
                    style={{
                      width: `${Math.max(0, Math.min(100, metrics.occupancyRate))}%`,
                    }}
                  />
                </div>
                <p className="text-[11px] text-white/80 tabular-nums">
                  {metrics.totalSeatsBooked}/{metrics.totalSeatsCapacity} chỗ đã đặt ·{' '}
                  {metrics.reviewCount} đánh giá
                </p>
              </div>
            </div>

            {/* Bottom Action */}
            <div className="pt-4 border-t border-white/10">
              <button
                type="button"
                onClick={() => onNavigate(`/providers/${currentProvider.id}`)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 min-h-10 py-2 rounded-xl border border-white/15 bg-white/6 hover:bg-white/12 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <span>Trang xưởng công khai</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-gold-bright" aria-hidden="true" />
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile/Tablet Dark Compact Studio Bar + Scrollable Tabs (< lg) */}
        <div className="lg:hidden w-full rounded-2xl bg-sidebar text-white border border-white/10 overflow-hidden">
          <div
            className="h-1 bg-gradient-to-r from-moss via-gold-bright/70 to-transparent"
            aria-hidden="true"
          />
          <div className="p-4 sm:p-5 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <LotusLogoIcon className="w-9 h-7 text-gold-bright shrink-0" />
                <div className="min-w-0">
                  <p className="text-[11px] font-bold tracking-wider uppercase text-gold-bright/90">
                    Nghề {currentProvider.craft}
                  </p>
                  <p className="font-display font-bold text-lg text-white leading-tight truncate">
                    {currentProvider.name}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {statusPill}
                <button
                  type="button"
                  onClick={() => onNavigate(`/providers/${currentProvider.id}`)}
                  className="inline-flex items-center gap-1 px-3 min-h-9 rounded-xl border border-white/15 bg-white/8 hover:bg-white/15 text-[11px] font-semibold text-white cursor-pointer"
                >
                  <span>Trang xưởng</span>
                  <ArrowUpRight className="w-3 h-3 text-gold-bright" aria-hidden="true" />
                </button>
              </div>
            </div>

            <HorizontalScrollArea
              role="tablist"
              ariaLabel="Chức năng quản lý làng nghề"
              tone="dark"
              variant="strip"
              wheelToHorizontal
              contentClassName="flex items-center gap-1.5 pb-0.5"
            >
              {tabs.map((t, idx) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    ref={(el) => {
                      mobileTabRefs.current[idx] = el;
                    }}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    aria-current={active ? 'page' : undefined}
                    tabIndex={active ? 0 : -1}
                    onKeyDown={(e) => handleTabKeyDown(e, idx, 'mobile')}
                    onClick={() => selectTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 min-h-10 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-white/10 text-white border border-white/10'
                        : 'bg-white/5 text-white/85 hover:text-white hover:bg-sidebar-hover border border-transparent'
                    }`}
                  >
                    <Icon
                      className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-gold-bright' : 'text-white/75'}`}
                      aria-hidden="true"
                    />
                    <span>{t.shortLabel}</span>
                    {typeof t.badge === 'number' && t.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] tabular-nums ${
                          active ? 'bg-white/15 text-white' : 'bg-white/10 text-gold-bright/80'
                        }`}
                      >
                        {t.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </HorizontalScrollArea>
          </div>
        </div>

        {/* Main Clean Ivory Workspace Canvas */}
        <div className="flex-1 min-w-0 w-full space-y-6">
          {/* Clean Workspace Top Header */}
          <div className="rounded-2xl border border-border bg-surface px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] text-moss uppercase">
                <Store className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Không gian làm việc xưởng</span>
              </div>
              <h1 className="mt-0.5 font-display font-bold text-2xl sm:text-3xl text-ink truncate">
                {activeTab === 'overview' ? 'Tổng quan' : activeTabMeta.label}
              </h1>
              <p className="mt-0.5 text-xs text-ink-muted">{TAB_DESCRIPTIONS[activeTab]}</p>
              <p className="mt-1 text-[11px] text-ink-muted truncate">
                {currentProvider.address} · Chiết khấu nền tảng{' '}
                <strong className="font-mono text-ink">{currentProvider.commissionRate}%</strong>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => selectTab('bookings')}
                className="inline-flex items-center gap-1.5 px-4 min-h-10 py-2 rounded-xl bg-moss hover:bg-moss-hover text-white text-xs font-semibold transition-colors cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Quét QR Check-in</span>
              </button>
              <button
                type="button"
                onClick={() => selectTab('tours')}
                className="inline-flex items-center gap-1.5 px-4 min-h-10 py-2 rounded-xl border border-border bg-surface hover:border-moss hover:text-moss text-ink text-xs font-semibold transition-colors cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5" aria-hidden="true" />
                <span>+ Tour &amp; Lịch suất</span>
              </button>
            </div>
          </div>

          {currentProvider.verificationStatus !== 'approved' && (
            <div
              role="alert"
              className="rounded-2xl border border-warning-border bg-warning-soft p-4 flex items-start gap-3 text-xs text-warning-strong shadow-[var(--shadow-soft)]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <p className="font-bold">
                  Hồ sơ xưởng đang ở trạng thái:{' '}
                  {currentProvider.verificationStatus === 'pending'
                    ? 'Đang chờ phê duyệt'
                    : currentProvider.verificationStatus === 'rejected'
                      ? 'Cần bổ sung hồ sơ'
                      : currentProvider.verificationStatus}
                </p>
                <p className="mt-0.5 text-ink-body">
                  Hồ sơ làng nghề cần được Super Admin phê duyệt trước khi tạo tour, mở lịch suất và
                  đón khách đặt chỗ công khai.
                </p>
              </div>
            </div>
          )}

          {showAttentionBanner && (
            <div
              role="region"
              aria-label="Việc cần chú ý"
              className="rounded-2xl border border-border bg-cream p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
              <div className="flex items-start gap-3 min-w-0">
                <span
                  className="w-9 h-9 rounded-xl bg-surface border border-border text-accent inline-flex items-center justify-center shrink-0"
                  aria-hidden="true"
                >
                  <AlertTriangle className="w-4 h-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-xs font-bold text-ink">Cần bạn xử lý ngay</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-2">
                    {actionableBookingsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => selectTab('bookings')}
                        className="inline-flex items-center gap-1.5 px-3 min-h-9 py-1 rounded-full bg-surface border border-border hover:border-accent text-[11px] font-semibold text-ink transition-colors cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                        <span>{actionableBookingsCount} đơn cần check-in / đóng dấu</span>
                      </button>
                    )}
                    {unrepliedReviewsCount > 0 && (
                      <button
                        type="button"
                        onClick={() => selectTab('reviews')}
                        className="inline-flex items-center gap-1.5 px-3 min-h-9 py-1 rounded-full bg-surface border border-border hover:border-accent text-[11px] font-semibold text-ink transition-colors cursor-pointer"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                        <span>{unrepliedReviewsCount} đánh giá chưa phản hồi</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={dismissAttention}
                aria-label="Ẩn nhắc việc cần chú ý trong phiên này"
                className="self-start sm:self-center w-9 h-9 rounded-xl inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface border border-transparent hover:border-border shrink-0 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          )}

          <div key={activeTab} className="page-enter">
            <Suspense fallback={<SkeletonState variant="page" count={3} />}>
              {activeTab === 'overview' && (
                <ProviderOverviewTab
                  provider={currentProvider}
                  metrics={metrics}
                  bookings={providerBookings}
                  onGoBookings={() => selectTab('bookings')}
                />
              )}
              {activeTab === 'bookings' && (
                <ProviderBookingsTab
                  bookings={providerBookings}
                  tours={providerTours}
                  slots={providerSlots}
                  nowDate={nowDate}
                />
              )}
              {activeTab === 'tours' && (
                <ProviderToursTab tours={providerTours} slots={providerSlots} />
              )}
              {activeTab === 'statement' && (
                <ProviderStatementTab provider={currentProvider} metrics={metrics} />
              )}
              {activeTab === 'reviews' && (
                <ProviderReviewsTab reviews={providerReviews} tours={providerTours} />
              )}
            </Suspense>
          </div>
        </div>
      </div>
    </div>
  );
}
