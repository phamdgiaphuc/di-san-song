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
        <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5">
          <div className="flex items-center justify-between text-xs text-[#6C5E52]">
            <span>Doanh thu gộp</span>
            <Wallet className="w-4 h-4 text-[#AD421E]" />
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-[#2C221A] tabular-nums">
            {formatVND(metrics.grossRevenue)}
          </p>
          <p className="mt-1 text-xs text-[#166534]">
            Thực nhận ({100 - provider.commissionRate}%): {formatVND(metrics.netPayout)}
          </p>
        </div>

        <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5">
          <div className="flex items-center justify-between text-xs text-[#6C5E52]">
            <span>Tỷ lệ lấp đầy suất</span>
            <Users className="w-4 h-4 text-[#AD421E]" />
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-[#2C221A] tabular-nums">
            {metrics.occupancyRate}%
          </p>
          <p className="mt-1 text-xs text-[#6C5E52]">
            {metrics.totalSeatsBooked}/{metrics.totalSeatsCapacity} chỗ đã đặt
          </p>
        </div>

        <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5">
          <div className="flex items-center justify-between text-xs text-[#6C5E52]">
            <span>Chờ check-in / Hoàn tất</span>
            <CheckCircle2 className="w-4 h-4 text-[#AD421E]" />
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-[#2C221A] tabular-nums">
            {metrics.confirmedCount} / {metrics.completedCount}
          </p>
          <p className="mt-1 text-xs text-[#6C5E52]">
            Đang giữ chỗ 15p: {metrics.pendingPaymentCount} đơn
          </p>
        </div>

        <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5">
          <div className="flex items-center justify-between text-xs text-[#6C5E52]">
            <span>Đánh giá khách hàng</span>
            <Star className="w-4 h-4 fill-[#C97B2B] text-[#C97B2B]" />
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-[#2C221A] tabular-nums">
            {metrics.avgRating || '—'} / 5.0
          </p>
          <p className="mt-1 text-xs text-[#6C5E52]">{metrics.reviewCount} lượt đánh giá</p>
        </div>
      </div>

      {/* Escrow vs Releasable + Monthly Series from real bookings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-5 rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 space-y-4">
          <h2 className="font-display font-bold text-lg text-[#2C221A] flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#AD421E]" />
            <span>Dòng tiền ký quỹ & Giải ngân</span>
          </h2>
          <div className="space-y-3 text-sm">
            <div className="p-3.5 rounded-lg bg-[#FEF3C7]/60 border border-[#FCD34D]">
              <p className="text-xs text-[#92400E]">Đang giữ ký quỹ (Đã thanh toán, chờ check-in)</p>
              <p className="mt-1 font-mono font-bold text-lg text-[#2C221A]">
                {formatVND(cashflow.escrowNet)}
              </p>
              <p className="text-[11px] text-[#6C5E52]">{cashflow.escrowCount} đơn confirmed</p>
            </div>
            <div className="p-3.5 rounded-lg bg-[#DCFCE7]/60 border border-[#86EFAC]">
              <p className="text-xs text-[#166534]">Đủ điều kiện giải ngân (Đã check-in / Hoàn tất)</p>
              <p className="mt-1 font-mono font-bold text-lg text-[#166534]">
                {formatVND(cashflow.releasableNet)}
              </p>
              <p className="text-[11px] text-[#6C5E52]">
                {cashflow.releasableCount} đơn sau trừ phí {provider.commissionRate}%
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onGoBookings}
            className="w-full h-10 rounded-lg bg-[#AD421E] hover:bg-[#913415] text-white text-xs font-medium cursor-pointer"
          >
            Mở màn hình Quét QR Check-in
          </button>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5">
          <h2 className="font-display font-bold text-lg text-[#2C221A] flex items-center gap-2 mb-4">
            <TrendingUp className="w-4 h-4 text-[#AD421E]" />
            <span>Biểu đồ doanh thu thực tế theo tháng</span>
          </h2>
          {metrics.monthlySeries.length === 0 ? (
            <p className="text-sm text-[#6C5E52] py-8 text-center">
              Chưa có đơn thanh toán nào được ghi nhận trong hệ thống.
            </p>
          ) : (
            <div className="flex items-end gap-4 h-44 pt-4">
              {metrics.monthlySeries.map((pt) => {
                const heightPct = Math.max(8, Math.round((pt.gross / maxGross) * 100));
                return (
                  <div key={pt.label} className="flex-1 flex flex-col items-center gap-1.5 h-full justify-end">
                    <span className="font-mono text-[10px] text-[#6C5E52]">
                      {Math.round(pt.gross / 1000)}k
                    </span>
                    <div
                      className="w-full max-w-[44px] rounded-t-md bg-[#AD421E] transition-all"
                      style={{ height: `${heightPct}%` }}
                      title={`${pt.label}: ${formatVND(pt.gross)} (${pt.bookings} đơn)`}
                    />
                    <span className="text-xs font-medium text-[#2C221A]">{pt.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Recent Bookings */}
      <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5">
        <h2 className="font-display font-bold text-lg text-[#2C221A] mb-3">
          Đơn đặt gần đây
        </h2>
        <div className="divide-y divide-[#EFE6D6]">
          {bookings.slice(0, 5).map((b) => (
            <div key={b.id} className="py-3 flex flex-wrap items-center justify-between gap-2 text-sm">
              <div>
                <span className="font-mono font-semibold text-[#2C221A] mr-2">{b.code}</span>
                <span className="text-[#4A3E34]">{b.visitorName}</span>
                <span className="text-xs text-[#6C5E52] ml-2">({b.guests} khách)</span>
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
