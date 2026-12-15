import React from 'react';
import { CheckCircle2, Clock, Star, TrendingUp, Users, Wallet } from 'lucide-react';
import type { Booking, Provider } from '../../types/domain';
import { formatVND, type ProviderDashboardMetrics } from '../../utils/business';
import { BOOKING_STATUS_META, computeProviderCashflow } from '../../utils/workflow';

export function ProviderOverviewTab({
  provider,
  metrics,
  bookings,
  onGoBookings,
}: {
  provider: Provider;
  metrics: ProviderDashboardMetrics;
  bookings: Booking[];
  onGoBookings: () => void;
}) {
  const cashflow = computeProviderCashflow(bookings, provider.commissionRate);
  const maxGross = Math.max(1, ...metrics.monthlySeries.map((m) => m.gross));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-border-warm bg-surface p-5">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Doanh thu gộp</span>
            <Wallet className="w-4 h-4 text-accent" />
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-ink tabular-nums">
            {formatVND(metrics.grossRevenue)}
          </p>
          <p className="mt-1 text-xs text-success-strong">
            Thực nhận ({100 - provider.commissionRate}%): {formatVND(metrics.netPayout)}
          </p>
        </div>

        <div className="rounded-xl border border-border-warm bg-surface p-5">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Tỷ lệ lấp đầy suất</span>
            <Users className="w-4 h-4 text-accent" />
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-ink tabular-nums">
            {metrics.occupancyRate}%
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {metrics.totalSeatsBooked}/{metrics.totalSeatsCapacity} chỗ đã đặt
          </p>
        </div>

        <div className="rounded-xl border border-border-warm bg-surface p-5">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Chờ check-in / Hoàn tất</span>
            <CheckCircle2 className="w-4 h-4 text-accent" />
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-ink tabular-nums">
            {metrics.confirmedCount} / {metrics.completedCount}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            Đang giữ chỗ 15p: {metrics.pendingPaymentCount} đơn
          </p>
        </div>

        <div className="rounded-xl border border-border-warm bg-surface p-5">
          <div className="flex items-center justify-between text-xs text-ink-muted">
            <span>Đánh giá khách hàng</span>
            <Star className="w-4 h-4 fill-[#C97B2B] text-[#C97B2B]" />
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-ink tabular-nums">
            {metrics.avgRating || '—'} / 5.0
          </p>
          <p className="mt-1 text-xs text-ink-muted">{metrics.reviewCount} lượt đánh giá</p>
        </div>
      </div>

      {/* Escrow vs Releasable + Monthly Series from real bookings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-xl border border-border-warm bg-surface p-5 space-y-4">
          <h2 className="font-display font-bold text-lg text-ink flex items-center gap-2">
            <Clock className="w-4 h-4 text-accent" />
            <span>Dòng tiền ký quỹ & Giải ngân</span>
          </h2>
          <div className="space-y-3 text-sm">
            <div className="p-3.5 rounded-lg bg-warning-soft/60 border border-warning-border">
              <p className="text-xs text-warning">Đang giữ ký quỹ (Đã thanh toán, chờ check-in)</p>
              <p className="mt-1 font-mono font-bold text-lg text-ink">
                {formatVND(cashflow.escrowNet)}
              </p>
              <p className="text-[11px] text-ink-muted">{cashflow.escrowCount} đơn confirmed</p>
            </div>
            <div className="p-3.5 rounded-lg bg-success-soft/60 border border-success-border">
              <p className="text-xs text-success-strong">Đủ điều kiện giải ngân (Đã check-in / Hoàn tất)</p>
              <p className="mt-1 font-mono font-bold text-lg text-success-strong">
                {formatVND(cashflow.releasableNet)}
              </p>
              <p className="text-[11px] text-ink-muted">
                {cashflow.releasableCount} đơn sau trừ phí {provider.commissionRate}%
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onGoBookings}
            className="w-full h-11 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium cursor-pointer"
          >
            Mở màn hình Quét QR Check-in
          </button>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-border-warm bg-surface p-5">
          <h2 className="font-display font-bold text-lg text-ink flex items-center gap-2 mb-4">
            <TrendingUp className="w-4 h-4 text-accent" />
            <span>Biểu đồ doanh thu thực tế theo tháng</span>
          </h2>
          {metrics.monthlySeries.length === 0 ? (
            <p className="text-sm text-ink-muted py-8 text-center">
              Chưa có đơn thanh toán nào được ghi nhận trong hệ thống.
            </p>
          ) : (
            <div className="flex items-end gap-4 h-44 pt-4">
              {metrics.monthlySeries.map((pt) => {
                const heightPct = Math.max(8, Math.round((pt.gross / maxGross) * 100));
                return (
                  <div key={pt.label} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                    <span className="font-mono text-[10px] text-ink-muted">
                      {Math.round(pt.gross / 1000)}k
                    </span>
                    <div
                      className="w-full max-w-[44px] rounded-t-md bg-accent"
                      style={{ height: `${heightPct}%` }}
                      title={`${pt.label}: ${formatVND(pt.gross)} (${pt.bookings} đơn)`}
                    />
                    <span className="text-xs font-medium text-ink">{pt.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Bookings */}
      <div className="rounded-xl border border-border-warm bg-surface p-5">
        <h2 className="font-display font-bold text-lg text-ink mb-3">
          Đơn đặt gần đây
        </h2>
        <div className="divide-y divide-parchment">
          {bookings.slice(0, 5).map((b) => (
            <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                <span className="font-mono font-semibold text-ink mr-2">{b.code}</span>
                <span className="text-[#4A3E34]">{b.visitorName}</span>
                <span className="text-xs text-ink-muted ml-2">({b.guests} khách)</span>
              </div>
              <div className="flex items-center gap-3">
                <span className="font-mono font-medium">{formatVND(b.totalAmount)}</span>
                <span className={`px-2.5 py-0.5 rounded-full text-xs ${BOOKING_STATUS_META[b.status]?.cls || ''}`}>
                  {BOOKING_STATUS_META[b.status]?.label || b.status}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
