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
import { HeritageStampSeal } from '../components/HeritageVisuals';
import { ProviderOverviewTab } from '../components/provider/ProviderOverviewTab';
import { ProviderBookingsTab } from '../components/provider/ProviderBookingsTab';
import { ProviderToursTab } from '../components/provider/ProviderToursTab';
import { ProviderStatementTab } from '../components/provider/ProviderStatementTab';
import { ProviderReviewsTab } from '../components/provider/ProviderReviewsTab';

type ProviderTab = 'overview' | 'bookings' | 'tours' | 'statement' | 'reviews';

export function ProviderDashboardPage({
  onNavigate,
}: {
  onNavigate: (to: string) => void;
}) {
  const { data, currentUser, currentProvider, refreshAll } = useApp();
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
    icon: React.ComponentType<{ className?: string }>;
    badge?: number;
  }> = [
    { id: 'overview', label: 'Tổng quan xưởng', icon: LayoutDashboard },
    {
      id: 'bookings',
      label: 'Đơn đặt & Check-in QR',
      icon: QrCode,
      badge: actionableBookingsCount,
    },
    {
      id: 'tours',
      label: 'Tour & Lịch suất',
      icon: Calendar,
      badge: providerTours.length,
    },
    { id: 'statement', label: 'Sao kê đối soát', icon: FileSpreadsheet },
    {
      id: 'reviews',
      label: 'Đánh giá khách',
      icon: MessageSquare,
      badge: unrepliedReviewsCount,
    },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      {/* Studio Banner Header */}
      <div className="rounded-3xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-card)]">
        <div className="h-2.5 bg-gradient-to-r from-night via-accent to-[#D49B35]" aria-hidden="true" />
        <div className="p-6 sm:p-7 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="flex items-center gap-4 min-w-0">
            <div className="hidden sm:block">
              <HeritageStampSeal
                title={currentProvider.stampTitle}
                location={currentProvider.craft}
                size="sm"
              />
            </div>
            <div className="min-w-0">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] text-accent uppercase">
                <Store className="w-3.5 h-3.5" />
                <span>Không gian vận hành Làng nghề · Nghề {currentProvider.craft}</span>
              </div>
              <h1 className="mt-1 font-display font-bold text-2xl sm:text-3xl text-ink truncate">
                {currentProvider.name}
              </h1>
              <p className="mt-1 text-xs sm:text-sm text-ink-muted">
                {currentProvider.artisanName} · {currentProvider.address} · Chiết khấu nền tảng{' '}
                <strong className="font-mono text-ink">{currentProvider.commissionRate}%</strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <span
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold ${
                currentProvider.verificationStatus === 'approved'
                  ? 'bg-success-soft text-success-strong border border-success-border'
                  : currentProvider.verificationStatus === 'pending'
                    ? 'bg-warning-soft text-warning-strong border border-warning-border'
                    : 'bg-danger-soft text-danger border border-danger-border'
              }`}
            >
              {currentProvider.verificationStatus === 'approved' && (
                <CheckCircle2 className="w-3.5 h-3.5" />
              )}
              {currentProvider.verificationStatus === 'approved'
                ? 'Hồ sơ đã xác minh'
                : currentProvider.verificationStatus === 'pending'
                  ? 'Chờ Hội đồng duyệt'
                  : 'Hồ sơ bị từ chối'}
            </span>
            <button
              type="button"
              onClick={() => onNavigate(`/providers/${currentProvider.id}`)}
              className="inline-flex items-center gap-1.5 px-4 min-h-10 py-2 rounded-xl border border-border bg-canvas hover:border-accent text-xs font-semibold text-ink transition-colors cursor-pointer"
            >
              <span>Trang xưởng công khai</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-accent" />
            </button>
          </div>
        </div>
      </div>

      {currentProvider.verificationStatus !== 'approved' && (
        <div className="rounded-2xl border border-warning-border bg-warning-soft p-4 flex items-start gap-3 text-xs text-warning-strong">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-bold">
              Hồ sơ xưởng đang ở trạng thái: {currentProvider.verificationStatus}.
            </p>
            <p className="mt-0.5 text-ink-body">
              Bạn vẫn có thể thiết kế nội dung trải nghiệm nháp và chuẩn bị lịch suất, nhưng cần
              Content Manager hoặc Super Admin phê duyệt hồ sơ trước khi phát hành công khai.
            </p>
          </div>
        </div>
      )}

      {/* Segmented Studio Tab Bar */}
      <div
        role="tablist"
        aria-label="Chức năng quản lý làng nghề"
        className="flex flex-wrap gap-1.5 p-1.5 rounded-2xl bg-surface border border-border-warm shadow-[var(--shadow-soft)]"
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
              onClick={() => {
                setActiveTab(t.id);
                refreshAll();
              }}
              className={`inline-flex items-center gap-2 px-4 min-h-11 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
                active
                  ? 'bg-accent text-white shadow-xs'
                  : 'text-ink-muted hover:text-ink hover:bg-surface-muted/70'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{t.label}</span>
              {typeof t.badge === 'number' && t.badge > 0 && (
                <span
                  className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] tabular-nums ${
                    active ? 'bg-white/25 text-white' : 'bg-accent-soft text-accent'
                  }`}
                >
                  {t.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>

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
  );
}
