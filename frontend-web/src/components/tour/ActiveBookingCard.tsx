import React from 'react';
import { CreditCard, ExternalLink } from 'lucide-react';
import { formatVND } from '../../utils/business';
import { BOOKING_STATUS_META } from '../../utils/workflow';
import { QrCodeSvg } from '../HeritageVisuals';

import { HoldCountdown } from './HoldCountdown';
import type { Booking } from '../../types/domain';

interface ActiveBookingCardProps {
  activeBooking: Booking;
  onNavigate: (to: string) => void;
  setActiveBookingId: React.Dispatch<React.SetStateAction<string>>;
}

export function ActiveBookingCard({
  activeBooking,
  onNavigate,
  setActiveBookingId,
}: ActiveBookingCardProps) {
  return (
<div className="mt-5 space-y-4">
  <div className="flex items-center justify-between">
    <span className="font-mono text-sm font-bold text-ink">
      {activeBooking.code}
    </span>
    <span
      className={`px-2.5 py-1 rounded-full text-xs font-medium ${
        BOOKING_STATUS_META[activeBooking.status]?.cls || ''
      }`}
    >
      {BOOKING_STATUS_META[activeBooking.status]?.label || activeBooking.status}
    </span>
  </div>

  {activeBooking.status === 'pending' && (
    <div className="rounded-xl border border-warning-border bg-warning-soft p-4 space-y-3 text-sm">
      <div className="flex items-center justify-between text-xs">
        <span className="text-warning font-medium">Thời gian giữ chỗ còn lại:</span>
        <HoldCountdown expiresAt={activeBooking.holdExpiresAt} />
      </div>
      <p className="text-xs text-ink-muted leading-relaxed">
        Theo quy định bảo mật, khách hàng không tự xác nhận thanh toán. Vui lòng thanh
        toán qua cổng thanh toán bên dưới (hoặc chờ Super Admin đối soát chuyển khoản).
      </p>
      <div className="flex flex-col items-center gap-2 py-2 bg-white rounded-lg border border-border-warm">
        <QrCodeSvg
          value={`VIETQR:${activeBooking.orderRef || activeBooking.code}:${activeBooking.totalAmount}`}
          size={140}
        />
        <span className="font-mono text-xs text-ink">
          {formatVND(activeBooking.totalAmount)} · Nội dung: {activeBooking.code}
        </span>
      </div>
      {activeBooking.paymentUrl && activeBooking.orderRef ? (
        <button
          type="button"
          onClick={() =>
            onNavigate(`/dev/mock-pay?order_ref=${encodeURIComponent(activeBooking.orderRef!)}`)
          }
          className="w-full h-11 rounded-lg bg-accent hover:bg-accent-hover text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
        >
          <CreditCard className="w-4 h-4" />
          <span>Thanh toán qua Cổng thanh toán (Dev)</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </button>
      ) : (
        <p className="text-xs text-ink-muted bg-canvas border border-border-warm rounded-lg px-3 py-2">
          Sau khi chuyển khoản đúng số tiền và nội dung{' '}
          <strong className="font-mono text-ink">{activeBooking.code}</strong>, hệ thống
          hoặc Super Admin sẽ xác nhận thanh toán và cấp mã QR Check-in cho bạn.
        </p>
      )}
    </div>
  )}

  {activeBooking.status === 'confirmed' && activeBooking.checkinToken && (
    <div className="rounded-xl border border-success-border bg-success-soft p-4 text-center space-y-3">
      <p className="text-sm font-semibold text-success-strong">
        Đã xác nhận thanh toán · Xuất trình mã QR khi đến xưởng
      </p>
      <div className="flex justify-center">
        <QrCodeSvg value={activeBooking.checkinToken} size={168} />
      </div>
      <p className="font-mono text-xs text-ink-muted">
        Mã đơn: {activeBooking.code} (QR ký số ES256 dùng 1 lần)
      </p>
    </div>
  )}

  <div className="flex gap-2">
    <button
      type="button"
      onClick={() => onNavigate('/journey')}
      className="flex-1 h-10 rounded-lg border border-border bg-canvas text-sm font-medium text-ink cursor-pointer"
    >
      Xem Hành trình
    </button>
    <button
      type="button"
      onClick={() => setActiveBookingId(null)}
      className="px-4 h-10 rounded-lg border border-border text-xs text-ink-muted cursor-pointer"
    >
      Đặt suất khác
    </button>
  </div>
</div>
  );
}
