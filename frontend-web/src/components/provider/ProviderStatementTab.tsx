import React from 'react';
import { Building2, Download, Percent, Receipt, Wallet } from 'lucide-react';
import type { Provider } from '../../types/domain';
import {
  buildStatementCsv,
  formatVND,
  type ProviderDashboardMetrics,
} from '../../utils/business';
import { BOOKING_STATUS_META } from '../../utils/workflow';
import {
  DataTable,
  StatCard,
  StatusBadge,
  type BadgeTone,
} from '../ui/DesignSystem';
import { LucianCopyButton } from '../lucian/LucianCopyButton';

const STATEMENT_BADGE_TONE: Record<
  ProviderDashboardMetrics['statementRows'][number]['status'],
  BadgeTone
> = {
  pending: 'warning',
  confirmed: 'moss',
  checked_in: 'info',
  completed: 'success',
  cancelled: 'neutral',
  expired: 'danger',
  no_show: 'neutral',
  refunded: 'info',
};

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

  const totals = metrics.statementRows.reduce(
    (acc, row) => ({
      gross: acc.gross + row.grossAmount,
      fee: acc.fee + row.platformFee,
      net: acc.net + row.netPayout,
    }),
    { gross: 0, fee: 0, net: 0 }
  );

  return (
    <div className="space-y-6">
      {/* Financial Header & Bank Payout Info */}
      <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)] flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <h2 className="font-display font-bold text-xl text-ink flex items-center gap-2">
            <Receipt className="w-5 h-5 text-accent" aria-hidden="true" />
            <span>Sao kê đối soát &amp; Giải ngân làng nghề</span>
          </h2>
          <p className="text-xs text-ink-muted inline-flex flex-wrap items-center gap-1.5">
            <Building2 className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            <span>
              Tài khoản thụ hưởng: <strong className="text-ink">{provider.bankName}</strong> ·{' '}
              <span className="inline-flex items-center gap-1 font-mono text-ink align-middle">
                <span>{provider.bankAccount}</span>
                <LucianCopyButton
                  value={provider.bankAccount}
                  label="Sao chép số tài khoản"
                  copiedLabel="Đã chép"
                  compact
                />
              </span>{' '}
              ({provider.bankOwner})
              · Phí nền tảng <strong className="font-mono text-accent">{provider.commissionRate}%</strong>
            </span>
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownloadCsv}
          className="px-4 min-h-11 py-2.5 rounded-xl bg-moss hover:bg-moss-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs shrink-0 cursor-pointer"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          <span>Tải bảng sao kê CSV (UTF-8)</span>
        </button>
      </div>

      {/* Summary Totals */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <StatCard
          label="Tổng thu gộp (Đã thanh toán)"
          value={<span className="whitespace-nowrap">{formatVND(metrics.grossRevenue)}</span>}
          tone="crimson"
          icon={<Receipt className="w-4 h-4" />}
          hint={`${metrics.statementRows.length} giao dịch đã ghi nhận`}
        />
        <StatCard
          label={`Phí vận hành nền tảng (${provider.commissionRate}%)`}
          value={
            <span className="text-danger whitespace-nowrap">
              -{formatVND(metrics.platformFee)}
            </span>
          }
          tone="gold"
          icon={<Percent className="w-4 h-4" />}
          hint="Khấu trừ trước khi giải ngân về xưởng"
        />
        <StatCard
          label={`Thực nhận về xưởng (${100 - provider.commissionRate}%)`}
          value={
            <span className="text-success-strong whitespace-nowrap">
              {formatVND(metrics.netPayout)}
            </span>
          }
          tone="moss"
          icon={<Wallet className="w-4 h-4" />}
          hint="Số tiền chuyển về tài khoản thụ hưởng"
        />
      </div>

      {/* Desktop Statement Ledger Table */}
      <div className="hidden md:block">
        <DataTable
          headers={[
            { key: 'code', label: 'Mã đơn' },
            { key: 'date', label: 'Ngày' },
            { key: 'tour', label: 'Trải nghiệm' },
            { key: 'customer', label: 'Khách hàng' },
            { key: 'status', label: 'Trạng thái' },
            { key: 'gross', label: 'Giữ lại (Thu gộp)', align: 'right' },
            { key: 'fee', label: `Phí (${provider.commissionRate}%)`, align: 'right' },
            { key: 'net', label: 'Thực nhận', align: 'right' },
          ]}
          ariaLabel="Bảng sao kê đối soát giao dịch"
          footer={
            <tr>
              <td
                colSpan={5}
                className="px-4 py-3.5 text-xs font-bold text-ink"
              >
                Tổng cộng ({metrics.statementRows.length} giao dịch)
              </td>
              <td className="px-4 py-3.5 text-right font-mono text-xs font-bold text-ink tabular-nums whitespace-nowrap">
                {formatVND(totals.gross)}
              </td>
              <td className="px-4 py-3.5 text-right font-mono text-xs font-bold text-danger tabular-nums whitespace-nowrap">
                -{formatVND(totals.fee)}
              </td>
              <td className="px-4 py-3.5 text-right font-mono text-xs font-bold text-success-strong tabular-nums whitespace-nowrap">
                {formatVND(totals.net)}
              </td>
            </tr>
          }
          empty={
            metrics.statementRows.length === 0 ? (
              <p className="py-12 text-center text-sm text-ink-muted">
                Chưa phát sinh giao dịch đã thanh toán trong kỳ đối soát.
              </p>
            ) : undefined
          }
        >
          {metrics.statementRows.map((row) => {
            const stMeta = BOOKING_STATUS_META[row.status];
            return (
              <tr
                key={row.bookingId}
                className="hover:bg-surface-muted/45 transition-colors"
              >
                <td className="px-4 py-3.5 font-mono text-xs font-bold text-ink whitespace-nowrap tabular-nums">
                  {row.bookingCode}
                </td>
                <td className="px-4 py-3.5 font-mono text-xs text-ink-muted whitespace-nowrap tabular-nums">
                  {row.date}
                </td>
                <td className="px-4 py-3.5 text-xs font-medium text-ink">{row.tourTitle}</td>
                <td className="px-4 py-3.5 text-xs text-ink-body">
                  {row.visitorName}{' '}
                  <span className="text-ink-muted tabular-nums">({row.guests} khách)</span>
                </td>
                <td className="px-4 py-3.5 whitespace-nowrap">
                  <StatusBadge tone={STATEMENT_BADGE_TONE[row.status] || 'neutral'} dot>
                    {stMeta?.label || row.status}
                  </StatusBadge>
                </td>
                <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-ink whitespace-nowrap">
                  {formatVND(row.grossAmount)}
                </td>
                <td className="px-4 py-3.5 text-right font-mono text-xs tabular-nums text-danger whitespace-nowrap">
                  -{formatVND(row.platformFee)}
                </td>
                <td className="px-4 py-3.5 text-right font-mono text-xs font-bold tabular-nums text-success-strong whitespace-nowrap">
                  {formatVND(row.netPayout)}
                </td>
              </tr>
            );
          })}
        </DataTable>
      </div>

      {/* Mobile Card-Based Statement Ledger */}
      <div className="md:hidden space-y-3">
        {metrics.statementRows.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface py-10 px-4 text-center text-sm text-ink-muted">
            Chưa phát sinh giao dịch đã thanh toán trong kỳ đối soát.
          </div>
        ) : (
          <>
            {metrics.statementRows.map((row) => {
              const stMeta = BOOKING_STATUS_META[row.status];
              return (
                <article
                  key={row.bookingId}
                  className="rounded-2xl border border-border bg-surface p-4 space-y-3 shadow-[var(--shadow-soft)]"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="px-2 py-0.5 rounded-md bg-cream border border-border font-mono text-xs font-bold text-ink tabular-nums">
                      {row.bookingCode}
                    </span>
                    <span className="font-mono text-[11px] text-ink-muted tabular-nums">
                      {row.date}
                    </span>
                  </div>
                  <div className="space-y-1">
                    <p className="font-display font-bold text-sm text-ink leading-snug">
                      {row.tourTitle}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {row.visitorName}{' '}
                      <span className="tabular-nums">({row.guests} khách)</span>
                    </p>
                  </div>
                  <div>
                    <StatusBadge tone={STATEMENT_BADGE_TONE[row.status] || 'neutral'} dot>
                      {stMeta?.label || row.status}
                    </StatusBadge>
                  </div>
                  <dl className="grid grid-cols-3 gap-2 rounded-xl border border-border bg-canvas p-3 text-center">
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        Thu gộp
                      </dt>
                      <dd className="mt-0.5 font-mono text-xs font-bold text-ink tabular-nums">
                        {formatVND(row.grossAmount)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        Phí
                      </dt>
                      <dd className="mt-0.5 font-mono text-xs font-bold text-danger tabular-nums">
                        -{formatVND(row.platformFee)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[10px] font-semibold uppercase tracking-wider text-ink-muted">
                        Thực nhận
                      </dt>
                      <dd className="mt-0.5 font-mono text-xs font-bold text-success-strong tabular-nums">
                        {formatVND(row.netPayout)}
                      </dd>
                    </div>
                  </dl>
                </article>
              );
            })}
            <div className="rounded-2xl border border-moss-border bg-moss-soft/70 p-4 flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-moss">
              <span>Tổng thực nhận ({metrics.statementRows.length} giao dịch)</span>
              <span className="font-mono text-sm font-bold text-success-strong tabular-nums">
                {formatVND(totals.net)}
              </span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
