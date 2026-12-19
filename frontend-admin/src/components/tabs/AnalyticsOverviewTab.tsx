import React, { useCallback, useEffect, useState } from 'react';
import {
  Award,
  BarChart3,
  Download,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { AlertNotice, EmptyState, PageHeader, Skeleton, StatusPill } from '../ui';

export function AnalyticsOverviewTab() {
  const { confirmAction } = useAdminAuth();
  const [analytics, setAnalytics] = useState<any>(null);
  const [rankings, setRankings] = useState<any[]>([]);
  const [aiUsage, setAiUsage] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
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
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Không tải được dữ liệu phân tích.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleRecalcRankings = async () => {
    if (!(await confirmAction('Tính lại Bảng xếp hạng tuần (PRD FR-010)'))) return;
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
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Tính lại bảng xếp hạng thất bại.' });
    }
  };

  const handleExportCsv = async () => {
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
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Xuất báo cáo CSV thất bại.' });
    }
  };

  if (loading || !analytics) {
    return (
      <div className="space-y-6" role="status" aria-label="Đang tải dữ liệu phân tích">
        <Skeleton className="h-24 w-full" />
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
  const crafts: any[] = analytics.craft_breakdown || [];
  const maxGross = Math.max(1, ...monthly.map((m) => m.gross));
  const maxCraftGross = Math.max(1, ...crafts.map((c) => c.gross));
  const pendingTotal = ov.pending_refunds + ov.pending_providers + ov.pending_tours;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Trung tâm điều hành · Analyst"
        title="Tổng quan & Phân tích hệ thống"
        description="Số liệu tổng hợp trực tiếp theo thời gian thực từ cơ sở dữ liệu giao dịch."
        actions={
          <>
            <button
              type="button"
              onClick={handleRecalcRankings}
              className="px-3.5 min-h-10 py-2 rounded-xl border border-border bg-canvas hover:border-accent text-xs font-semibold text-ink inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5 text-accent" />
              <span>Tính lại BXH tuần</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              className="px-4 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Xuất báo cáo CSV</span>
            </button>
          </>
        }
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {/* Executive KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-semibold text-ink-muted">
            <span>Tổng GMV (Đã thanh toán)</span>
            <span className="w-9 h-9 -mt-1 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-2.5 font-mono font-bold text-2xl text-ink tabular-nums">
            {formatVND(ov.total_gmv)}
          </p>
          <p className="mt-1.5 text-xs font-medium text-success-strong">
            Hoa hồng nền tảng: {formatVND(ov.platform_commission)}
          </p>
        </div>

        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-semibold text-ink-muted">
            <span>Thực chi Làng nghề</span>
            <span className="w-9 h-9 -mt-1 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
              <TrendingUp className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-2.5 font-mono font-bold text-2xl text-ink tabular-nums">
            {formatVND(ov.net_payout)}
          </p>
          <p className="mt-1.5 text-xs text-ink-muted">
            {ov.paid_bookings} đơn đã thanh toán hợp lệ
          </p>
        </div>

        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-semibold text-ink-muted">
            <span>Lấp đầy / Hoàn tất</span>
            <span className="w-9 h-9 -mt-1 rounded-xl bg-accent-soft text-accent flex items-center justify-center">
              <Users className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-2.5 font-mono font-bold text-2xl text-ink tabular-nums">
            {ov.occupancy_rate}% / {ov.completion_rate}%
          </p>
          <p className="mt-1.5 text-xs text-ink-muted">
            {ov.active_providers} làng nghề · {ov.published_tours} tour mở
          </p>
        </div>

        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <div className="flex justify-between items-start text-xs font-semibold text-ink-muted">
            <span>Hàng đợi chờ xử lý</span>
            <span className="w-9 h-9 -mt-1 rounded-xl bg-warning-soft text-warning-strong flex items-center justify-center">
              <BarChart3 className="w-4 h-4" />
            </span>
          </div>
          <p className="mt-2.5 font-mono font-bold text-2xl text-accent tabular-nums">
            {pendingTotal}
          </p>
          <p className="mt-1.5 text-xs text-ink-muted">
            {ov.pending_refunds} hoàn tiền · {ov.pending_providers} xưởng · {ov.pending_tours} tour
          </p>
        </div>
      </div>

      {/* Monthly Series + Craft Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-2xl border border-border-warm bg-surface p-6 shadow-[var(--shadow-soft)]">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h3 className="font-display font-bold text-lg text-ink">
              Doanh thu thực tế theo tháng
            </h3>
            <span className="text-[11px] font-mono text-ink-muted">Đơn vị: VND</span>
          </div>

          {monthly.length === 0 ? (
            <EmptyState
              title="Chưa có dữ liệu doanh thu theo tháng"
              hint="Biểu đồ sẽ hiển thị ngay khi có đơn được thanh toán."
            />
          ) : (
            <div className="flex items-end gap-4 h-52 pt-6 px-2 border-b border-border-warm bg-[repeating-linear-gradient(to_top,transparent,transparent_calc(25%-1px),var(--color-surface-muted)_calc(25%-1px),var(--color-surface-muted)_25%)]">
              {monthly.map((m) => {
                const h = Math.max(10, Math.round((m.gross / maxGross) * 100));
                return (
                  <div
                    key={m.month}
                    className="flex-1 flex flex-col items-center justify-end h-full gap-1.5"
                  >
                    <span className="font-mono text-[10px] font-semibold text-ink-body tabular-nums">
                      {Math.round(m.gross / 1000)}k
                    </span>
                    <div
                      className="w-full max-w-[48px] rounded-t-lg bg-gradient-to-t from-accent to-accent-hover hover:brightness-110 transition-all"
                      style={{ height: `${h}%` }}
                      title={`${m.label}: GMV ${formatVND(m.gross)} | Hoa hồng ${formatVND(m.commission)}`}
                    />
                    <span className="text-xs font-semibold text-ink pt-1">{m.label}</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-2xl border border-border-warm bg-surface p-6 shadow-[var(--shadow-soft)] space-y-5">
          <div>
            <h3 className="font-display font-bold text-lg text-ink mb-3">
              Phân bổ trạng thái đơn đặt
            </h3>
            <div className="flex flex-wrap gap-2">
              {Object.entries(ov.status_counts || {}).map(([st, cnt]) => (
                <span
                  key={st}
                  className="inline-flex items-center gap-1.5 p-1 pr-2.5 rounded-full bg-canvas border border-border-warm"
                >
                  <StatusPill status={st} />
                  <strong className="text-xs font-mono tabular-nums text-ink">{String(cnt)}</strong>
                </span>
              ))}
            </div>
          </div>

          <div className="pt-4 border-t border-border-warm">
            <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted mb-3">
              Doanh thu theo nghề thủ công
            </h4>
            <div className="space-y-3 text-xs">
              {crafts.map((c: any) => {
                const pct = Math.max(6, Math.round((c.gross / maxCraftGross) * 100));
                return (
                  <div key={c.craft} className="space-y-1">
                    <div className="flex justify-between gap-2">
                      <span className="font-semibold text-ink">
                        {c.craft}{' '}
                        <span className="font-normal text-ink-muted">
                          ({c.bookings} đơn · {c.guests} khách)
                        </span>
                      </span>
                      <span className="font-mono font-bold text-accent tabular-nums">
                        {formatVND(c.gross)}
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-surface-muted overflow-hidden">
                      <div
                        className="h-full rounded-full bg-accent"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Weekly Ranking + Anti-Cheat Flags */}
      <div className="rounded-2xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-soft)]">
        <div className="px-6 py-4 border-b border-border-warm flex items-center justify-between gap-2">
          <h3 className="font-display font-bold text-lg text-ink">
            Bảng xếp hạng tuần &amp; Giám sát chống gian lận
          </h3>
          <span className="font-mono text-[11px] text-ink-muted">
            0,4 × Social + 0,6 × Experience
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-cream border-b border-border-warm text-ink-muted">
                <th className="py-3 px-4">Hạng</th>
                <th className="py-3 px-4">Làng nghề</th>
                <th className="py-3 px-4 text-right">Social (40%)</th>
                <th className="py-3 px-4 text-right">Experience (60%)</th>
                <th className="py-3 px-4 text-right">Tổng điểm</th>
                <th className="py-3 px-4">Trạng thái tương tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-warm/70">
              {rankings.map((r) => (
                <tr key={r.provider.id}>
                  <td className="py-3 px-4 font-mono font-bold text-ink">
                    <span className="inline-flex items-center gap-1">
                      {r.rank === 1 && <Award className="w-3.5 h-3.5 text-gold" />}
                      #{r.rank}
                    </span>
                  </td>
                  <td className="py-3 px-4 font-semibold text-ink">{r.provider.business_name}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{r.social_score}</td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">{r.experience_score}</td>
                  <td className="py-3 px-4 text-right font-mono font-bold text-accent tabular-nums">
                    {r.weekly_score}
                  </td>
                  <td className="py-3 px-4">
                    {r.anti_cheat_flags && r.anti_cheat_flags.length > 0 ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-warning-soft text-warning-strong font-semibold">
                        <ShieldAlert className="w-3 h-3" />
                        {r.anti_cheat_flags.join(', ')}
                      </span>
                    ) : (
                      <StatusPill status="active" label="Hợp lệ" />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* AI Assistant Token Usage */}
      {aiUsage && (
        <div className="rounded-2xl border border-border-warm bg-surface p-6 shadow-[var(--shadow-soft)] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display font-bold text-lg text-ink flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-accent" />
              <span>AI Assistant · Thống kê token ({aiUsage.days} ngày)</span>
            </h3>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                aiUsage.ai_enabled
                  ? 'bg-success-soft text-success-strong'
                  : 'bg-surface-muted text-ink-muted'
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
                  className="h-full rounded-full bg-accent transition-all"
                  style={{
                    width: `${Math.min(
                      100,
                      Math.round(
                        ((Number(aiUsage.today_tokens || 0)) /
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
                      <span className="font-mono text-[11px] text-ink-body truncate">{f.feature}</span>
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
            <div className="overflow-x-auto pt-2">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="bg-cream border-b border-border-warm text-ink-muted">
                    <th className="py-2 px-3">Ngày</th>
                    <th className="py-2 px-3 text-right">Lượt gọi</th>
                    <th className="py-2 px-3 text-right">Token vào</th>
                    <th className="py-2 px-3 text-right">Token ra</th>
                    <th className="py-2 px-3 text-right">Tổng token</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border-warm/60">
                  {(aiUsage.by_day || []).slice(-7).map((d: any) => (
                    <tr key={d.date}>
                      <td className="py-2 px-3 font-mono">{d.date}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{d.requests}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{d.input_tokens}</td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums">{d.output_tokens}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-accent tabular-nums">
                        {d.total_tokens}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
