import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  ExternalLink,
  Info,
  Lock,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { formatVND } from '../../utils/business';
import { useTripleClick } from '../../utils/useTripleClick';
import {
  BOOKING_STATUS_META,
  formatHoursRemainingVi,
  getSlotRefundTier,
  resolveBookingSlotSnapshot,
} from '../../utils/workflow';
import { QrCodeSvg } from '../QrCodeSvg';
import { Button, StatusBadge } from '../ui/DesignSystem';
import { HoldCountdown } from './HoldCountdown';
import type { Booking } from '../../types/domain';

interface ActiveBookingCardProps {
  activeBooking: Booking;
  onNavigate: (to: string) => void;
  setActiveBookingId: React.Dispatch<React.SetStateAction<string | null>>;
}

export function ActiveBookingCard({
  activeBooking,
  onNavigate,
  setActiveBookingId,
}: ActiveBookingCardProps) {
  const { data, demoPayBooking, retryBookingPayment } = useApp();
  const [copied, setCopied] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [demoPaying, setDemoPaying] = useState(false);
  const [retryingPayment, setRetryingPayment] = useState(false);
  const [demoMsg, setDemoMsg] = useState<string | null>(null);
  const [holdExpired, setHoldExpired] = useState(
    () =>
      activeBooking.status === 'expired' ||
      (activeBooking.status === 'pending' &&
        Boolean(activeBooking.holdExpiresAt) &&
        new Date(activeBooking.holdExpiresAt).getTime() <= Date.now())
  );

  useEffect(() => {
    setHoldExpired(
      activeBooking.status === 'expired' ||
        (activeBooking.status === 'pending' &&
          Boolean(activeBooking.holdExpiresAt) &&
          new Date(activeBooking.holdExpiresAt).getTime() <= Date.now())
    );
  }, [activeBooking.id, activeBooking.status, activeBooking.holdExpiresAt]);

  const isPaymentLocked = activeBooking.status === 'expired' || (activeBooking.status === 'pending' && holdExpired);
  const bookingSlot = resolveBookingSlotSnapshot(
    activeBooking,
    data.slots.find((s) => s.id === activeBooking.slotId)
  );
  const bookingSlotTier = bookingSlot ? getSlotRefundTier(bookingSlot) : null;

  const handleQrBypass = async () => {
    if (
      activeBooking.status !== 'pending' ||
      activeBooking.canRetryPayment ||
      holdExpired ||
      demoPaying
    ) {
      return;
    }
    setDemoPaying(true);
    setDemoMsg(null);
    const res = await demoPayBooking(activeBooking.id);
    setDemoPaying(false);
    if ('error' in res) {
      setDemoMsg(res.error);
    } else if (res.outcome === 'late_payment') {
      setHoldExpired(true);
      setDemoMsg(
        'Đơn đã quá hạn giữ chỗ và bị khóa thanh toán. Vui lòng chọn lại trải nghiệm và đặt mới.'
      );
    }
  };

  const qrTripleClick = useTripleClick(() => {
    void handleQrBypass();
  });

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  const copyCode = () => {
    navigator.clipboard?.writeText(activeBooking.code).catch(() => undefined);
    setCopied(true);
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopied(false);
    }, 1800);
  };

  const badgeTone =
    activeBooking.status === 'confirmed' || activeBooking.status === 'completed'
      ? 'success'
      : activeBooking.status === 'pending'
        ? 'warning'
        : activeBooking.status === 'cancelled' || activeBooking.status === 'expired'
          ? 'danger'
          : 'info';

  return (
    <div className="mt-5 space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={copyCode}
          title="Sao chép mã đơn"
          className="inline-flex items-center gap-1.5 font-mono text-sm font-bold text-ink hover:text-accent cursor-pointer"
        >
          <span>{activeBooking.code}</span>
          {copied ? (
            <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
          ) : (
            <Copy className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
          )}
        </button>
        <StatusBadge tone={badgeTone} dot>
          {BOOKING_STATUS_META[activeBooking.status]?.label || activeBooking.status}
        </StatusBadge>
      </div>

      {isPaymentLocked ? (
        <div className="rounded-2xl border border-danger-border bg-danger-soft/85 p-5 space-y-3.5 text-sm">
          <div className="flex items-start gap-2.5 text-danger">
            <Lock className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-bold">Đơn đã hết hạn giữ chỗ — Đã khóa thanh toán</p>
              <p className="text-xs text-ink-body leading-relaxed">
                Thời gian giữ chỗ đã kết thúc nên chức năng thanh toán lập tức bị khóa (không có
                ngoại lệ). Vui lòng chọn lại suất trải nghiệm và đặt đơn mới.
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            size="md"
            leftIcon={<RotateCcw className="w-4 h-4" aria-hidden="true" />}
            onClick={() => setActiveBookingId(null)}
            className="w-full"
          >
            Chọn lại suất &amp; Đặt mới
          </Button>
        </div>
      ) : activeBooking.status === 'pending' && (
        <div className="rounded-2xl border border-warning-border bg-warning-soft/75 p-4 space-y-3.5 text-sm">
          <div className="flex items-center justify-between text-xs gap-2">
            <span className="text-warning-strong font-semibold">
              Thời gian giữ chỗ còn lại:
            </span>
            <HoldCountdown
              expiresAt={activeBooking.holdExpiresAt}
              onExpire={() => setHoldExpired(true)}
            />
          </div>

          <div className="flex flex-col items-center gap-2 py-3.5 px-3 bg-surface rounded-xl border border-border-warm">
            <div className="select-none" {...qrTripleClick}>
              <QrCodeSvg
                value={`VIETQR:${activeBooking.orderRef || activeBooking.code}:${activeBooking.totalAmount}`}
                size={144}
              />
            </div>
            <div className="text-center">
              <p className="font-mono font-bold text-sm text-accent tabular-nums">
                {formatVND(activeBooking.totalAmount)}
              </p>
              <p className="font-mono text-[11px] text-ink-muted mt-0.5">
                Nội dung CK: <strong className="text-ink">{activeBooking.code}</strong>
              </p>
            </div>
          </div>

          {demoMsg && (
            <p
              role="status"
              className="text-xs text-danger bg-danger-soft border border-danger-border rounded-xl px-3 py-2"
            >
              {demoMsg}
            </p>
          )}

          <p className="text-[11px] text-ink-body leading-relaxed">
            Để đảm bảo an toàn, vé QR check-in chỉ được phát hành tự động sau khi giao dịch thanh
            toán được xác nhận thành công.
          </p>

          {bookingSlotTier?.tier === 'non_refundable' && (
            <div
              role="alert"
              className="rounded-xl border border-danger-border bg-danger-soft/90 px-3 py-2.5 flex items-start gap-2 text-[11px] text-danger"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed text-ink-body">
                <strong className="text-danger">Suất sát giờ (còn {formatHoursRemainingVi(bookingSlotTier.hoursUntilSlot)}):</strong>{' '}
                Bạn vẫn có thể hủy miễn phí trước khi thanh toán. Sau khi thanh toán thành công,
                hủy đơn sẽ được <strong className="text-danger">hoàn tiền 0%</strong> (chỉ hỗ trợ
                đổi suất 1 lần).
              </p>
            </div>
          )}

          {bookingSlotTier?.tier === 'partial' && (
            <div className="rounded-xl border border-warning-border bg-surface/90 px-3 py-2 flex items-start gap-2 text-[11px] text-ink-body">
              <Info className="w-3.5 h-3.5 text-warning-strong shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed">
                Suất diễn ra trong 24–48 giờ tới: sau khi thanh toán, hủy đơn được{' '}
                <strong>hoàn 50%</strong> (hoặc đổi suất miễn phí).
              </p>
            </div>
          )}

          {activeBooking.paymentUrl && activeBooking.orderRef ? (
            <Button
              variant="primary"
              size="md"
              leftIcon={<CreditCard className="w-4 h-4" aria-hidden="true" />}
              rightIcon={<ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />}
              onClick={() =>
                onNavigate(
                  `/dev/mock-pay?order_ref=${encodeURIComponent(activeBooking.orderRef!)}`
                )
              }
              className="w-full"
            >
              Mở Cổng thanh toán xác thực
            </Button>
          ) : activeBooking.canRetryPayment ? (
            <Button
              variant="primary"
              size="md"
              leftIcon={<RotateCcw className="w-4 h-4" aria-hidden="true" />}
              disabled={retryingPayment}
              onClick={async () => {
                setRetryingPayment(true);
                setDemoMsg(null);
                const res = await retryBookingPayment(activeBooking.id);
                setRetryingPayment(false);
                if ('error' in res) {
                  setDemoMsg(res.error);
                  return;
                }
                if (res.orderRef && (!res.paymentUrl || res.paymentUrl.includes('/dev/mock-pay'))) {
                  onNavigate(`/dev/mock-pay?order_ref=${encodeURIComponent(res.orderRef)}`);
                } else if (res.paymentUrl && /^https?:\/\//i.test(res.paymentUrl)) {
                  window.location.assign(res.paymentUrl);
                }
              }}
              className="w-full"
            >
              {retryingPayment ? 'Đang tạo giao dịch mới...' : 'Thanh toán lại'}
            </Button>
          ) : (
            <p className="text-xs text-ink-muted bg-canvas border border-border-warm rounded-xl px-3 py-2.5">
              Sau khi chuyển khoản đúng nội dung{' '}
              <strong className="font-mono text-ink">{activeBooking.code}</strong>, hệ thống
              sẽ xác nhận và cấp mã QR Check-in trong mục Hành trình.
            </p>
          )}
        </div>
      )}

      {activeBooking.status === 'confirmed' && activeBooking.checkinToken && (
        <div className="rounded-2xl border border-success-border bg-success-soft p-5 text-center space-y-3">
          <div className="inline-flex items-center gap-1.5 text-xs font-bold text-success-strong uppercase tracking-wider">
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
            <span>Vé điện tử đã phát hành</span>
          </div>
          <div className="flex justify-center">
            <QrCodeSvg value={activeBooking.checkinToken} size={168} />
          </div>
          <p className="font-mono text-xs text-ink-body inline-flex items-center justify-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-success" aria-hidden="true" />
            <span>{activeBooking.code} · Mã QR xác thực dùng 1 lần</span>
          </p>
          <div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(activeBooking.checkinToken!).catch(() => undefined);
                setCopiedToken(true);
                setTimeout(() => setCopiedToken(false), 1800);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-success-border bg-surface text-xs font-semibold text-ink hover:border-moss hover:text-moss transition-colors cursor-pointer"
            >
              {copiedToken ? (
                <Check className="w-3.5 h-3.5 text-success" aria-hidden="true" />
              ) : (
                <Copy className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
              )}
              <span>{copiedToken ? 'Đã chép mã vé QR' : 'Sao chép mã vé QR'}</span>
            </button>
          </div>
        </div>
      )}

      <div className="flex gap-2 pt-1">
        <Button
          variant="outline"
          size="sm"
          onClick={() => onNavigate('/journey')}
          className="flex-1"
        >
          Quản lý trong Hành trình
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setActiveBookingId(null)}
        >
          Đặt thêm
        </Button>
      </div>
    </div>
  );
}
