import React, { useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  FileSpreadsheet,
  LayoutDashboard,
  MessageSquare,
  QrCode,
  Store,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { computeProviderDashboardMetrics } from '../utils/business';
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

  const tabs: Array<{ id: ProviderTab; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
    { id: 'bookings', label: 'Đơn đặt & Check-in QR', icon: QrCode },
    { id: 'tours', label: 'Tour & Khung giờ', icon: Calendar },
    { id: 'statement', label: 'Sao kê đối soát', icon: FileSpreadsheet },
    { id: 'reviews', label: 'Đánh giá', icon: MessageSquare },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6">
      {/* Header */}
      <div className="rounded-2xl border border-[#E4DAC9] bg-[#FFFDF8] p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-semibold text-[#AD421E] uppercase">
            <Store className="w-4 h-4" />
            <span>Bảng điều khiển Làng nghề (Provider)</span>
          </div>
          <h1 className="mt-1.5 font-display font-bold text-2xl sm:text-3xl text-[#2C221A]">
            {currentProvider.name}
          </h1>
          <p className="mt-1 text-xs text-[#6C5E52]">
            {currentProvider.artisanName} · {currentProvider.address}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span
            className={`px-3 py-1 rounded-full text-xs font-semibold ${
              currentProvider.verificationStatus === 'approved'
                ? 'bg-[#DCFCE7] text-[#166534]'
                : currentProvider.verificationStatus === 'pending'
                  ? 'bg-[#FEF3C7] text-[#B45309]'
                  : 'bg-[#FEE2E2] text-[#991B1B]'
            }`}
          >
            {currentProvider.verificationStatus === 'approved'
              ? 'Hồ sơ đã duyệt'
              : currentProvider.verificationStatus === 'pending'
                ? 'Hồ sơ chờ Admin duyệt'
                : 'Hồ sơ bị từ chối'}
          </span>
          <button
            type="button"
            onClick={() => onNavigate(`/providers/${currentProvider.id}`)}
            className="px-3.5 py-1.5 rounded-lg border border-[#DDD1BE] bg-[#FBF7EE] text-xs font-medium text-[#2C221A] cursor-pointer"
          >
            Xem trang công khai
          </button>
        </div>
      </div>

      {currentProvider.verificationStatus !== 'approved' && (
        <div className="rounded-xl border border-[#FCD34D] bg-[#FFFBEB] p-4 flex items-start gap-3 text-xs text-[#92400E]">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">
              Hồ sơ làng nghề đang ở trạng thái: {currentProvider.verificationStatus}.
            </p>
            <p className="mt-0.5">
              Bạn vẫn có thể soạn tour nháp, nhưng cần Content Manager hoặc Super Admin duyệt hồ sơ
              trước khi gửi duyệt xuất bản tour lên trang công khai.
            </p>
          </div>
        </div>
      )}

      {/* Tab Navigation */}
      <div className="flex flex-wrap gap-2 border-b border-[#E4DAC9] pb-3">
        {tabs.map((t) => {
          const Icon = t.icon;
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setActiveTab(t.id);
                refreshAll();
              }}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                active
                  ? 'bg-[#AD421E] text-[#FFFDF8]'
                  : 'bg-[#FFFDF8] border border-[#E4DAC9] text-[#6C5E52] hover:text-[#2C221A]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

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
  );
}
