import React from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Clock,
  QrCode,
  ShoppingBag,
  Star,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type { Booking, Provider } from '../../types/domain';
import { formatVND, type ProviderDashboardMetrics } from '../../utils/business';
import { BOOKING_STATUS_META, computeProviderCashflow } from '../../utils/workflow';
import { ScrollableArea, StatusBadge, type BadgeTone } from '../ui/DesignSystem';

const STATUS_BADGE_TONE: Record<Booking['status'], BadgeTone> = {
  pending: 'warning',
  confirmed: 'moss',
  checked_in: 'info',
  completed: 'success',
  cancelled: 'neutral',
  expired: 'danger',
  no_show: 'neutral',
  refunded: 'info',
};

function SmoothRevenueSvgChart({
  series,
}: {
  series: ProviderDashboardMetrics['monthlySeries'];
}) {
  const width = 560;
  const height = 210;
  const padLeft = 48;
  const padRight = 24;
  const padTop = 24;
  const padBottom = 34;
  const chartW = width - padLeft - padRight;
  const chartH = height - padTop - padBottom;

  const maxVal = Math.max(1, ...series.map((s) => s.gross));
  const yTicks = [0, 0.25, 0.5, 0.75, 1];

  const points = series.map((pt, idx) => {
    const x =
      series.length === 1
        ? padLeft + chartW / 2
        : padLeft + (idx / (series.length - 1)) * chartW;
    const y = padTop + chartH - (pt.gross / maxVal) * chartH;
    return { ...pt, x, y };
  });

  // Smooth cubic bezier path
  const linePath = points.reduce((acc, pt, i) => {
    if (i === 0) return `M ${pt.x} ${pt.y}`;
    const prev = points[i - 1];
    const cx = (prev.x + pt.x) / 2;
    return `${acc} C ${cx} ${prev.y}, ${cx} ${pt.y}, ${pt.x} ${pt.y}`;
  }, '');

  const areaPath =
    points.length >= 2
      ? `${linePath} L ${points[points.length - 1].x} ${padTop + chartH} L ${points[0].x} ${padTop + chartH} Z`
      : '';

  return (
    <div className="w-full overflow-x-auto heritage-scroll heritage-scroll-x">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-52 min-w-[300px]"
        role="img"
        aria-label="Biểu đồ xu hướng doanh thu theo tháng"
      >
        <defs>
          <linearGradient id="dssRevArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-accent)" stopOpacity="0.22" />
            <stop offset="100%" stopColor="var(--color-accent)" stopOpacity="0.01" />
          </linearGradient>
        </defs>

        {/* Horizontal gridlines & Y labels */}
        {yTicks.map((t) => {
          const y = padTop + chartH - t * chartH;
          const valK = Math.round((maxVal * t) / 1000);
          return (
            <g key={t}>
              <line
                x1={padLeft}
                x2={width - padRight}
                y1={y}
                y2={y}
                stroke="var(--color-border-warm)"
                strokeDasharray={t === 0 ? undefined : '4 4'}
              />
              <text
                x={padLeft - 8}
                y={y + 4}
                textAnchor="end"
                fill="var(--color-ink-muted)"
                fontSize="10"
                fontFamily="var(--font-mono)"
              >
                {valK === 0 ? '0' : `${valK}k`}
              </text>
            </g>
          );
        })}

        {/* Area fill */}
        {areaPath && <path d={areaPath} fill="url(#dssRevArea)" />}

        {/* Smooth trend line */}
        {points.length >= 2 && (
          <path
            d={linePath}
            fill="none"
            stroke="var(--color-accent)"
            strokeWidth="2.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {/* Single-point subtle stem */}
        {points.length === 1 && (
          <line
            x1={points[0].x}
            x2={points[0].x}
            y1={points[0].y}
            y2={padTop + chartH}
            stroke="var(--color-accent)"
            strokeWidth="2"
            strokeDasharray="4 4"
            opacity="0.5"
          />
        )}

        {/* Data dots & labels */}
        {points.map((pt) => (
          <g key={pt.label}>
            <title>
              {pt.label}: {formatVND(pt.gross)} ({pt.bookings} đơn)
            </title>
            <circle
              cx={pt.x}
              cy={pt.y}
              r="5.5"
              fill="var(--color-surface)"
              stroke="var(--color-accent)"
              strokeWidth="2.5"
            />
            <text
              x={pt.x}
              y={pt.y - 11}
              textAnchor="middle"
              fill="var(--color-ink)"
              fontSize="10"
              fontWeight="600"
              fontFamily="var(--font-mono)"
            >
              {Math.round(pt.gross / 1000)}k
            </text>
            <text
              x={pt.x}
              y={height - 10}
              textAnchor="middle"
              fill="var(--color-ink-muted)"
              fontSize="11"
              fontWeight="600"
            >
              {pt.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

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
  const totalNet = cashflow.escrowNet + cashflow.releasableNet;
  const releasablePct =
    totalNet > 0 ? Math.round((cashflow.releasableNet / totalNet) * 100) : 0;

  return (
    <div className="space-y-6">
      {/* Real KPI Cards — NO fake views per docs/UI_GAPS.md (G-07) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Đơn đặt</span>
            <span className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
              <ShoppingBag className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3 font-mono font-bold text-2xl text-ink tabular-nums">
            {bookings.length}
          </p>
          <p className="mt-1.5 text-xs text-ink-muted tabular-nums text-pretty">
            <span className="whitespace-nowrap">Chờ TT: {metrics.pendingPaymentCount}</span> ·{' '}
            <span className="whitespace-nowrap">Đã xác nhận: {metrics.confirmedCount}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Doanh thu</span>
            <span className="w-8 h-8 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3 font-mono font-bold text-2xl text-ink tabular-nums whitespace-nowrap">
            {formatVND(metrics.grossRevenue)}
          </p>
          <p className="mt-1.5 text-xs font-medium text-success-strong tabular-nums text-pretty">
            Thực nhận ({100 - provider.commissionRate}%):{' '}
            <span className="whitespace-nowrap">{formatVND(metrics.netPayout)}</span>
          </p>
        </div>

        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Đánh giá TB</span>
            <span className="w-8 h-8 rounded-xl bg-gold-soft text-gold flex items-center justify-center">
              <Star className="w-4 h-4 fill-current" />
            </span>
          </div>
          <p className="mt-3 font-mono font-bold text-2xl text-ink tabular-nums whitespace-nowrap">
            {metrics.avgRating || '—'} / 5.0
          </p>
          <p className="mt-1.5 text-xs text-ink-muted tabular-nums text-pretty">
            {metrics.reviewCount} đánh giá từ khách{' '}
            <span className="whitespace-nowrap">đã tham gia</span>
          </p>
        </div>

        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between text-xs font-semibold text-ink-muted">
            <span>Hoàn thành / Check-in</span>
            <span className="w-8 h-8 rounded-xl bg-moss-soft text-moss flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-3 font-mono font-bold text-2xl text-ink tabular-nums whitespace-nowrap">
            {metrics.completedCount} / {metrics.checkedInCount}
          </p>
          <p className="mt-1.5 text-xs text-ink-muted tabular-nums text-pretty">
            Lấp đầy suất:{' '}
            <span className="whitespace-nowrap">
              {metrics.occupancyRate}% ({metrics.totalSeatsBooked}/{metrics.totalSeatsCapacity})
            </span>
          </p>
        </div>
      </div>

      {/* Smooth SVG Revenue Trend Chart + Escrow vs Releasable */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 rounded-2xl border border-border-warm bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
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
            <SmoothRevenueSvgChart series={metrics.monthlySeries} />
          )}
        </div>

        <div className="xl:col-span-5 rounded-2xl border border-border-warm bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)] flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div>
              <h2 className="font-display font-bold text-lg text-ink flex items-center gap-2">
                <Clock className="w-4 h-4 text-moss" />
                <span>Dòng tiền ký quỹ &amp; Giải ngân</span>
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Tiền vé chuyển từ ký quỹ sang khả dụng ngay khi khách check-in QR tại xưởng.
              </p>
            </div>

            {totalNet > 0 && (
              <div className="h-2.5 rounded-full bg-warning-soft overflow-hidden flex border border-border-warm">
                <div
                  className="h-full bg-moss transition-all duration-500"
                  style={{ width: `${releasablePct}%` }}
                />
              </div>
            )}

            <div className="space-y-2.5 text-sm">
              <div className="p-3.5 rounded-xl bg-warning-soft/65 border border-warning-border">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-semibold text-warning-strong">
                    Đang ký quỹ (Chờ khách check-in)
                  </span>
                  <span className="font-mono text-ink-muted shrink-0 tabular-nums">
                    {cashflow.escrowCount} đơn
                  </span>
                </div>
                <p className="mt-1 font-mono font-bold text-lg text-ink tabular-nums">
                  {formatVND(cashflow.escrowNet)}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-moss-soft/75 border border-moss-border">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="font-semibold text-moss">
                    Đủ điều kiện giải ngân (Sau phí {provider.commissionRate}%)
                  </span>
                  <span className="font-mono text-ink-muted shrink-0 tabular-nums">
                    {cashflow.releasableCount} đơn
                  </span>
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
            className="w-full h-11 rounded-xl bg-moss hover:bg-moss-hover text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-2xs transition-colors cursor-pointer"
          >
            <QrCode className="w-4 h-4" />
            <span>Mở bàn Quét QR Check-in</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Recent Bookings */}
      <div className="rounded-2xl border border-border-warm bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)]">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display font-bold text-lg text-ink">
            Đơn đặt gần đây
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
          <ScrollableArea
            maxHeightClass="max-h-[340px]"
            tone="surface"
            ariaLabel="Danh sách đơn đặt gần đây"
            showScrollTop={false}
          >
            <div className="divide-y divide-border-warm/70">
              {bookings.slice(0, 20).map((b) => (
                <div
                  key={b.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-cream border border-border-warm font-mono text-xs font-bold text-ink">
                      {b.code}
                    </span>
                    <span className="font-medium text-ink-body truncate">{b.visitorName}</span>
                    <span className="text-xs text-ink-muted tabular-nums">({b.guests} khách)</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold text-ink tabular-nums">
                      {formatVND(b.totalAmount)}
                    </span>
                    <StatusBadge tone={STATUS_BADGE_TONE[b.status] || 'neutral'}>
                      {BOOKING_STATUS_META[b.status]?.label || b.status}
                    </StatusBadge>
                  </div>
                </div>
              ))}
            </div>
          </ScrollableArea>
        )}
      </div>
    </div>
  );
}
