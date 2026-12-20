import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Clock, RefreshCw, Search } from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { AlertNotice, EmptyState, PageHeader, StatusPill } from '../ui';

const CANCEL_REASON_LABEL: Record<string, string> = {
  customer: 'Khách hủy',
  tour_deleted: 'Xóa tour',
  tour_archived: 'Lưu trữ tour',
  tour_suspended: 'Tạm đình chỉ tour',
  provider_cancel: 'Hủy từ làng nghề',
  user_deleted: 'Xóa tài khoản',
};

export function BookingsManagementTab() {
  const { confirmAction } = useAdminAuth();
  const [bookings, setBookings] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const q = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
      const res = await adminFetch(`/api/v1/admin/bookings${q}`);
      setBookings(res.data || []);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Không tải được danh sách đơn đặt.' });
    }
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const filteredBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return bookings;
    return bookings.filter(
      (b) =>
        (b.code || '').toLowerCase().includes(q) ||
        (b.visitor_name || '').toLowerCase().includes(q) ||
        (b.visitor_phone || '').toLowerCase().includes(q) ||
        (b.tour_title || '').toLowerCase().includes(q) ||
        (b.provider_name || '').toLowerCase().includes(q)
    );
  }, [bookings, search]);

  const handleConfirmPayment = async (booking: any) => {
    if (busyKey) return;
    if (!(await confirmAction(`Xác nhận thanh toán thủ công đơn ${booking.code}`))) return;
    setBusyKey(booking.id);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/bookings/${booking.id}/confirm-payment`, {
        method: 'POST',
        body: JSON.stringify({
          note: 'Super Admin đối soát chuyển khoản thành công',
          allow_expired_override: false,
        }),
      });
      setMsg({
        ok: true,
        text: `Đã xác nhận thanh toán đơn ${booking.code} và phát hành mã QR check-in ES256.`,
      });
      await load();
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Xác nhận thanh toán thất bại.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRunSweeper = async () => {
    if (busyKey) return;
    setBusyKey('sweeper');
    setMsg(null);
    try {
      const res = await adminFetch('/api/v1/admin/jobs/run', { method: 'POST' });
      if (res.status === 'skipped') {
        setMsg({ ok: true, text: 'Job định kỳ đang chạy ở phiên khác, vui lòng thử lại sau giây lát.' });
        return;
      }
      setMsg({
        ok: true,
        text: `Đã chạy job định kỳ: thu hồi ${res.expired_holds} đơn quá hạn giữ chỗ 15p, xử lý ${res.refunds_processed} hoàn tiền.`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Chạy job định kỳ thất bại.' });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Tài chính & Đặt chỗ"
        title="Đơn đặt & Đối soát thanh toán"
        description="Xác nhận thanh toán chuyển khoản thủ công (chỉ dành cho Super Admin, tự động ghi Audit Log)."
        actions={
          <button
            type="button"
            disabled={busyKey === 'sweeper'}
            onClick={handleRunSweeper}
            className="h-10 px-3.5 rounded-xl border border-border bg-canvas hover:border-accent disabled:opacity-50 text-xs font-semibold text-ink inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-accent" />
            <span>Quét giữ chỗ hết hạn</span>
          </button>
        }
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {/* Search & Status Filter Toolbar */}
      <div className="rounded-2xl border border-border-warm bg-surface p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[var(--shadow-soft)]">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm mã DSS-XXXXXX, khách hàng, SĐT, tour..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-canvas border border-border text-xs text-ink"
          />
        </div>

        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Lọc trạng thái đơn"
            className="h-10 px-3 rounded-xl bg-canvas border border-border text-xs font-medium text-ink cursor-pointer"
          >
            <option value="">Tất cả trạng thái ({bookings.length})</option>
            <option value="pending">Chờ thanh toán</option>
            <option value="confirmed">Đã xác nhận</option>
            <option value="checked_in">Đã check-in</option>
            <option value="completed">Hoàn tất</option>
            <option value="expired">Hết hạn</option>
            <option value="cancelled">Đã hủy</option>
            <option value="no_show">Vắng mặt</option>
            <option value="refunded">Đã hoàn tiền</option>
          </select>
        </div>
      </div>

      {filteredBookings.length === 0 ? (
        <EmptyState
          title="Không có đơn đặt nào khớp bộ lọc"
          hint="Thử đổi trạng thái lọc hoặc xóa từ khóa tìm kiếm."
        />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-border-warm bg-surface shadow-[var(--shadow-soft)]">
          <table className="w-full text-left text-xs border-collapse">
            <thead>
              <tr className="bg-cream border-b border-border-warm text-ink-muted">
                <th className="py-3.5 px-4">Mã đơn</th>
                <th className="py-3.5 px-4">Khách hàng</th>
                <th className="py-3.5 px-4">Trải nghiệm / Làng nghề</th>
                <th className="py-3.5 px-4 text-right">Tổng tiền</th>
                <th className="py-3.5 px-4">Trạng thái</th>
                <th className="py-3.5 px-4 text-right">Thao tác đối soát</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border-warm/70">
              {filteredBookings.map((b) => (
                <tr key={b.id}>
                  <td className="py-3.5 px-4 font-mono font-bold text-ink whitespace-nowrap">
                    {b.code}
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-semibold text-ink">{b.visitor_name}</p>
                    <p className="text-[11px] text-ink-muted font-mono mt-0.5">
                      {b.visitor_phone} · {b.guests} khách
                    </p>
                  </td>
                  <td className="py-3.5 px-4">
                    <p className="font-medium text-ink">{b.tour_title}</p>
                    <p className="text-[11px] text-ink-muted mt-0.5">{b.provider_name}</p>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono font-bold text-ink tabular-nums whitespace-nowrap">
                    {formatVND(b.total_price ?? b.total_amount)}
                  </td>
                  <td className="py-3.5 px-4">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusPill status={b.status} />
                        {!(b.status === 'refunded' && b.payment_status === 'refunded') && (
                          <StatusPill status={b.payment_status} />
                        )}
                      </div>
                      {(b.cancelled_reason || b.refund_amount > 0 || b.payment_status === 'non_refundable') && (
                        <p className="text-[11px] text-ink-muted leading-snug">
                          {b.cancelled_reason
                            ? CANCEL_REASON_LABEL[b.cancelled_reason] || b.cancelled_reason
                            : ''}
                          {b.cancelled_reason && (b.refund_amount > 0 || b.payment_status === 'non_refundable')
                            ? ' · '
                            : ''}
                          {b.refund_amount > 0 ? (
                            <>
                              Hoàn: <span className="font-mono font-semibold text-teal">{formatVND(b.refund_amount)}</span>
                              {b.retained_amount > 0 && (
                                <>
                                  {' '}· Giữ lại:{' '}
                                  <span className="font-mono font-semibold text-ink">
                                    {formatVND(b.retained_amount)}
                                  </span>
                                </>
                              )}
                            </>
                          ) : b.payment_status === 'non_refundable' ? (
                            <span>Giữ lại 100% (hủy &lt;24h)</span>
                          ) : null}
                        </p>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    {b.status === 'pending' ? (
                      <button
                        type="button"
                        disabled={busyKey === b.id}
                        onClick={() => handleConfirmPayment(b)}
                        className="px-3.5 min-h-9 py-1.5 rounded-xl bg-success-strong hover:bg-success-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap shadow-2xs cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Xác nhận đã thu</span>
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted">
                        <Clock className="w-3 h-3" /> Đã xử lý
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
