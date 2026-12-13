import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { StatusPill } from '../ui';

export function BookingsManagementTab() {
  const { requestMfaCode } = useAdminAuth();
  const [bookings, setBookings] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const q = statusFilter ? `?status=${encodeURIComponent(statusFilter)}` : '';
    const res = await adminFetch(`/api/v1/admin/bookings${q}`);
    setBookings(res.data || []);
  }, [statusFilter]);

  useEffect(() => {
    load();
  }, [load]);

  const handleConfirmPayment = async (booking: any) => {
    const mfa = await requestMfaCode(`Xác nhận thanh toán đơn ${booking.code}`);
    if (!mfa) return;
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/bookings/${booking.id}/confirm-payment`, {
        method: 'POST',
        mfaToken: mfa,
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
    }
  };

  const handleRunSweeper = async () => {
    const res = await adminFetch('/api/v1/admin/jobs/run', { method: 'POST' });
    setMsg({
      ok: true,
      text: `Đã chạy job định kỳ: ${res.expired_holds} đơn hết hạn giữ chỗ, ${res.refunds_processed} hoàn tiền đã xử lý.`,
    });
    await load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-2xl text-[#2C221A]">
            Đơn đặt & Thanh toán
          </h2>
          <p className="mt-1 text-sm text-[#6C5E52] max-w-2xl">
            Chỉ Super Admin mới có quyền xác nhận thanh toán thủ công (yêu cầu MFA TOTP và ghi Audit Log).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="h-9 px-3 rounded-lg bg-[#FFFDF8] border border-[#DDD1BE] text-xs"
          >
            <option value="">Tất cả trạng thái</option>
            <option value="pending">Chờ thanh toán</option>
            <option value="confirmed">Đã xác nhận</option>
            <option value="checked_in">Đã check-in</option>
            <option value="completed">Hoàn tất</option>
            <option value="expired">Hết hạn</option>
            <option value="cancelled">Đã hủy</option>
            <option value="refunded">Đã hoàn tiền</option>
          </select>
          <button
            type="button"
            onClick={handleRunSweeper}
            className="h-9 px-3.5 rounded-lg border border-[#DDD1BE] bg-[#FFFDF8] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#AD421E]" />
            <span>Quét giữ chỗ hết hạn</span>
          </button>
        </div>
      </div>

      {msg && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs border ${
            msg.ok
              ? 'bg-[#DCFCE7] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FEE2E2] border-[#FCA5A5] text-[#991B1B]'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] shadow-[var(--shadow-soft)]">
        <table className="w-full text-left text-xs border-collapse">
          <thead>
            <tr className="bg-[#F7F0E3] border-b border-[#E4DAC9] text-[#6C5E52]">
              <th className="py-3 px-4">Mã đơn</th>
              <th className="py-3 px-4">Khách hàng</th>
              <th className="py-3 px-4">Tour / Làng nghề</th>
              <th className="py-3 px-4 text-right">Tổng tiền</th>
              <th className="py-3 px-4">Trạng thái</th>
              <th className="py-3 px-4 text-right">Thao tác</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EFE6D6]">
            {bookings.map((b) => (
              <tr key={b.id}>
                <td className="py-3 px-4 font-mono font-bold whitespace-nowrap">{b.code}</td>
                <td className="py-3 px-4">
                  <p className="font-medium text-[#2C221A]">{b.visitor_name}</p>
                  <p className="text-[11px] text-[#6C5E52] font-mono">
                    {b.visitor_phone} · {b.guests} khách
                  </p>
                </td>
                <td className="py-3 px-4">
                  <p className="font-medium">{b.tour_title}</p>
                  <p className="text-[11px] text-[#6C5E52]">{b.provider_name}</p>
                </td>
                <td className="py-3 px-4 text-right font-mono font-semibold whitespace-nowrap">
                  {formatVND(b.total_price ?? b.total_amount)}
                </td>
                <td className="py-3 px-4">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <StatusPill status={b.status} />
                    <StatusPill status={b.payment_status} />
                  </div>
                </td>
                <td className="py-3 px-4 text-right">
                  {b.status === 'pending' ? (
                    <button
                      type="button"
                      onClick={() => handleConfirmPayment(b)}
                      className="px-3 py-1.5 rounded-lg bg-[#166534] hover:bg-[#14532D] text-white text-xs font-medium inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Xác nhận thanh toán</span>
                    </button>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-[11px] text-[#6C5E52]">
                      <Clock className="w-3 h-3" /> Đã xử lý
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {bookings.length === 0 && (
          <p className="px-4 py-10 text-center text-sm text-[#6C5E52]">
            Không có đơn nào khớp bộ lọc hiện tại.
          </p>
        )}
      </div>
    </div>
  );
}
