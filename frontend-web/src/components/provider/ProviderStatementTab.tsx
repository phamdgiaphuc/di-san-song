import React from 'react';
import { Download } from 'lucide-react';
import type { Provider } from '../../types/domain';
import {
  buildStatementCsv,
  formatVND,
  type ProviderDashboardMetrics,
} from '../../utils/business';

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
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-border-warm bg-surface p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-xl text-ink">
            Sao kê đối soát & Thanh toán làng nghề
          </h2>
          <p className="text-xs text-ink-muted mt-1">
            Tài khoản nhận: {provider.bankName} · {provider.bankAccount} ({provider.bankOwner}) ·
            Chiết khấu nền tảng theo cấu hình: <strong className="font-mono">{provider.commissionRate}%</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadCsv}
          className="px-4 min-h-11 py-2 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Xuất CSV (UTF-8)</span>
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-border-warm bg-surface">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-cream border-b border-border-warm text-ink-muted">
              <th className="py-3 px-4">Mã đơn</th>
              <th className="py-3 px-4">Ngày</th>
              <th className="py-3 px-4">Trải nghiệm</th>
              <th className="py-3 px-4">Khách hàng</th>
              <th className="py-3 px-4 text-right">Tổng thu</th>
              <th className="py-3 px-4 text-right">Phí ({provider.commissionRate}%)</th>
              <th className="py-3 px-4 text-right">Thực nhận</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-parchment">
            {metrics.statementRows.map((row) => (
              <tr key={row.bookingId}>
                <td className="py-3 px-4 font-mono font-semibold">{row.bookingCode}</td>
                <td className="py-3 px-4 font-mono text-ink-muted">{row.date}</td>
                <td className="py-3 px-4">{row.tourTitle}</td>
                <td className="py-3 px-4">
                  {row.visitorName} ({row.guests})
                </td>
                <td className="py-3 px-4 text-right font-mono">{formatVND(row.grossAmount)}</td>
                <td className="py-3 px-4 text-right font-mono text-danger-strong">
                  -{formatVND(row.platformFee)}
                </td>
                <td className="py-3 px-4 text-right font-mono font-semibold text-success-strong">
                  {formatVND(row.netPayout)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
