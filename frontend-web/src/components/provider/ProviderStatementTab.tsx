import React from 'react';
import { Building2, Download, Receipt } from 'lucide-react';
import type { Provider } from '../../types/domain';
import {
  buildStatementCsv,
  formatVND,
  type ProviderDashboardMetrics,
} from '../../utils/business';
import { BOOKING_STATUS_META } from '../../utils/workflow';

export function ProviderStatementTab({
  provider,
  metrics,
}: {
  provider: Provider;
  metrics: ProviderDashboardMetrics;
}) {
  const handleDownloadCsv = () => {
    const csv = buildStatementCsv(metrics.statementRows, provider.commissionRate);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `sao-ke-${provider.id.slice(-6)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6">
      {/* Financial Header & Bank Payout Info */}
      <div className="rounded-2xl border border-border-warm bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display font-bold text-xl text-ink flex items-center gap-2">
            <Receipt className="w-5 h-5 text-accent" />
            <span>Sao kê đối soát &amp; Giải ngân làng nghề</span>
          </h2>
          <p className="text-xs text-ink-muted inline-flex flex-wrap items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-accent" />
            <span>
              Tài khoản thụ hưởng: <strong className="text-ink">{provider.bankName}</strong> ·{' '}
              <span className="font-mono text-ink">{provider.bankAccount}</span> ({provider.bankOwner})
              · Phí nền tảng <strong className="font-mono text-accent">{provider.commissionRate}%</strong>
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadCsv}
          className="px-4 min-h-11 py-2.5 rounded-xl bg-moss hover:bg-moss-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Tải bảng sao kê CSV (UTF-8)</span>
        </button>
      </div>

      {/* Summary Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <p className="text-xs font-semibold text-ink-muted">Tổng thu gộp (Đã thanh toán)</p>
          <p className="mt-2 font-mono font-bold text-2xl text-ink tabular-nums">
            {formatVND(metrics.grossRevenue)}
          </p>
        </div>
        <div className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]">
          <p className="text-xs font-semibold text-ink-muted">
            Phí vận hành nền tảng ({provider.commissionRate}%)
          </p>
          <p className="mt-2 font-mono font-bold text-2xl text-danger tabular-nums">
            -{formatVND(metrics.platformFee)}
          </p>
        </div>
        <div className="rounded-2xl border border-moss-border bg-moss-soft/70 p-5 shadow-[var(--shadow-soft)]">
          <p className="text-xs font-semibold text-moss">
            Thực nhận về xưởng ({100 - provider.commissionRate}%)
          </p>
          <p className="mt-2 font-mono font-bold text-2xl text-success-strong tabular-nums">
            {formatVND(metrics.netPayout)}
          </p>
        </div>
      </div>

      {/* Statement Ledger Table */}
      <div className="rounded-2xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-soft)]">
        <div
          className="max-h-[480px] overflow-auto heritage-scroll heritage-scroll-x"
          tabIndex={0}
          role="region"
          aria-label="Bảng sao kê đối soát"
        >
          <table className="w-full text-left border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-cream border-b border-border-warm shadow-[0_1px_0_var(--color-border-warm)]">
              <tr className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                <th className="py-3.5 px-4 whitespace-nowrap">Mã đơn</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Ngày</th>
                <th className="py-3.5 px-4">Trải nghiệm</th>
                <th className="py-3.5 px-4">Khách hàng</th>
                <th className="py-3.5 px-4 whitespace-nowrap">Trạng thái</th>
                <th className="py-3.5 px-4 text-right whitespace-nowrap">Giữ lại (Thu gộp)</th>
                <th className="py-3.5 px-4 text-right whitespace-nowrap">Phí ({provider.commissionRate}%)</th>
                <th className="py-3.5 px-4 text-right whitespace-nowrap">Thực nhận</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-warm/70">
              {metrics.statementRows.map((row) => {
                const stMeta = BOOKING_STATUS_META[row.status];
                return (
                  <tr key={row.bookingId} className="hover:bg-surface-muted/45 transition-colors">
                    <td className="py-3.5 px-4 font-mono font-bold text-ink whitespace-nowrap">{row.bookingCode}</td>
                    <td className="py-3.5 px-4 font-mono text-ink-muted whitespace-nowrap">{row.date}</td>
                    <td className="py-3.5 px-4 font-medium text-ink">{row.tourTitle}</td>
                    <td className="py-3.5 px-4 text-ink-body">
                      {row.visitorName} ({row.guests} khách)
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${stMeta?.cls || ''}`}
                      >
                        {stMeta?.label || row.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-ink whitespace-nowrap">
                      {formatVND(row.grossAmount)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-danger whitespace-nowrap">
                      -{formatVND(row.platformFee)}
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono font-bold tabular-nums text-success-strong whitespace-nowrap">
                      {formatVND(row.netPayout)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {metrics.statementRows.length === 0 && (
          <p className="py-12 text-center text-sm text-ink-muted">
            Chưa phát sinh giao dịch đã thanh toán trong kỳ đối soát.
          </p>
        )}
      </div>
    </div>
  );
}
