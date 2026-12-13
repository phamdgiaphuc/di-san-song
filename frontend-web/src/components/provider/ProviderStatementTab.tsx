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
      <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-xl text-[#2C221A]">
            Sao kê đối soát & Thanh toán làng nghề
          </h2>
          <p className="text-xs text-[#6C5E52] mt-1">
            Tài khoản nhận: {provider.bankName} · {provider.bankAccount} ({provider.bankOwner}) ·
            Chiết khấu nền tảng theo cấu hình: <strong className="font-mono">{provider.commissionRate}%</strong>
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadCsv}
          className="px-4 py-2 rounded-lg bg-[#AD421E] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Download className="w-4 h-4" />
          <span>Xuất CSV (UTF-8)</span>
        </button>
      </div>

      <div className="overflow-x-auto rounded-xl border border-[#E4DAC9] bg-[#FFFDF8]">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-[#F7F0E3] border-b border-[#E4DAC9] text-[#6C5E52]">
              <th className="py-3 px-4">Mã đơn</th>
              <th className="py-3 px-4">Ngày</th>
              <th className="py-3 px-4">Trải nghiệm</th>
              <th className="py-3 px-4">Khách hàng</th>
              <th className="py-3 px-4 text-right">Tổng thu</th>
              <th className="py-3 px-4 text-right">Phí ({provider.commissionRate}%)</th>
              <th className="py-3 px-4 text-right">Thực nhận</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFE6D6]">
            {metrics.statementRows.map((row) => (
              <tr key={row.bookingId}>
                <td className="py-3 px-4 font-mono font-semibold">{row.bookingCode}</td>
                <td className="py-3 px-4 font-mono text-[#6C5E52]">{row.date}</td>
                <td className="py-3 px-4">{row.tourTitle}</td>
                <td className="py-3 px-4">
                  {row.visitorName} ({row.guests})
                </td>
                <td className="py-3 px-4 text-right font-mono">{formatVND(row.grossAmount)}</td>
                <td className="py-3 px-4 text-right font-mono text-[#B91C1C]">
                  -{formatVND(row.platformFee)}
                </td>
                <td className="py-3 px-4 text-right font-mono font-semibold text-[#166534]">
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
