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
  const { requestMfaCode } = useAdminAuth();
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
    const mfa = await requestMfaCode('Tính lại Bảng xếp hạng tuần (PRD FR-010)');
    if (!mfa) return;
    await adminFetch('/api/v1/admin/rankings/recalculate', {
      method: 'POST',
      mfaToken: mfa,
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
          <h2 className="font-display font-bold text-2xl text-[#2C221A]">
            Tổng quan & Phân tích
          </h2>
          <p className="mt-1 text-sm text-[#6C5E52]">
            Số liệu tổng hợp trực tiếp từ cơ sở dữ liệu thực tế (không dùng dữ liệu giả lập).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={handleRecalcRankings}
            className="px-3.5 py-2 rounded-lg border border-[#DDD1BE] bg-[#FFFDF8] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#AD421E]" />
            <span>Tính lại BXH tuần</span>
          </button>
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-3.5 py-2 rounded-lg bg-[#AD421E] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Xuất CSV báo cáo</span>
          </button>
        </div>
      </div>

      {msg && (
        <div className="px-4 py-2.5 rounded-lg bg-[#DCFCE7] border border-[#BBF7D0] text-xs text-[#166534]">
          {msg}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-medium text-[#6C5E52]">
            <span>Tổng GMV (Đã thanh toán)</span>
            <span className="w-8 h-8 -mt-1 rounded-lg bg-[#F9EBE4] flex items-center justify-center"><Wallet className="w-4 h-4 text-[#AD421E]" aria-hidden="true" /></span>
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-[#2C221A]">{formatVND(ov.total_gmv)}</p>
          <p className="mt-1 text-xs text-[#166534]">
            Hoa hồng nền tảng: {formatVND(ov.platform_commission)}
          </p>
        </div>
        <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-medium text-[#6C5E52]">
            <span>Thực chi Provider</span>
            <span className="w-8 h-8 -mt-1 rounded-lg bg-[#F9EBE4] flex items-center justify-center"><TrendingUp className="w-4 h-4 text-[#AD421E]" aria-hidden="true" /></span>
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-[#2C221A]">{formatVND(ov.net_payout)}</p>
          <p className="mt-1 text-xs text-[#6C5E52]">{ov.paid_bookings} đơn đã thanh toán</p>
        </div>
        <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-medium text-[#6C5E52]">
            <span>Tỷ lệ lấp đầy / Hoàn tất</span>
            <span className="w-8 h-8 -mt-1 rounded-lg bg-[#F9EBE4] flex items-center justify-center"><Users className="w-4 h-4 text-[#AD421E]" aria-hidden="true" /></span>
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-[#2C221A]">
            {ov.occupancy_rate}% / {ov.completion_rate}%
          </p>
          <p className="mt-1 text-xs text-[#6C5E52]">
            {ov.active_providers} làng nghề · {ov.published_tours} tour mở
          </p>
        </div>
        <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-medium text-[#6C5E52]">
            <span>Việc cần xử lý</span>
            <span className="w-8 h-8 -mt-1 rounded-lg bg-[#F9EBE4] flex items-center justify-center"><BarChart3 className="w-4 h-4 text-[#AD421E]" aria-hidden="true" /></span>
          </div>
          <p className="mt-2 font-mono font-bold text-2xl text-[#AD421E]">
            {ov.pending_refunds + ov.pending_providers + ov.pending_tours}
          </p>
          <p className="mt-1 text-xs text-[#6C5E52]">
            {ov.pending_refunds} hoàn tiền · {ov.pending_providers} đối tác · {ov.pending_tours} tour
          </p>
        </div>
      </div>

      {/* Monthly Series + Craft Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 shadow-[var(--shadow-soft)]">
          <h3 className="font-display font-bold text-lg text-[#2C221A] mb-4">
            Doanh thu thực tế theo tháng
          </h3>
          <div className="flex items-end gap-4 h-48 pt-4 border-b border-[#E4DAC9] bg-[repeating-linear-gradient(to_top,transparent,transparent_calc(25%-1px),#EFE6D6_calc(25%-1px),#EFE6D6_25%)]">
            {monthly.map((m) => {
              const h = Math.max(8, Math.round((m.gross / maxGross) * 100));
              return (
                <div key={m.month} className="flex-1 flex flex-col items-center justify-end h-full gap-1.5">
                  <span className="font-mono text-[10px] text-[#6C5E52]">
                    {Math.round(m.gross / 1000)}k
                  </span>
                  <div
                    className="w-full max-w-[48px] rounded-t-md bg-gradient-to-t from-[#AD421E] to-[#D9703F] hover:brightness-110 transition-all"
                    style={{ height: `${h}%` }}
                    title={`${m.label}: GMV ${formatVND(m.gross)} | Hoa hồng ${formatVND(m.commission)}`}
                  />
                  <span className="text-xs font-medium text-[#2C221A]">{m.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 shadow-[var(--shadow-soft)]">
          <h3 className="font-display font-bold text-lg text-[#2C221A] mb-3">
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
              <div key={c.craft} className="flex justify-between py-1.5 border-b border-[#EFE6D6]">
                <span className="font-medium text-[#2C221A]">
                  {c.craft} ({c.bookings} đơn · {c.guests} khách)
                </span>
                <span className="font-mono font-semibold text-[#AD421E]">
                  {formatVND(c.gross)}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Weekly Ranking + Anti-Cheat Flags */}
      <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 shadow-[var(--shadow-soft)]">
        <h3 className="font-display font-bold text-lg text-[#2C221A] mb-3">
          Bảng xếp hạng tuần & Cờ chống gian lận
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-[#F7F0E3] border-b border-[#E4DAC9] text-[#6C5E52]">
                <th className="py-2.5 px-3">Hạng</th>
                <th className="py-2.5 px-3">Làng nghề</th>
                <th className="py-2.5 px-3 text-right">Social (40%)</th>
                <th className="py-2.5 px-3 text-right">Experience (60%)</th>
                <th className="py-2.5 px-3 text-right">Tổng điểm</th>
                <th className="py-2.5 px-3">Cảnh báo gian lận</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EFE6D6]">
              {rankings.map((r) => (
                <tr key={r.provider.id}>
                  <td className="py-2.5 px-3 font-mono font-bold">#{r.rank}</td>
                  <td className="py-2.5 px-3 font-medium">{r.provider.business_name}</td>
                  <td className="py-2.5 px-3 text-right font-mono">{r.social_score}</td>
                  <td className="py-2.5 px-3 text-right font-mono">{r.experience_score}</td>
                  <td className="py-2.5 px-3 text-right font-mono font-bold text-[#AD421E]">
                    {r.weekly_score}
                  </td>
                  <td className="py-2.5 px-3">
                    {r.anti_cheat_flags && r.anti_cheat_flags.length > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FEF3C7] text-[#B45309]">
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
