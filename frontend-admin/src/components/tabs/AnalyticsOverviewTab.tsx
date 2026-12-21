import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  CalendarCheck2,
  CheckCircle2,
  Download,
  Landmark,
  Play,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Star,
  Wallet,
} from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import {
  AlertNotice,
  Button,
  Card,
  DataTable,
  EmptyState,
  ErrorState,
  KpiCard,
  PageHeader,
  Skeleton,
  StatusPill,
} from '../ui';

const CHART_PALETTE = [
  '#4A5D46', // moss
  '#9E2A2B', // crimson
  '#D8A242', // gold-bright
  '#1B4D7A', // info blue
  '#8F6314', // deep gold
  '#6B5C50', // warm stone
];

function formatCompactVND(amount: number): string {
  const n = Math.round(amount || 0);
  if (Math.abs(n) >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1).replace('.0', '')} tỷ`;
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace('.0', '')} tr`;
  if (Math.abs(n) >= 1_000) return `${Math.round(n / 1_000)}k`;
  return `${n}`;
}

interface MonthlyPoint {
  month: string;
  label: string;
  gross: number;
  commission: number;
  net: number;
  bookings: number;
}

/** Smooth responsive SVG Area/Line chart for monthly GMV trend (ref-2.png) */
function MonthlyTrendAreaChart({ data }: { data: MonthlyPoint[] }) {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 640;
  const height = 220;
  const padL = 52;
  const padR = 20;
  const padT = 20;
  const padB = 34;
  const innerW = width - padL - padR;
  const innerH = height - padT - padB;

  const maxVal = Math.max(100_000, ...data.map((d) => d.gross));
  const yMax = Math.ceil(maxVal / 100_000) * 100_000;

  const points = useMemo(() => {
    if (data.length === 0) return [];
    if (data.length === 1) {
      const y = padT + innerH - (data[0].gross / yMax) * innerH;
      return [{ x: padL + innerW / 2, y, d: data[0] }];
    }
    return data.map((d, i) => ({
      x: padL + (i / (data.length - 1)) * innerW,
      y: padT + innerH - (d.gross / yMax) * innerH,
      d,
    }));
  }, [data, innerW, innerH, yMax]);

  const linePath = useMemo(() => {
    if (points.length === 0) return '';
    if (points.length === 1) {
      return `M ${padL} ${points[0].y} L ${width - padR} ${points[0].y}`;
    }
    let path = `M ${points[0].x} ${points[0].y}`;
    for (let i = 0; i < points.length - 1; i++) {
      const p0 = points[i];
      const p1 = points[i + 1];
      const cx = (p0.x + p1.x) / 2;
      path += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    return path;
  }, [points]);

  const areaPath = useMemo(() => {
    if (!linePath || points.length === 0) return '';
    const base = padT + innerH;
    if (points.length === 1) {
      return `${linePath} L ${width - padR} ${base} L ${padL} ${base} Z`;
    }
    return `${linePath} L ${points[points.length - 1].x} ${base} L ${points[0].x} ${base} Z`;
  }, [linePath, points, innerH]);

  const gridTicks = [0, 0.25, 0.5, 0.75, 1];
  const active = hoverIdx !== null ? points[hoverIdx] : null;

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-52 sm:h-56 block"
        role="img"
        aria-label="Biểu đồ xu hướng doanh thu theo tháng"
      >
        <defs>
          <linearGradient id="dss-trend-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--color-moss)" stopOpacity="0.34" />
            <stop offset="100%" stopColor="var(--color-moss)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {/* Horizontal grid lines */}
        {gridTicks.map((t) => {
          const y = padT + innerH - t * innerH;
          return (
            <g key={t}>
              <line
                x1={padL}
                x2={width - padR}
                y1={y}
                y2={y}
                stroke="var(--color-border-warm)"
                strokeDasharray={t === 0 ? undefined : '4 4'}
                strokeWidth={t === 0 ? 1.2 : 1}
              />
              <text
                x={padL - 8}
                y={y + 4}
                textAnchor="end"
                fill="var(--color-ink-muted)"
                className="font-mono text-[10px]"
              >
                {formatCompactVND(yMax * t)}
              </text>
            </g>
          );
        })}

        {/* Area & Smooth Line */}
        <path d={areaPath} fill="url(#dss-trend-area)" />
        <path
          d={linePath}
          fill="none"
          stroke="var(--color-moss)"
          strokeWidth="2.6"
          strokeLinecap="round"
        />

        {/* Hover vertical guide */}
        {active && (
          <line
            x1={active.x}
            x2={active.x}
            y1={padT}
            y2={padT + innerH}
            stroke="var(--color-moss)"
            strokeOpacity="0.35"
            strokeDasharray="3 3"
          />
        )}

        {/* Data points & X-axis labels */}
        {points.map((pt, idx) => {
          const isHover = hoverIdx === idx;
          return (
            <g
              key={pt.d.month}
              className="cursor-pointer"
              onMouseEnter={() => setHoverIdx(idx)}
              onMouseLeave={() => setHoverIdx(null)}
              onFocus={() => setHoverIdx(idx)}
              onBlur={() => setHoverIdx(null)}
              tabIndex={0}
              aria-label={`${pt.d.label}: ${formatVND(pt.d.gross)}, ${pt.d.bookings} đơn`}
            >
              <rect
                x={pt.x - 24}
                y={padT}
                width={48}
                height={innerH + 26}
                fill="transparent"
              />
              <circle
                cx={pt.x}
                cy={pt.y}
                r={isHover ? 6.5 : 4.2}
                fill="var(--color-surface)"
                stroke="var(--color-moss)"
                strokeWidth={isHover ? 3 : 2.2}
              />
              <text
                x={pt.x}
                y={height - 10}
                textAnchor="middle"
                fill="var(--color-ink-muted)"
                className="font-mono text-[10px] font-medium"
              >
                {pt.d.label}
              </text>
            </g>
          );
        })}
      </svg>

      {/* Interactive Tooltip */}
      {active && (
        <div
          className="pointer-events-none absolute top-2 right-2 rounded-xl border border-border-warm bg-surface-elevated px-3 py-2 text-[11px] shadow-[var(--shadow-card)] space-y-0.5"
          role="tooltip"
        >
          <p className="font-bold text-ink">{active.d.label}</p>
          <p className="font-mono text-moss tabular-nums">
            GMV: <strong>{formatVND(active.d.gross)}</strong>
          </p>
          <p className="font-mono text-accent tabular-nums">
            Hoa hồng: {formatVND(active.d.commission)}
          </p>
          <p className="text-ink-muted tabular-nums">{active.d.bookings} đơn thanh toán</p>
        </div>
      )}
    </div>
  );
}

