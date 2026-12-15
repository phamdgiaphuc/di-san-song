import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  QrCode,
  Star,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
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
  const totalNet = cashflow.escrowNet + cashflow.releasableNet;
  const releasablePct =
    totalNet > 0 ? Math.round((cashflow.releasableNet / totalNet) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Doanh thu gộp</span>
            <span className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3 font-mono font-bold text-2xl text-ink tabular-nums">
            {formatVND(metrics.grossRevenue)}
          </p>
          <p className="mt-1.5 text-xs font-medium text-success-strong">
            Thực nhận ({100 - provider.commissionRate}%): {formatVND(metrics.netPayout)}
          </p>
        </div>

        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Tỷ lệ lấp đầy suất</span>
            <span className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3 font-mono font-bold text-2xl text-ink tabular-nums">
            {metrics.occupancyRate}%
          </p>
          <p className="mt-1.5 text-xs text-ink-muted">
            {metrics.totalSeatsBooked}/{metrics.totalSeatsCapacity} chỗ đã có khách
          </p>
        </div>

        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Chờ check-in / Hoàn tất</span>
            <span className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3 font-mono font-bold text-2xl text-ink tabular-nums">
            {metrics.confirmedCount} / {metrics.completedCount}
          </p>
          <p className="mt-1.5 text-xs text-ink-muted">
            Đang giữ chỗ 15p: {metrics.pendingPaymentCount} đơn
          </p>
        </div>

        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Đánh giá trải nghiệm</span>
            <span className="w-8 h-8 rounded-xl bg-gold-soft text-gold flex items-center justify-center">
              <Star className="w-4 h-4 fill-current" />
            </span>
          </div>
          <p className="mt-3 font-mono font-bold text-2xl text-ink tabular-nums">
            {metrics.avgRating || '—'} / 5.0
          </p>
          <p className="mt-1.5 text-xs text-ink-muted">
            {metrics.reviewCount} đánh giá từ khách đã tham gia
          </p>
        </div>
      </div>

      {/* Escrow vs Releasable + Monthly Revenue Chart */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-2xl border border-border-warm bg-surface p-6 shadow-[var(--shadow-soft)] flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div>
              <h2 className="font-display font-bold text-lg text-ink flex items-center gap-2">
                <Clock className="w-4 h-4 text-accent" />
                <span>Dòng tiền ký quỹ &amp; Giải ngân</span>
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Tiền vé chuyển từ ký quỹ sang khả dụng ngay khi khách check-in QR tại xưởng.
              </p>
            </div>

            {totalNet > 0 && (
              <div className="h-2 rounded-full bg-warning-soft overflow-hidden flex">
                <div
                  className="h-full bg-success transition-all duration-500"
                  style={{ width: `${releasablePct}%` }}
                />
              </div>
            )}

            <div className="space-y-2.5 text-sm">
              <div className="p-3.5 rounded-xl bg-warning-soft/65 border border-warning-border">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-warning-strong">
                    Đang ký quỹ (Chờ khách check-in)
                  </span>
                  <span className="font-mono text-ink-muted">{cashflow.escrowCount} đơn</span>
                </div>
                <p className="mt-1 font-mono font-bold text-lg text-ink tabular-nums">
                  {formatVND(cashflow.escrowNet)}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-success-soft/75 border border-success-border">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-success-strong">
                    Đủ điều kiện giải ngân (Sau phí {provider.commissionRate}%)
                  </span>
                  <span className="font-mono text-ink-muted">{cashflow.releasableCount} đơn</span>
                </div>
                <p className="mt-1 font-mono font-bold text-lg text-success-strong tabular-nums">
                  {formatVND(cashflow.releasableNet)}
                </p>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onGoBookings}
            className="w-full h-11 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-2xs transition-colors cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
            <span>Mở bàn Quét QR Check-in</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-border-warm bg-surface p-6 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="font-display font-bold text-lg text-ink flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-accent" />
              <span>Doanh thu thực tế theo tháng</span>
            </h2>
            <span className="text-[11px] font-mono text-ink-muted">
              Dữ liệu thực từ đơn đã thanh toán
            </span>
          </div>

          {metrics.monthlySeries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-canvas py-14 px-4 text-center text-sm text-ink-muted">
              Chưa có đơn đã thanh toán nào được ghi nhận cho xưởng.
            </div>
          ) : (
            <div className="flex items-end gap-4 h-48 pt-6 px-2 border-b border-border-warm bg-[repeating-linear-gradient(to_top,transparent,transparent_calc(25%-1px),var(--color-surface-muted)_calc(25%-1px),var(--color-surface-muted)_25%)]">
              {metrics.monthlySeries.map((pt) => {
                const heightPct = Math.max(10, Math.round((pt.gross / maxGross) * 100));
                return (
                  <div
                    key={pt.label}
                    className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end"
                  >
                    <span className="font-mono text-[11px] font-semibold text-ink-body tabular-nums">
                      {Math.round(pt.gross / 1000)}k
                    </span>
                    <div
                      className="w-full max-w-[48px] rounded-t-lg bg-gradient-to-t from-accent to-accent-hover shadow-2xs transition-all hover:brightness-110"
                      style={{ height: `${heightPct}%` }}
                      title={`${pt.label}: ${formatVND(pt.gross)} (${pt.bookings} đơn)`}
                    />
                    <span className="text-xs font-semibold text-ink pt-1">{pt.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Bookings */}
      <div className="rounded-2xl border border-border-warm bg-surface p-6 shadow-[var(--shadow-soft)]">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display font-bold text-lg text-ink">
            Đơn đặt gần đây tại xưởng
          </h2>
          <button
            type="button"
            onClick={onGoBookings}
            className="text-xs font-semibold text-accent hover:underline cursor-pointer"
          >
            Xem tất cả ({bookings.length}) →
          </button>
        </div>

        {bookings.length === 0 ? (
          <p className="text-sm text-ink-muted py-4">Chưa có đơn đặt chỗ nào.</p>
        ) : (
          <div className="divide-y divide-border-warm/70">
            {bookings.slice(0, 5).map((b) => (
              <div
                key={b.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2 py-0.5 rounded-md bg-surface-muted font-mono text-xs font-bold text-ink">
                    {b.code}
                  </span>
                  <span className="font-medium text-ink-body">{b.visitorName}</span>
                  <span className="text-xs text-ink-muted">({b.guests} khách)</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="font-mono font-semibold text-ink tabular-nums">
                    {formatVND(b.totalAmount)}
                  </span>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                      BOOKING_STATUS_META[b.status]?.cls || ''
                    }`}
                  >
                    {BOOKING_STATUS_META[b.status]?.label || b.status}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
