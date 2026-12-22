import React, { useState } from 'react';
import {
  AlertTriangle,
  ArrowUpRight,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  LayoutDashboard,
  MessageSquare,
  QrCode,
  Store,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { computeProviderDashboardMetrics } from '../utils/business';
import { LotusLogoIcon } from '../components/HeritageVisuals';
import { ProviderOverviewTab } from '../components/provider/ProviderOverviewTab';
import { ProviderBookingsTab } from '../components/provider/ProviderBookingsTab';
import { ProviderToursTab } from '../components/provider/ProviderToursTab';
import { ProviderStatementTab } from '../components/provider/ProviderStatementTab';
import { ProviderReviewsTab } from '../components/provider/ProviderReviewsTab';
import { HorizontalScrollArea } from '../components/ui/DesignSystem';

type ProviderTab = 'overview' | 'bookings' | 'tours' | 'statement' | 'reviews';

export function ProviderDashboardPage({
  onNavigate,
}: {
  onNavigate: (to: string) => void;
}) {
  const { data, currentUser, currentProvider } = useApp();
  const [activeTab, setActiveTab] = useState<ProviderTab>('overview');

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

  const actionableBookingsCount = providerBookings.filter(
    (b) => b.status === 'confirmed' || b.status === 'checked_in'
  ).length;
  const unrepliedReviewsCount = providerReviews.filter((r) => !r.providerReply).length;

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

  const statusPill =
    currentProvider.verificationStatus === 'approved' ? (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold bg-[#2E6B47]/25 text-[#94D9AD] border border-[#2E6B47]/50">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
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

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="flex flex-col lg:flex-row gap-6 items-start">
        {/* Desktop Dark Vertical Navigation Sidebar (#23272E) — ref-2.png + ref-1.png */}
        <aside
          aria-label="Điều hướng quản lý làng nghề"
          className="hidden lg:flex lg:flex-col w-64 shrink-0 rounded-3xl bg-sidebar text-white shadow-[var(--shadow-lift)] border border-white/10 overflow-hidden lg:sticky lg:top-24"
        >
          <div className="h-1.5 bg-gradient-to-r from-burgundy via-accent to-gold-bright" aria-hidden="true" />
          <div className="p-5 space-y-5 flex-1">
            {/* Brand & Studio Identity */}
            <div className="space-y-3 pb-4 border-b border-white/10">
              <div className="flex items-center gap-2.5">
                <LotusLogoIcon className="w-9 h-7 text-gold-bright shrink-0" />
                <div className="min-w-0">
                  <p className="font-display font-bold text-base text-white leading-tight truncate">
                    Kênh Làng nghề
                  </p>
                  <p className="text-[11px] text-white/60 truncate">Nghề {currentProvider.craft}</p>
                </div>
              </div>
              <div>
                <h2 className="font-display font-bold text-lg text-white leading-snug line-clamp-2">
                  {currentProvider.name}
                </h2>
                <p className="mt-1 text-[11px] text-white/65 truncate">
                  {currentProvider.artisanName} · Phí{' '}
                  <span className="font-mono text-gold-bright">{currentProvider.commissionRate}%</span>
                </p>
              </div>
              <div>{statusPill}</div>
            </div>

            {/* Vertical Tab Navigation */}
            <nav role="tablist" aria-label="Chức năng quản lý làng nghề" className="space-y-1.5">
              {tabs.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(t.id)}
                    className={`w-full flex items-center justify-between gap-2 px-3.5 min-h-11 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                      active
                        ? 'bg-accent text-white shadow-sm'
                        : 'text-white/75 hover:text-white hover:bg-sidebar-hover'
                    }`}
                  >
                    <span className="inline-flex items-center gap-2.5 min-w-0">
                      <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-white' : 'text-gold-bright/85'}`} />
                      <span className="truncate">{t.label}</span>
                    </span>
                    {typeof t.badge === 'number' && t.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] tabular-nums shrink-0 ${
                          active ? 'bg-white/25 text-white' : 'bg-white/12 text-gold-bright'
                        }`}
                      >
                        {t.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Bottom Action */}
            <div className="pt-4 border-t border-white/10">
              <button
                type="button"
                onClick={() => onNavigate(`/providers/${currentProvider.id}`)}
                className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 min-h-10 py-2 rounded-xl border border-white/15 bg-white/6 hover:bg-white/12 text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                <span>Trang xưởng công khai</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-gold-bright" />
              </button>
            </div>
          </div>
        </aside>

        {/* Mobile/Tablet Dark Compact Studio Bar + Scrollable Tabs (< lg) */}
        <div className="lg:hidden w-full rounded-3xl bg-sidebar text-white shadow-[var(--shadow-card)] border border-white/10 overflow-hidden">
          <div className="h-1.5 bg-gradient-to-r from-burgundy via-accent to-gold-bright" aria-hidden="true" />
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
                  <ArrowUpRight className="w-3 h-3 text-gold-bright" />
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
              {tabs.map((t) => {
                const Icon = t.icon;
                const active = activeTab === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTab(t.id)}
                    className={`inline-flex items-center gap-1.5 px-3.5 min-h-10 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      active
                        ? 'bg-accent text-white'
                        : 'bg-white/6 text-white/75 hover:text-white hover:bg-sidebar-hover'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{t.shortLabel}</span>
                    {typeof t.badge === 'number' && t.badge > 0 && (
                      <span
                        className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] tabular-nums ${
                          active ? 'bg-white/25 text-white' : 'bg-white/12 text-gold-bright'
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
          {/* Workspace Header */}
          <div className="rounded-3xl border border-border-warm bg-surface px-5 py-4 sm:px-7 sm:py-5 shadow-[var(--shadow-soft)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] text-moss uppercase">
                <Store className="w-3.5 h-3.5" />
                <span>Dashboard nhà cung cấp</span>
              </div>
              <h1 className="mt-0.5 font-display font-bold text-2xl sm:text-3xl text-ink truncate">
                {activeTab === 'overview' ? 'Tổng quan' : activeTabMeta.label}
              </h1>
              <p className="mt-0.5 text-xs text-ink-muted truncate">
                {currentProvider.address} · Chiết khấu nền tảng{' '}
                <strong className="font-mono text-ink">{currentProvider.commissionRate}%</strong>
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab('bookings')}
                className="inline-flex items-center gap-1.5 px-4 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold shadow-xs transition-colors cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                <span>Quét QR Check-in</span>
              </button>
            </div>
          </div>

          {currentProvider.verificationStatus !== 'approved' && (
            <div
              role="alert"
              className="rounded-2xl border border-warning-border bg-warning-soft p-4 flex items-start gap-3 text-xs text-warning-strong shadow-[var(--shadow-soft)]"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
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

          <div key={activeTab} className="page-enter">
            {activeTab === 'overview' && (
              <ProviderOverviewTab
                provider={currentProvider}
                metrics={metrics}
                bookings={providerBookings}
                onGoBookings={() => setActiveTab('bookings')}
              />
            )}
            {activeTab === 'bookings' && (
              <ProviderBookingsTab
                bookings={providerBookings}
                tours={providerTours}
                slots={providerSlots}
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
          </div>
        </div>
      </div>
    </div>
  );
}
