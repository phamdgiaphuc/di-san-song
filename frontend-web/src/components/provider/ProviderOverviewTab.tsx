import React, { useState } from 'react';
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
import { ScrollableArea, StatCard, StatusBadge, type BadgeTone } from '../ui/DesignSystem';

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
  const [activeIdx, setActiveIdx] = useState<number | null>(null);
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

  const activeData = activeIdx !== null ? series[activeIdx] : null;
  const activePoint = activeIdx !== null ? points[activeIdx] : null;

  const handleChartKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (series.length === 0) return;
    let next: number | null = null;
    if (e.key === 'ArrowRight') {
      next = activeIdx === null ? 0 : Math.min(series.length - 1, activeIdx + 1);
    } else if (e.key === 'ArrowLeft') {
      next = activeIdx === null ? series.length - 1 : Math.max(0, activeIdx - 1);
    } else if (e.key === 'Home') {
      next = 0;
    } else if (e.key === 'End') {
      next = series.length - 1;
    }
    if (next === null) return;
    e.preventDefault();
    setActiveIdx(next);
  };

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
    <div className="space-y-3">
      {/* Interactive HUD Bar */}
      <div
        role="status"
        aria-live="polite"
        className="min-h-[44px] rounded-xl border border-border bg-canvas px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]"
      >
        {activeData && activePoint ? (
          <>
            <span className="inline-flex items-center gap-1.5 font-display font-bold text-sm text-accent">
              Tháng {activePoint.label}
            </span>
            <span className="inline-flex items-center gap-1 text-ink-muted">
              Thu gộp:{' '}
              <strong className="font-mono text-ink tabular-nums">
                {formatVND(activeData.gross)}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 text-ink-muted">
              Phí nền tảng:{' '}
              <strong className="font-mono text-danger tabular-nums">
                -{formatVND(Math.max(0, activeData.gross - activeData.net))}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 text-ink-muted">
              Thực nhận:{' '}
              <strong className="font-mono text-success-strong tabular-nums">
                {formatVND(activeData.net)}
              </strong>
            </span>
            <span className="inline-flex items-center gap-1 text-ink-muted">
              Đơn:{' '}
              <strong className="font-mono text-ink tabular-nums">{activeData.bookings}</strong>
            </span>
          </>
        ) : (
          <span className="text-ink-muted">
            Di chuột hoặc dùng phím ← → trên biểu đồ để xem chi tiết từng tháng.
          </span>
        )}
      </div>

      <div
        className="w-full overflow-x-auto heritage-scroll heritage-scroll-x"
        onMouseLeave={() => setActiveIdx(null)}
      >
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-52 min-w-[300px] rounded-xl focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
          role="img"
          tabIndex={0}
          aria-label="Biểu đồ xu hướng doanh thu theo tháng. Dùng phím mũi tên trái phải để xem chi tiết từng tháng."
          onFocus={() =>
            setActiveIdx((prev) => (prev === null ? series.length - 1 : prev))
          }
          onBlur={() => setActiveIdx(null)}
          onKeyDown={handleChartKeyDown}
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
                  stroke="var(--color-border)"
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

          {/* Invisible hover hit zones */}
          {points.map((pt, idx) => {
            const half =
              series.length > 1
                ? chartW / (series.length - 1) / 2
                : chartW / 2;
            const xStart = Math.max(padLeft, pt.x - half);
            const xEnd = Math.min(width - padRight, pt.x + half);
            return (
              <rect
                key={`hit-${pt.label}-${idx}`}
                x={xStart}
                y={padTop}
                width={Math.max(0, xEnd - xStart)}
                height={chartH}
                fill="transparent"
                aria-hidden="true"
                onMouseEnter={() => setActiveIdx(idx)}
              />
            );
          })}

          {/* Crosshair & highlighted halo */}
          {activePoint && (
            <g aria-hidden="true">
              <line
                x1={activePoint.x}
                x2={activePoint.x}
                y1={padTop}
                y2={padTop + chartH}
                stroke="var(--color-accent)"
                strokeWidth="1.5"
                strokeDasharray="4 4"
                opacity="0.65"
              />
              <circle
                cx={activePoint.x}
                cy={activePoint.y}
                r="11"
                fill="var(--color-accent)"
                opacity="0.16"
              />
            </g>
          )}

          {/* Data dots & labels */}
          {points.map((pt, idx) => {
            const isActive = activeIdx === idx;
            return (
              <g key={`${pt.label}-${idx}`} onMouseEnter={() => setActiveIdx(idx)}>
                <title>
                  {pt.label}: {formatVND(pt.gross)} ({pt.bookings} đơn)
                </title>
                <circle
                  cx={pt.x}
                  cy={pt.y}
                  r={isActive ? 7 : 5.5}
                  fill={isActive ? 'var(--color-accent)' : 'var(--color-surface)'}
                  stroke={isActive ? 'var(--color-surface)' : 'var(--color-accent)'}
                  strokeWidth={isActive ? 3 : 2.5}
                />
                <text
                  x={pt.x}
                  y={pt.y - 11}
                  textAnchor="middle"
                  fill={isActive ? 'var(--color-accent)' : 'var(--color-ink)'}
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
                  fill={isActive ? 'var(--color-accent)' : 'var(--color-ink-muted)'}
                  fontSize="11"
                  fontWeight="600"
                >
                  {pt.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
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
        <StatCard
          label="Đơn đặt"
          value={<span className="font-sans font-bold tabular-nums">{bookings.length}</span>}
          tone="crimson"
          icon={<ShoppingBag className="w-4 h-4" />}
          hint={
            <span className="tabular-nums">
              <span className="whitespace-nowrap">Chờ TT: {metrics.pendingPaymentCount}</span> ·{' '}
              <span className="whitespace-nowrap">Đã xác nhận: {metrics.confirmedCount}</span>
            </span>
          }
        />

        <StatCard
          label="Doanh thu"
          value={
            <span className="font-sans font-bold whitespace-nowrap tabular-nums">
              {formatVND(metrics.grossRevenue)}
            </span>
          }
          tone="gold"
          icon={<Wallet className="w-4 h-4" />}
          hint={
            <span className="text-success-strong font-medium tabular-nums">
              Thực nhận ({100 - provider.commissionRate}%):{' '}
              <span className="whitespace-nowrap">{formatVND(metrics.netPayout)}</span>
            </span>
          }
        />

        <StatCard
          label="Đánh giá TB"
          value={
            <span className="font-sans font-bold whitespace-nowrap tabular-nums">
              {metrics.avgRating || '—'} / 5.0
            </span>
          }
          tone="gold"
          icon={<Star className="w-4 h-4 fill-current" />}
          hint={
            <span className="tabular-nums">
              {metrics.reviewCount} đánh giá từ khách{' '}
              <span className="whitespace-nowrap">đã tham gia</span>
            </span>
          }
        />

        <StatCard
          label="Hoàn thành / Check-in"
          value={
            <span className="font-sans font-bold whitespace-nowrap tabular-nums">
              {metrics.completedCount} / {metrics.checkedInCount}
            </span>
          }
          tone="moss"
          icon={<CheckCircle2 className="w-4 h-4" />}
          progress={metrics.occupancyRate}
          hint={
            <span className="tabular-nums">
              Lấp đầy suất:{' '}
              <span className="whitespace-nowrap">
                {metrics.occupancyRate}% ({metrics.totalSeatsBooked}/{metrics.totalSeatsCapacity})
              </span>
            </span>
          }
        />
      </div>

      {/* Smooth SVG Revenue Trend Chart + Escrow vs Releasable */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        <div className="xl:col-span-7 rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)]">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <h2 className="font-display font-bold text-lg text-ink flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-accent" aria-hidden="true" />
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

        <div className="xl:col-span-5 rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)] flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div>
              <h2 className="font-display font-bold text-lg text-ink flex items-center gap-2">
                <Clock className="w-4 h-4 text-moss" aria-hidden="true" />
                <span>Dòng tiền ký quỹ &amp; Giải ngân</span>
              </h2>
              <p className="text-xs text-ink-muted mt-0.5">
                Tiền vé chuyển từ ký quỹ sang khả dụng ngay khi khách check-in QR tại xưởng.
              </p>
            </div>

            {totalNet > 0 && (
              <div
                className="h-2.5 rounded-full bg-warning-soft overflow-hidden flex border border-border"
                role="progressbar"
                aria-valuenow={releasablePct}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label="Tỷ lệ doanh thu đã đủ điều kiện giải ngân"
              >
                <div
                  className="h-full bg-moss transition-[width] duration-500"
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
            className="w-full min-h-11 rounded-xl bg-moss hover:bg-moss-hover text-white text-xs font-semibold inline-flex items-center justify-center gap-2 shadow-2xs transition-colors cursor-pointer"
          >
            <QrCode className="w-4 h-4" aria-hidden="true" />
            <span>Mở bàn Quét QR Check-in</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Recent Bookings */}
      <div className="cv-section-compact rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)]">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div className="flex items-center gap-2">
            <h2 className="font-display font-bold text-lg text-ink">
              Đơn đặt gần đây
            </h2>
            <StatusBadge tone="neutral">{bookings.length} đơn</StatusBadge>
          </div>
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
            <div className="divide-y divide-border/70">
              {bookings.slice(0, 20).map((b) => (
                <div
                  key={b.id}
                  className="py-3 flex flex-wrap items-center justify-between gap-3 text-sm"
                >
                  <div className="flex flex-wrap items-center gap-2 min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-cream border border-border font-mono text-xs font-bold text-ink tabular-nums">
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