/** Crisp SVG Donut Chart for craft revenue breakdown (ref-1.png) */
function CraftDonutChart({
  crafts,
  totalGross,
}: {
  crafts: Array<{ craft: string; bookings: number; guests: number; gross: number }>;
  totalGross: number;
}) {
  const size = 164;
  const strokeW = 24;
  const r = (size - strokeW) / 2;
  const c = 2 * Math.PI * r;
  const safeTotal = Math.max(1, totalGross);

  let offset = 0;
  const segments = crafts.slice(0, 6).map((item, idx) => {
    const ratio = item.gross / safeTotal;
    const len = ratio * c;
    const seg = {
      ...item,
      color: CHART_PALETTE[idx % CHART_PALETTE.length],
      len,
      offset,
      pct: Math.round(ratio * 100),
    };
    offset += len;
    return seg;
  });

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="relative shrink-0">
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="var(--color-surface-muted)"
            strokeWidth={strokeW}
          />
          {segments.map((seg) => (
            <circle
              key={seg.craft}
              cx={size / 2}
              cy={size / 2}
              r={r}
              fill="none"
              stroke={seg.color}
              strokeWidth={strokeW}
              strokeDasharray={`${Math.max(2, seg.len)} ${c}`}
              strokeDashoffset={-seg.offset}
            >
              <title>{`${seg.craft}: ${formatVND(seg.gross)} (${seg.pct}%)`}</title>
            </circle>
          ))}
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
            Tổng GMV
          </span>
          <span className="mt-0.5 font-display font-bold text-lg text-ink tabular-nums leading-none">
            {formatCompactVND(totalGross)}
          </span>
        </div>
      </div>

      <ul className="w-full min-w-0 space-y-2.5 text-xs">
        {segments.map((seg) => (
          <li key={seg.craft} className="space-y-1">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 min-w-0">
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: seg.color }}
                  aria-hidden="true"
                />
                <span className="font-semibold text-ink truncate">{seg.craft}</span>
                <span className="text-[11px] text-ink-muted shrink-0">({seg.pct}%)</span>
              </span>
              <span className="font-mono font-bold text-ink tabular-nums shrink-0">
                {formatVND(seg.gross)}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-surface-muted overflow-hidden">
              <div
                className="h-full rounded-full transition-all"
                style={{ width: `${Math.max(4, seg.pct)}%`, backgroundColor: seg.color }}
              />
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function AnalyticsOverviewTab() {
  const { confirmAction } = useAdminAuth();
  const [analytics, setAnalytics] = useState<any>(null);
  const [rankings, setRankings] = useState<any[]>([]);
  const [aiUsage, setAiUsage] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<'recalc' | 'jobs' | 'csv' | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [anRes, rkRes, aiRes] = await Promise.all([
        adminFetch('/api/v1/admin/analytics/overview'),
        adminFetch('/api/v1/admin/rankings'),
        adminFetch('/api/v1/admin/ai/usage?days=14').catch(() => null),
      ]);
      setAnalytics(anRes);
      setRankings(rkRes.entries || []);
      setAiUsage(aiRes);
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Không tải được dữ liệu phân tích.';
      setLoadError(text);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRecalcRankings = async () => {
    if (busyAction) return;
    if (!(await confirmAction('Tính lại Bảng xếp hạng tuần (PRD FR-010)'))) return;
    setBusyAction('recalc');
    setMsg(null);
    try {
      await adminFetch('/api/v1/admin/rankings/recalculate', {
        method: 'POST',
      });
      setMsg({
        ok: true,
        text: 'Đã tính lại bảng xếp hạng tuần và cập nhật cờ chống gian lận tương tác.',
      });
      await loadData();
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Tính lại bảng xếp hạng thất bại.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunSchedulerJobs = async () => {
    if (busyAction) return;
    if (!(await confirmAction('Chạy ngay các tác vụ định kỳ (hết hạn giữ chỗ, hoàn tiền, xếp hạng)'))) {
      return;
    }
    setBusyAction('jobs');
    setMsg(null);
    try {
      const res = await adminFetch('/api/v1/admin/jobs/run', { method: 'POST' });
      if (res.status === 'skipped') {
        setMsg({
          ok: true,
          text: 'Tác vụ định kỳ đang chạy ở phiên khác, vui lòng thử lại sau giây lát.',
        });
        return;
      }
      setMsg({
        ok: true,
        text: `Đã chạy job định kỳ: thu hồi ${res.expired_holds ?? 0} đơn giữ chỗ hết hạn, xử lý ${res.refunds_processed ?? 0} lệnh hoàn tiền.`,
      });
      await loadData();
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Chạy tác vụ định kỳ thất bại.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportCsv = async () => {
    if (busyAction) return;
    setBusyAction('csv');
    setMsg(null);
    try {
      const csv = await adminFetch<string>('/api/v1/admin/analytics/export.csv');
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'disansong-analytics.csv';
      a.click();
      URL.revokeObjectURL(url);
      setMsg({ ok: true, text: 'Đã xuất báo cáo phân tích ra tệp CSV.' });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Xuất báo cáo CSV thất bại.' });
    } finally {
      setBusyAction(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6" role="status" aria-label="Đang tải dữ liệu phân tích">
        <Skeleton className="h-24 w-full" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <Skeleton className="lg:col-span-7 h-72" />
          <Skeleton className="lg:col-span-5 h-72" />
        </div>
      </div>
    );
  }

  if (loadError || !analytics) {
    return (
      <ErrorState
        title="Không thể tải dữ liệu tổng quan"
        message={loadError || 'Phản hồi từ máy chủ phân tích không hợp lệ.'}
        onRetry={loadData}
      />
    );
  }

  const ov = analytics.overview;
  const monthly: MonthlyPoint[] = analytics.monthly_series || [];
  const crafts: Array<{ craft: string; bookings: number; guests: number; gross: number }> =
    analytics.craft_breakdown || [];
  const providerPerf: any[] = analytics.provider_performance || [];
  const maxGross = Math.max(1, ...monthly.map((m) => m.gross));
  const pendingTotal =
    Number(ov.pending_refunds || 0) +
    Number(ov.pending_providers || 0) +
    Number(ov.pending_tours || 0);

  return (
    <div className="space-y-6 min-w-0">
      <PageHeader
        eyebrow="Trung tâm điều hành · Analyst"
        title="Tổng quan"
        description="Số liệu tổng hợp trực tiếp theo thời gian thực từ cơ sở dữ liệu giao dịch."
        actions={
          <>
            <Button
              variant="outline"
              size="sm"
              loading={busyAction === 'jobs'}
              disabled={busyAction !== null && busyAction !== 'jobs'}
              leftIcon={busyAction !== 'jobs' ? <Play className="w-3.5 h-3.5 text-moss" /> : undefined}
              onClick={handleRunSchedulerJobs}
            >
              Chạy job định kỳ
            </Button>
            <Button
              variant="outline"
              size="sm"
              loading={busyAction === 'recalc'}
              disabled={busyAction !== null && busyAction !== 'recalc'}
              leftIcon={
                busyAction !== 'recalc' ? <RefreshCw className="w-3.5 h-3.5 text-accent" /> : undefined
              }
              onClick={handleRecalcRankings}
            >
              Tính lại BXH tuần
            </Button>
            <Button
              variant="moss"
              size="sm"
              loading={busyAction === 'csv'}
              disabled={busyAction !== null && busyAction !== 'csv'}
              leftIcon={busyAction !== 'csv' ? <Download className="w-3.5 h-3.5" /> : undefined}
              onClick={handleExportCsv}
            >
              Xuất báo cáo CSV
            </Button>
          </>
        }
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {/* 4 Primary Executive KPI Cards (Real DB metrics, tabular-nums) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiCard
          label="Đơn đặt"
          value={Number(ov.total_bookings || 0).toLocaleString('vi-VN')}
          hint={`${ov.paid_bookings} đã thanh toán · ${pendingTotal} chờ duyệt`}
          icon={<CalendarCheck2 className="w-5 h-5" />}
          tone="moss"
        />
        <KpiCard
          label="Doanh thu (GMV)"
          value={
            <span className="text-lg xl:text-xl whitespace-nowrap" title={formatVND(ov.total_gmv)}>
              {formatVND(ov.total_gmv)}
            </span>
          }
          hint={`Hoa hồng nền tảng: ${formatVND(ov.platform_commission)}`}
          icon={<Wallet className="w-5 h-5" />}
          tone="crimson"
        />
        <KpiCard
          label="Tỷ lệ hoàn thành"
          value={`${ov.completion_rate}%`}
          hint={`${ov.completed_bookings} hoàn tất · Lấp đầy ${ov.occupancy_rate}%`}
          icon={<CheckCircle2 className="w-5 h-5" />}
          tone="gold"
        />
        <KpiCard
          label="Làng nghề hoạt động"
          value={Number(ov.active_providers || 0).toLocaleString('vi-VN')}
          hint={`${ov.published_tours} tour đang mở · Thực chi ${formatCompactVND(ov.net_payout)}`}
          icon={<Landmark className="w-5 h-5" />}
          tone="info"
        />
      </div>

      {/* Compact secondary queue & payout summary strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {[
          {
            label: 'Thực chi làng nghề',
            value: formatVND(ov.net_payout),
            tone: 'text-success-strong',
          },
          {
            label: 'Hoàn tiền chờ duyệt',
            value: String(ov.pending_refunds ?? 0),
            tone: Number(ov.pending_refunds) > 0 ? 'text-warning-strong' : 'text-ink',
          },
          {
            label: 'Xưởng chờ duyệt',
            value: String(ov.pending_providers ?? 0),
            tone: Number(ov.pending_providers) > 0 ? 'text-warning-strong' : 'text-ink',
          },
          {
            label: 'Tour chờ duyệt',
            value: String(ov.pending_tours ?? 0),
            tone: Number(ov.pending_tours) > 0 ? 'text-warning-strong' : 'text-ink',
          },
        ].map((item) => (
          <div
            key={item.label}
            className="rounded-xl border border-border-warm bg-cream/60 px-4 py-3 flex items-center justify-between gap-2"
          >
            <span className="text-[11px] font-medium text-ink-muted truncate">{item.label}</span>
            <span className={`font-mono text-xs sm:text-sm font-bold tabular-nums shrink-0 ${item.tone}`}>
              {item.value}
            </span>
          </div>
        ))}
      </div>

      {/* Row 1: Smooth Trend Area Chart (ref-2.png) + Craft Donut Chart (ref-1.png) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="font-display font-bold text-lg text-ink">
                Xu hướng doanh thu thực tế
              </h3>
              <p className="text-xs text-ink-muted">
                GMV ròng sau hoàn tiền theo từng tháng (VND)
              </p>
            </div>
            <span className="px-2.5 py-1 rounded-full bg-moss-soft text-moss border border-moss-border/70 font-mono text-[10px] font-bold">
              {monthly.length} tháng dữ liệu
            </span>
          </div>

          {monthly.length === 0 ? (
            <EmptyState
              title="Chưa có dữ liệu doanh thu theo tháng"
              hint="Biểu đồ sẽ hiển thị ngay khi có đơn được thanh toán."
            />
          ) : (
            <MonthlyTrendAreaChart data={monthly} />
          )}
        </Card>

        <Card className="lg:col-span-5">
          <div className="mb-4">
            <h3 className="font-display font-bold text-lg text-ink">
              Tỷ trọng theo nghề thủ công
            </h3>
            <p className="text-xs text-ink-muted">
              Phân bổ GMV theo từng nhóm làng nghề
            </p>
          </div>

          {crafts.length === 0 ? (
            <EmptyState
              title="Chưa có dữ liệu nhóm nghề"
              hint="Phân bổ theo nghề sẽ tự động cập nhật sau khi phát sinh đơn đặt."
            />
          ) : (
            <CraftDonutChart crafts={crafts} totalGross={ov.total_gmv} />
          )}
        </Card>
      </div>

      {/* Row 2: Monthly Bar Chart ("Thống kê theo tháng", ref-2.png) + Order Status Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Card className="lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="font-display font-bold text-lg text-ink">
                Thống kê theo tháng
              </h3>
              <p className="text-xs text-ink-muted">
                So sánh tổng GMV (xanh rêu) và hoa hồng nền tảng (đỏ son)
              </p>
            </div>
            <div className="flex items-center gap-3 text-[11px] text-ink-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-moss" aria-hidden="true" />
                GMV
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-xs bg-accent" aria-hidden="true" />
                Hoa hồng
              </span>
            </div>
          </div>

          {monthly.length === 0 ? (
            <EmptyState
              title="Chưa có dữ liệu thống kê tháng"
              hint="Cột thống kê sẽ hiển thị khi có giao dịch hoàn tất thanh toán."
            />
          ) : (
            <div
              className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-accent rounded-xl"
              tabIndex={0}
              role="region"
              aria-label="Biểu đồ thống kê doanh thu theo tháng"
            >
              <div className="min-w-[280px] flex items-end gap-2.5 sm:gap-5 h-52 pt-6 px-2 border-b border-border-warm bg-[repeating-linear-gradient(to_top,transparent,transparent_calc(25%-1px),var(--color-surface-muted)_calc(25%-1px),var(--color-surface-muted)_25%)]">
                {monthly.map((m) => {
                  const grossH = Math.max(8, Math.round((m.gross / maxGross) * 100));
                  const commH = Math.max(
                    m.commission > 0 ? 4 : 0,
                    Math.round((m.commission / maxGross) * 100)
                  );
                  return (
                    <div
                      key={m.month}
                      className="flex-1 flex flex-col items-center justify-end h-full gap-1.5"
                      title={`${m.label}: GMV ${formatVND(m.gross)} | Hoa hồng ${formatVND(m.commission)} | ${m.bookings} đơn`}
                    >
                      <span className="font-mono text-[10px] font-semibold text-ink-body tabular-nums whitespace-nowrap">
                        {formatCompactVND(m.gross)}
                      </span>
                      <div className="w-full max-w-[54px] h-full flex items-end justify-center gap-1">
                        <div
                          className="w-1/2 min-w-[10px] max-w-[24px] rounded-t-md bg-moss hover:bg-moss-hover transition-all"
                          style={{ height: `${grossH}%` }}
                        />
                        <div
                          className="w-1/2 min-w-[6px] max-w-[14px] rounded-t-md bg-accent/85 hover:bg-accent transition-all"
                          style={{ height: `${commH}%` }}
                        />
                      </div>
                      <span className="font-mono text-[11px] font-semibold text-ink pt-1 whitespace-nowrap">
                        {m.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </Card>

        <Card className="lg:col-span-5 flex flex-col justify-between gap-5">
          <div>
            <h3 className="font-display font-bold text-lg text-ink mb-1">
              Phân bổ trạng thái đơn đặt
            </h3>
            <p className="text-xs text-ink-muted mb-4">
              Tổng cộng {Number(ov.total_bookings || 0).toLocaleString('vi-VN')} đơn trên toàn hệ thống
            </p>
            <div className="flex flex-wrap gap-2">
              {Object.entries(ov.status_counts || {}).length === 0 ? (
                <p className="text-xs text-ink-muted">Chưa có đơn đặt nào.</p>
              ) : (
                Object.entries(ov.status_counts || {}).map(([st, cnt]) => (
                  <span
                    key={st}
                    className="inline-flex items-center gap-1.5 p-1 pr-2.5 rounded-full bg-canvas border border-border-warm"
                  >
                    <StatusPill status={st} />
                    <strong className="text-xs font-mono tabular-nums text-ink">
                      {String(cnt)}
                    </strong>
                  </span>
                ))
              )}
            </div>
          </div>

          <div className="rounded-xl bg-cream/70 border border-border-warm p-4 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-ink-body">Tỷ lệ lấp đầy slot tour</span>
              <span className="font-mono font-bold text-moss tabular-nums">
                {ov.occupancy_rate}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-surface-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-moss transition-all"
                style={{ width: `${Math.min(100, Number(ov.occupancy_rate || 0))}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-xs pt-2">
              <span className="font-semibold text-ink-body">Tỷ lệ đơn hoàn tất</span>
              <span className="font-mono font-bold text-accent tabular-nums">
                {ov.completion_rate}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-surface-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-accent transition-all"
                style={{ width: `${Math.min(100, Number(ov.completion_rate || 0))}%` }}
              />
            </div>
          </div>
        </Card>
      </div>

      {/* Provider Performance Table */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h3 className="font-display font-bold text-lg text-ink">
            Hiệu suất làng nghề / nhà cung cấp
          </h3>
          <span className="font-mono text-[11px] text-ink-muted">
            {providerPerf.length} nhà cung cấp đang theo dõi
          </span>
        </div>
        <DataTable
          compact
          ariaLabel="Hiệu suất làng nghề và nhà cung cấp"
          headers={[
            { key: 'provider', label: 'Làng nghề' },
            { key: 'craft', label: 'Nghề' },
            { key: 'status', label: 'Trạng thái' },
            { key: 'bookings', label: 'Đơn TT', align: 'right' },
            { key: 'occ', label: 'Lấp đầy', align: 'right' },
            { key: 'rating', label: 'Đánh giá', align: 'right' },
            { key: 'gmv', label: 'Tổng GMV', align: 'right' },
            { key: 'comm', label: 'Hoa hồng', align: 'right' },
            { key: 'net', label: 'Thực chi NCC', align: 'right' },
          ]}
          empty={
            providerPerf.length === 0 ? (
              <div className="p-8 text-center text-xs text-ink-muted">
                Chưa có dữ liệu hiệu suất làng nghề.
              </div>
            ) : undefined
          }
        >
          {providerPerf.map((p: any) => (
            <tr key={p.provider_id} className="text-xs">
              <td className="px-2.5 py-2.5 font-semibold text-ink max-w-[170px] truncate" title={p.business_name}>
                {p.business_name}
              </td>
              <td className="px-2 py-2.5 text-ink-body whitespace-nowrap">{p.craft}</td>
              <td className="px-2 py-2.5 whitespace-nowrap">
                <StatusPill status={p.verification_status} />
              </td>
              <td className="px-2 py-2.5 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                {p.paid_bookings}
                <span className="text-ink-muted">/{p.completed_bookings}</span>
              </td>
              <td className="px-2 py-2.5 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                {p.occupancy_rate}%
              </td>
              <td className="px-2 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                {p.review_count > 0 ? (
                  <span className="inline-flex items-center justify-end gap-1 text-gold font-semibold">
                    <Star className="w-3 h-3 fill-current" aria-hidden="true" />
                    {Number(p.avg_rating).toFixed(1)}
                    <span className="text-ink-muted font-normal">({p.review_count})</span>
                  </span>
                ) : (
                  <span className="text-ink-muted">—</span>
                )}
              </td>
              <td className="px-2 py-2.5 text-right font-mono font-bold text-ink tabular-nums whitespace-nowrap">
                {formatVND(p.gross_revenue)}
              </td>
              <td className="px-2 py-2.5 text-right font-mono text-accent tabular-nums whitespace-nowrap">
                {formatVND(p.platform_commission)}
              </td>
              <td className="px-2.5 py-2.5 text-right font-mono font-semibold text-success-strong tabular-nums whitespace-nowrap">
                {formatVND(p.net_payout)}
              </td>
            </tr>
          ))}
        </DataTable>
      </div>

      {/* Weekly Ranking + Anti-Cheat Flags */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h3 className="font-display font-bold text-lg text-ink">
            Bảng xếp hạng tuần &amp; Giám sát chống gian lận
          </h3>
          <span className="font-mono text-[11px] text-ink-muted">
            0,4 × Social + 0,6 × Experience
          </span>
        </div>
        <DataTable
          compact
          ariaLabel="Hiệu suất làng nghề và nhà cung cấp"
          headers={[
            { key: 'rank', label: 'Hạng' },
            { key: 'name', label: 'Làng nghề' },
            { key: 'social', label: 'Social (40%)', align: 'right' },
            { key: 'exp', label: 'Experience (60%)', align: 'right' },
            { key: 'total', label: 'Tổng điểm', align: 'right' },
            { key: 'flag', label: 'Trạng thái tương tác' },
          ]}
          empty={
            rankings.length === 0 ? (
              <div className="p-8 text-center text-xs text-ink-muted">
                Chưa có bản ghi bảng xếp hạng tuần.
              </div>
            ) : undefined
          }
        >
          {rankings.map((r) => (
            <tr key={r.provider.id}>
              <td className="py-3 px-4 font-mono font-bold text-ink whitespace-nowrap">
                <span className="inline-flex items-center gap-1.5">
                  {r.rank === 1 && <Award className="w-4 h-4 text-gold" aria-hidden="true" />}
                  #{r.rank}
                </span>
              </td>
              <td className="py-3 px-4 font-semibold text-ink whitespace-nowrap">
                {r.provider.business_name}
              </td>
              <td className="py-3 px-4 text-right font-mono tabular-nums">{r.social_score}</td>
              <td className="py-3 px-4 text-right font-mono tabular-nums">{r.experience_score}</td>
              <td className="py-3 px-4 text-right font-mono font-bold text-accent tabular-nums">
                {r.weekly_score}
              </td>
              <td className="py-3 px-4">
                {r.anti_cheat_flags && r.anti_cheat_flags.length > 0 ? (
                  <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-warning-soft border border-warning-border text-warning-strong text-[11px] font-semibold">
                    <ShieldAlert className="w-3 h-3" aria-hidden="true" />
                    {r.anti_cheat_flags.join(', ')}
                  </span>
                ) : (
                  <StatusPill status="active" label="Hợp lệ" />
                )}
              </td>
            </tr>
          ))}
        </DataTable>
      </div>

      {/* AI Assistant Token Usage */}
      {aiUsage && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display font-bold text-lg text-ink flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-accent" aria-hidden="true" />
              <span>AI Assistant · Thống kê token ({aiUsage.days} ngày)</span>
            </h3>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${
                aiUsage.ai_enabled
                  ? 'bg-success-soft text-success-strong border-success-border/80'
                  : 'bg-surface-muted text-ink-muted border-border-warm'
              }`}
            >
              {aiUsage.ai_enabled ? 'Đang bật' : 'Đang tắt'}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="rounded-xl bg-canvas border border-border-warm p-4 space-y-2">
              <p className="text-ink-muted font-semibold">Hạn mức hôm nay</p>
              <p className="font-mono font-bold text-lg text-ink tabular-nums">
                {Number(aiUsage.today_tokens || 0).toLocaleString('vi-VN')} /{' '}
                {Number(aiUsage.global_daily_limit || 0).toLocaleString('vi-VN')}
              </p>
              <div className="h-2 rounded-full bg-surface-muted overflow-hidden">
                <div
                  className="h-full rounded-full bg-moss transition-all"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        (Number(aiUsage.today_tokens || 0) /
                          Math.max(1, Number(aiUsage.global_daily_limit || 1))) *
                          100
                      )
                    )}%`,
                  }}
                />
              </div>
            </div>

            <div className="rounded-xl bg-canvas border border-border-warm p-4 space-y-1">
              <p className="text-ink-muted font-semibold">Tổng lượt gọi ({aiUsage.days} ngày)</p>
              <p className="font-mono font-bold text-lg text-ink tabular-nums">
                {Number(aiUsage.total_requests || 0).toLocaleString('vi-VN')} lượt
              </p>
              <p className="text-ink-muted">
                Tổng token: {Number(aiUsage.total_tokens || 0).toLocaleString('vi-VN')}
              </p>
            </div>

            <div className="rounded-xl bg-canvas border border-border-warm p-4 space-y-1.5">
              <p className="text-ink-muted font-semibold">Theo tính năng</p>
              {(aiUsage.by_feature || []).length === 0 ? (
                <p className="text-ink-muted">Chưa có lượt gọi AI nào.</p>
              ) : (
                <ul className="space-y-1">
                  {(aiUsage.by_feature || []).slice(0, 5).map((f: any) => (
                    <li key={f.feature} className="flex justify-between gap-2">
                      <span className="font-mono text-[11px] text-ink-body truncate">
                        {f.feature}
                      </span>
                      <span className="font-mono font-semibold text-accent tabular-nums">
                        {Number(f.total_tokens || 0).toLocaleString('vi-VN')} ({f.requests})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {(aiUsage.by_day || []).length > 0 && (
            <DataTable
              headers={[
                { key: 'date', label: 'Ngày' },
                { key: 'req', label: 'Lượt gọi', align: 'right' },
                { key: 'in', label: 'Token vào', align: 'right' },
                { key: 'out', label: 'Token ra', align: 'right' },
                { key: 'total', label: 'Tổng token', align: 'right' },
              ]}
            >
              {(aiUsage.by_day || []).slice(-7).map((d: any) => (
                <tr key={d.date}>
                  <td className="py-2.5 px-4 font-mono text-xs">{d.date}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{d.requests}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{d.input_tokens}</td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">{d.output_tokens}</td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold text-accent tabular-nums">
                    {d.total_tokens}
                  </td>
                </tr>
              ))}
            </DataTable>
          )}
        </Card>
      )}
    </div>
  );
}
