import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Download,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { Skeleton, StatusPill } from '../ui';

export function AnalyticsOverviewTab() {
  const { confirmAction } = useAdminAuth();
  const [analytics, setAnalytics] = useState<any>(null);
  const [rankings, setRankings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [anRes, rkRes] = await Promise.all([
        adminFetch('/api/v1/admin/analytics/overview'),
        adminFetch('/api/v1/admin/rankings'),
      ]);
      setAnalytics(anRes);
      setRankings(rkRes.entries || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRecalcRankings = async () => {
    if (!(await confirmAction('Tính lại Bảng xếp hạng tuần (PRD FR-010)'))) return;
    await adminFetch('/api/v1/admin/rankings/recalculate', {
      method: 'POST',
    });
    setMsg('Đã tính lại bảng xếp hạng tuần và cập nhật cờ chống gian lận.');
    await loadData();
  };

  const handleExportCsv = async () => {
    const csv = await adminFetch<string>('/api/v1/admin/analytics/export.csv');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'disansong-analytics.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  if (loading || !analytics) {
    return (
      <div className="space-y-6" role="status" aria-label="Đang tải dữ liệu phân tích">
        <Skeleton className="h-9 w-80" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
        <Skeleton className="h-64" />
      </div>
    );
  }

  const ov = analytics.overview;
  const monthly: any[] = analytics.monthly_series || [];
  const maxGross = Math.max(1, ...monthly.map((m) => m.gross));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-2xl text-ink">
            Tổng quan & Phân tích
          </h2>
          <p className="mt-1 text-sm text-ink-muted">
            Số liệu tổng hợp trực tiếp từ cơ sở dữ liệu thực tế (không dùng dữ liệu giả lập).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleRecalcRankings}
            className="px-3.5 min-h-11 py-2 rounded-lg border border-border bg-surface text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-accent" />
            <span>Tính lại BXH tuần</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 min-h-11 py-2 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất CSV báo cáo</span>
          </button>
        </div>
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-lg bg-success-soft border border-success-border text-xs text-success-strong">
          {msg}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-medium text-ink-muted">
            <span>Tổng GMV (Đã thanh toán)</span>
            <span className="w-8 h-8 -mt-1 rounded-lg bg-accent-soft flex items-center justify-center"><Wallet className="w-4 h-4 text-accent" aria-hidden="true" /></span>
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-ink">{formatVND(ov.total_gmv)}</p>
          <p className="mt-1 text-xs text-success-strong">
            Hoa hồng nền tảng: {formatVND(ov.platform_commission)}
          </p>
        </div>
        <div className="rounded-xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-medium text-ink-muted">
            <span>Thực chi Provider</span>
            <span className="w-8 h-8 -mt-1 rounded-lg bg-accent-soft flex items-center justify-center"><TrendingUp className="w-4 h-4 text-accent" aria-hidden="true" /></span>
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-ink">{formatVND(ov.net_payout)}</p>
          <p className="mt-1 text-xs text-ink-muted">{ov.paid_bookings} đơn đã thanh toán</p>
        </div>
        <div className="rounded-xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-medium text-ink-muted">
            <span>Tỷ lệ lấp đầy / Hoàn tất</span>
            <span className="w-8 h-8 -mt-1 rounded-lg bg-accent-soft flex items-center justify-center"><Users className="w-4 h-4 text-accent" aria-hidden="true" /></span>
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-ink">
            {ov.occupancy_rate}% / {ov.completion_rate}%
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {ov.active_providers} làng nghề · {ov.published_tours} tour mở
          </p>
        </div>
        <div className="rounded-xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-medium text-ink-muted">
            <span>Việc cần xử lý</span>
            <span className="w-8 h-8 -mt-1 rounded-lg bg-accent-soft flex items-center justify-center"><BarChart3 className="w-4 h-4 text-accent" aria-hidden="true" /></span>
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-accent">
            {ov.pending_refunds + ov.pending_providers + ov.pending_tours}
          </p>
          <p className="mt-1 text-xs text-ink-muted">
            {ov.pending_refunds} hoàn tiền · {ov.pending_providers} đối tác · {ov.pending_tours} tour
          </p>
        </div>
      </div>

      {/* Monthly Series + Craft Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <h3 className="font-display font-bold text-lg text-ink mb-4">
            Doanh thu thực tế theo tháng
          </h3>
          <div className="flex items-end gap-4 h-48 pt-4 border-b border-border-warm bg-[repeating-linear-gradient(to_top,transparent,transparent_calc(25%-1px),var(--color-surface-muted)_calc(25%-1px),var(--color-surface-muted)_25%)]">
            {monthly.map((m) => {
              const h = Math.max(8, Math.round((m.gross / maxGross) * 100));
              return (
                <div key={m.month} className="flex-1 flex flex-col items-center justify-end h-full gap-1.5">
                  <span className="font-mono text-[10px] text-ink-muted">
                    {Math.round(m.gross / 1000)}k
                  </span>
                  <div
                    className="w-full max-w-[48px] rounded-t-md bg-accent hover:brightness-110 transition-[filter] duration-200 ease-out"
                    style={{ height: `${h}%` }}
                    title={`${m.label}: GMV ${formatVND(m.gross)} | Hoa hồng ${formatVND(m.commission)}`}
                  />
                  <span className="text-xs font-medium text-ink">{m.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <h3 className="font-display font-bold text-lg text-ink mb-3">
            Phân bổ trạng thái đơn & Nghề thủ công
          </h3>
          <div className="flex flex-wrap gap-2 mb-4">
            {Object.entries(ov.status_counts || {}).map(([st, cnt]) => (
              <span key={st} className="inline-flex items-center gap-1.5">
                <StatusPill status={st} />
                <strong className="text-xs font-mono tabular-nums">{String(cnt)}</strong>
              </span>
            ))}
          </div>
          <div className="space-y-2 text-xs">
            {(analytics.craft_breakdown || []).map((c: any) => (
              <div key={c.craft} className="flex justify-between py-1.5 border-b border-parchment">
                <span className="font-medium text-ink">
                  {c.craft} ({c.bookings} đơn · {c.guests} khách)
                </span>
                <span className="font-mono font-semibold text-accent">
                  {formatVND(c.gross)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Weekly Ranking + Anti-Cheat Flags */}
      <div className="rounded-xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
        <h3 className="font-display font-bold text-lg text-ink mb-3">
          Bảng xếp hạng tuần & Cờ chống gian lận
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-cream border-b border-border-warm text-ink-muted">
                <th className="py-2.5 px-3">Hạng</th>
                <th className="py-2.5 px-3">Làng nghề</th>
                <th className="py-2.5 px-3 text-right">Social (40%)</th>
                <th className="py-2.5 px-3 text-right">Experience (60%)</th>
                <th className="py-2.5 px-3 text-right">Tổng điểm</th>
                <th className="py-2.5 px-3">Cảnh báo gian lận</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-parchment">
              {rankings.map((r) => (
                <tr key={r.provider.id}>
                  <td className="py-2.5 px-3 font-mono font-bold">#{r.rank}</td>
                  <td className="py-2.5 px-3 font-medium">{r.provider.business_name}</td>
                  <td className="py-2.5 px-3 text-right font-mono">{r.social_score}</td>
                  <td className="py-2.5 px-3 text-right font-mono">{r.experience_score}</td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold text-accent">
                    {r.weekly_score}
                  </td>
                  <td className="py-2.5 px-3">
                    {r.anti_cheat_flags && r.anti_cheat_flags.length > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-warning-soft text-warning-strong">
                        <ShieldAlert className="w-3 h-3" />
                        {r.anti_cheat_flags.join(', ')}
                      </span>
                    ) : (
                      <StatusPill status="active" label="Bình thường" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
