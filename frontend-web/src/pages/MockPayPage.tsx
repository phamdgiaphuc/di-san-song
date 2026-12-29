import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  ChevronDown,
  Clock,
  CreditCard,
  Info,
  Lock,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Wallet,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { formatVND } from '../utils/business';
import { useTripleClick } from '../utils/useTripleClick';
import { formatHoursRemainingVi, getSlotRefundTier } from '../utils/workflow';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { HoldCountdown } from '../components/tour/HoldCountdown';
import { StatusBadge } from '../components/ui/DesignSystem';

type PaymentMethodId = 'card' | 'momo' | 'zalopay' | 'vnpay';

const PAYMENT_METHODS: Array<{
  id: PaymentMethodId;
  label: string;
  subtitle: string;
  badge: string;
  badgeClass: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: 'card',
    label: 'Thẻ tín dụng / ghi nợ',
    subtitle: 'Visa, Mastercard, JCB, Napas',
    badge: 'Card',
    badgeClass: 'bg-info-soft text-info border-info-border',
    icon: CreditCard,
  },
  {
    id: 'momo',
    label: 'Ví MoMo',
    subtitle: 'Quét mã hoặc mở ứng dụng MoMo',
    badge: 'MoMo',
    badgeClass: 'bg-accent-soft text-accent border-accent-border',
    icon: Smartphone,
  },
  {
    id: 'zalopay',
    label: 'ZaloPay',
    subtitle: 'Thanh toán nhanh qua ví ZaloPay',
    badge: 'Zalo',
    badgeClass: 'bg-info-soft text-info border-info-border',
    icon: Wallet,
  },
  {
    id: 'vnpay',
    label: 'VNPay / Chuyển khoản',
    subtitle: 'VietQR ngân hàng nội địa 24/7',
    badge: 'VietQR',
    badgeClass: 'bg-moss-soft text-moss border-moss-border',
    icon: Building2,
  },
];

export function MockPayPage({
  orderRef,
  onNavigate,
}: {
  orderRef: string;
  onNavigate: (to: string) => void;
}) {
  const { currentUser, refreshAll, retryBookingPayment } = useApp();
  const [info, setInfo] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [resultOutcome, setResultOutcome] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethodId>('vnpay');
  const [showDevOptions, setShowDevOptions] = useState(false);
  const [holdExpired, setHoldExpired] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setResultMsg(null);
    setResultOutcome(null);
    setHoldExpired(false);
    (async () => {
      try {
        const res = await apiFetch(`/api/v1/dev/mock-gateway/${encodeURIComponent(orderRef)}`, {
          skipAuth: true,
        });
        if (active) {
          setInfo(res);
          const expiredNow =
            Boolean(res?.is_expired) ||
            res?.booking_status === 'expired' ||
            (res?.booking_status === 'pending' &&
              Boolean(res?.hold_expires_at) &&
              new Date(res.hold_expires_at).getTime() <= Date.now());
          setHoldExpired(expiredNow);
        }
      } catch (err) {
        if (active) {
          const isNotFound =
            err &&
            typeof err === 'object' &&
            'status' in err &&
            (err as { status: number }).status === 404;
          setError(
            isNotFound
              ? 'Cổng thanh toán thử nghiệm hiện không khả dụng trên môi trường này. Vui lòng chuyển khoản theo hướng dẫn và chờ hệ thống xác nhận.'
              : err instanceof Error
                ? err.message
                : 'Không tải được thông tin giao dịch.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [orderRef]);

  const isLockedExpired =
    Boolean(info) &&
    (holdExpired ||
      Boolean(info.is_expired) ||
      info.booking_status === 'expired' ||
      (info.booking_status === 'pending' &&
        Boolean(info.hold_expires_at) &&
        new Date(info.hold_expires_at).getTime() <= Date.now()));
  const isAlreadyConfirmed = info?.booking_status === 'confirmed';
  const isAlreadySettled =
    info?.booking_status === 'confirmed' ||
    info?.booking_status === 'checked_in' ||
    info?.booking_status === 'completed' ||
    info?.booking_status === 'refunded';
  const slotTier =
    info && (info.slot_start_at || (info.slot_date && info.slot_start_time))
      ? getSlotRefundTier({
          startAt: info.slot_start_at || undefined,
          date: info.slot_date || '',
          startTime: info.slot_start_time || '00:00',
        })
      : null;
  const isSlotStarted = Boolean(slotTier && slotTier.tier === 'started');
  const isPaymentFailed =
    Boolean(info) &&
    !isAlreadySettled &&
    !isLockedExpired &&
    info.booking_status === 'pending' &&
    info.payment_status === 'failed';
  const isClosedUnpayable =
    Boolean(info) &&
    !isAlreadySettled &&
    (isLockedExpired || isSlotStarted || info.booking_status !== 'pending');

  const triggerOutcome = async (status: 'PAID' | 'FAILED', simulateLate = false) => {
    if (busyRef.current || isClosedUnpayable || isAlreadySettled || isPaymentFailed) return;
    if (
      info?.hold_expires_at &&
      new Date(info.hold_expires_at).getTime() <= Date.now()
    ) {
      setHoldExpired(true);
      await refreshAll();
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch(
        `/api/v1/dev/mock-gateway/${encodeURIComponent(orderRef)}/complete?status=${status}&simulate_late=${simulateLate}`,
        { method: 'POST', skipAuth: true }
      );
      await refreshAll();
      setResultOutcome(res.outcome || 'failed');
      if (res.outcome === 'confirmed') {
        setResultMsg(
          'Thanh toán đã được xác nhận thành công và vé QR check-in đã sẵn sàng.'
        );
      } else if (res.outcome === 'late_payment') {
        setHoldExpired(true);
        setResultMsg(
          'Thanh toán đến sau khi hết hạn giữ chỗ 15 phút: đơn đã hết hạn và hệ thống tự động tạo yêu cầu hoàn tiền chờ quản trị viên phê duyệt.'
        );
      } else {
        setResultMsg(`Cổng thanh toán đã ghi nhận trạng thái: ${res.outcome}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xử lý xác nhận giao dịch.');
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const handleRetryPayment = async () => {
    if (busyRef.current || !info?.booking_id) return;
    if (!currentUser) {
      onNavigate('/journey');
      return;
    }
    busyRef.current = true;
    setBusy(true);
    setError(null);
    try {
      const res = await retryBookingPayment(info.booking_id);
      if ('error' in res) {
        setError(res.error);
        return;
      }
      if (res.orderRef && (!res.paymentUrl || res.paymentUrl.includes('/dev/mock-pay'))) {
        onNavigate(`/dev/mock-pay?order_ref=${encodeURIComponent(res.orderRef)}`);
      } else if (res.paymentUrl && /^https?:\/\//i.test(res.paymentUrl)) {
        window.location.assign(res.paymentUrl);
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const qrTripleClick = useTripleClick(() => {
    if (!busy && !resultMsg && !isClosedUnpayable && !isAlreadySettled && !isPaymentFailed) {
      void triggerOutcome('PAID', false);
    }
  });

  return (
    <div className="max-w-lg mx-auto px-4 sm:px-6 pt-8 pb-24 sm:pt-12 lg:pb-12 page-enter">
      <button
        type="button"
        onClick={() => onNavigate('/journey')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-accent mb-4 transition-colors cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Quay lại Hành trình</span>
      </button>

      <div className="rounded-3xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-lift)]">
        {/* Refined Top Accent Bar & Centered Header */}
        <div className="h-1.5 bg-gradient-to-r from-burgundy via-accent to-gold-bright" aria-hidden="true" />
        <div className="px-6 pt-6 pb-5 border-b border-border-warm bg-cream/40">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.12em] uppercase text-moss">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Cổng thanh toán thử nghiệm</span>
            </span>
            <span className="px-2.5 py-0.5 rounded-lg bg-sidebar text-gold-bright font-mono text-[10px] font-semibold inline-flex items-center gap-1">
              <Lock className="w-3 h-3" />
              Xác thực bảo mật
            </span>
          </div>
          <h1 className="font-display font-bold text-2xl sm:text-3xl text-ink text-center">
            Thanh toán
          </h1>
          <p className="mt-1 text-xs text-ink-muted text-center">
            Mô phỏng xác nhận giao dịch an toàn cho đơn đặt trải nghiệm
          </p>
        </div>

        <div className="p-6 sm:p-7 space-y-5">
          {loading ? (
            <div className="space-y-3" aria-hidden="true">
              <div className="skeleton h-20 w-full rounded-2xl" />
              <div className="skeleton h-32 w-full rounded-2xl" />
              <div className="skeleton h-12 w-full rounded-xl" />
            </div>
          ) : error ? (
            <div className="space-y-4">
              <div
                role="alert"
                className="text-xs sm:text-sm text-danger bg-danger-soft border border-danger-border p-4 rounded-2xl leading-relaxed"
              >
                {error}
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/journey')}
                className="w-full min-h-11 rounded-xl border border-border bg-surface hover:border-accent text-xs font-semibold text-ink cursor-pointer"
              >
                Quay lại Hành trình của tôi
              </button>
            </div>
          ) : info ? (
            <>
              {/* Prominent Total Amount (ref-2.png) */}
              <div className="text-center rounded-2xl bg-canvas border border-border-warm px-5 py-4 space-y-1">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  Tổng tiền
                </p>
                <p className="font-display font-bold text-3xl sm:text-4xl text-accent tabular-nums">
                  {formatVND(info.amount)}
                </p>
              </div>

              {/* Order Summary & Simulated QR (only active while hold is valid) */}
              <div className="rounded-2xl bg-canvas/80 border border-border-warm p-4 flex flex-col sm:flex-row items-center gap-4">
                {!isClosedUnpayable && !isAlreadySettled ? (
                  <div className="select-none shrink-0" {...qrTripleClick}>
                    <QrCodeSvg
                      value={`VIETQR:${info.order_ref}:${info.amount}`}
                      size={104}
                    />
                  </div>
                ) : (
                  <div
                    className={`w-[104px] h-[104px] rounded-2xl border border-dashed flex flex-col items-center justify-center gap-1.5 shrink-0 ${
                      isAlreadySettled
                        ? 'border-moss-border bg-moss-soft/60 text-moss'
                        : 'border-danger-border bg-danger-soft/60 text-danger'
                    }`}
                  >
                    {isAlreadySettled ? (
                      <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
                    ) : (
                      <Lock className="w-6 h-6" aria-hidden="true" />
                    )}
                    <span className="text-[10px] font-bold uppercase tracking-wider">
                      {isAlreadySettled ? 'Đã thanh toán' : 'Đã khóa'}
                    </span>
                  </div>
                )}
                <div className="flex-1 w-full space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-muted">Mã giao dịch</span>
                    <span className="font-mono font-semibold text-ink break-all text-right">
                      {info.order_ref}
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-muted">Mã đơn đặt chỗ</span>
                    <span className="font-mono font-bold text-ink">{info.booking_code}</span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-ink-muted">Trạng thái</span>
                    <StatusBadge tone={isClosedUnpayable ? 'danger' : isAlreadySettled ? 'success' : 'neutral'}>
                      {isLockedExpired
                        ? 'Hết hạn · Đã khóa'
                        : isSlotStarted && info.booking_status === 'pending'
                          ? 'Suất đã bắt đầu'
                          : info.booking_status}
                    </StatusBadge>
                  </div>
                  {info.booking_status === 'pending' && info.hold_expires_at && !isClosedUnpayable && (
                    <div className="flex items-center justify-between gap-2 pt-1 border-t border-border-warm/60">
                      <span className="text-ink-muted">Giữ chỗ còn</span>
                      <HoldCountdown
                        expiresAt={info.hold_expires_at}
                        onExpire={() => {
                          setHoldExpired(true);
                          void refreshAll();
                        }}
                      />
                    </div>
                  )}
                </div>
              </div>

              {resultMsg ? (
                resultOutcome === 'confirmed' ? (
                  <div className="rounded-2xl border border-moss-border bg-moss-soft/80 p-5 text-sm space-y-4">
                    <div className="flex items-start gap-2.5">
                      <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" />
                      <p className="font-medium leading-relaxed text-ink">{resultMsg}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('/journey')}
                      className="w-full min-h-11 rounded-xl bg-moss hover:bg-moss-hover text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                    >
                      Xem vé QR trong Hành trình của tôi →
                    </button>
                  </div>
                ) : resultOutcome === 'late_payment' ? (
                  <div className="rounded-2xl border border-warning-border bg-warning-soft p-5 text-sm space-y-4">
                    <div className="flex items-start gap-2.5">
                      <Clock className="w-5 h-5 text-warning-strong shrink-0 mt-0.5" />
                      <p className="font-medium leading-relaxed text-warning-strong">{resultMsg}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onNavigate('/journey')}
                      className="w-full min-h-11 rounded-xl bg-[#8F6314] hover:bg-[#734F10] text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                    >
                      Xem trạng thái hoàn tiền trong Hành trình →
                    </button>
                  </div>
                ) : (
                  <div className="rounded-2xl border border-danger-border bg-danger-soft p-5 text-sm space-y-4">
                    <div className="flex items-start gap-2.5">
                      <XCircle className="w-5 h-5 text-danger shrink-0 mt-0.5" />
                      <p className="font-medium leading-relaxed text-danger">{resultMsg}</p>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRetryPayment()}
                        className="flex-1 min-h-11 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                      >
                        {busy ? 'Đang tạo giao dịch mới...' : 'Tạo giao dịch mới & Thanh toán lại'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onNavigate('/journey')}
                        className="flex-1 min-h-11 rounded-xl border border-border bg-surface hover:border-accent text-ink text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                      >
                        Quay lại Hành trình
                      </button>
                    </div>
                  </div>
                )
              ) : isAlreadySettled ? (
                <div className="rounded-2xl border border-moss-border bg-moss-soft/80 p-5 text-sm space-y-4">
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="w-5 h-5 text-success shrink-0 mt-0.5" />
                    <p className="font-medium leading-relaxed text-ink">
                      {isAlreadyConfirmed
                        ? 'Đơn đặt chỗ này đã được thanh toán thành công và phát hành vé QR check-in.'
                        : info.booking_status === 'refunded'
                          ? 'Đơn đặt chỗ này đã được hoàn tiền.'
                          : info.booking_status === 'completed'
                            ? 'Đơn đặt chỗ này đã hoàn tất trải nghiệm.'
                            : 'Khách đã check-in tại xưởng cho đơn đặt chỗ này.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('/journey')}
                    className="w-full min-h-11 rounded-xl bg-moss hover:bg-moss-hover text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    Xem vé QR trong Hành trình của tôi →
                  </button>
                </div>
              ) : isPaymentFailed ? (
                <div
                  role="alert"
                  className="rounded-2xl border border-danger-border bg-danger-soft/90 p-5 text-sm space-y-4"
                >
                  <div className="flex items-start gap-2.5 text-danger">
                    <XCircle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="font-bold">Giao dịch này đã thất bại</p>
                      <p className="text-xs text-ink-body leading-relaxed">
                        Đơn đặt chỗ vẫn đang được giữ chỗ trong thời hạn. Hãy tạo giao dịch mới để
                        thanh toán lại (liên kết cũ không thể tái sử dụng).
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleRetryPayment()}
                      className="flex-1 min-h-11 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>{busy ? 'Đang tạo giao dịch mới...' : 'Thanh toán lại'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/journey')}
                      className="min-h-11 px-4 rounded-xl border border-border bg-surface hover:border-accent text-ink text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                    >
                      Về Hành trình
                    </button>
                  </div>
                </div>
              ) : isClosedUnpayable ? (
                <div
                  role="alert"
                  className="rounded-2xl border border-danger-border bg-danger-soft/90 p-5 text-sm space-y-4"
                >
                  <div className="flex items-start gap-2.5 text-danger">
                    <Lock className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                    <div className="space-y-1">
                      <p className="font-bold">
                        {isLockedExpired
                          ? 'Đã khóa thanh toán — Đơn đặt chỗ đã quá hạn giữ chỗ'
                          : isSlotStarted && info.booking_status === 'pending'
                            ? 'Suất trải nghiệm đã bắt đầu nên không thể thanh toán'
                            : 'Đơn đặt chỗ không còn ở trạng thái cho phép thanh toán'}
                      </p>
                      <p className="text-xs text-ink-body leading-relaxed">
                        {isSlotStarted && info.booking_status === 'pending'
                          ? 'Suất trải nghiệm của đơn này đã bắt đầu. Vui lòng chọn suất khác trong thời gian tới và đặt đơn mới.'
                          : 'Khi quá hạn giữ chỗ, hệ thống lập tức khóa chức năng thanh toán và hoàn trả suất về xưởng (tuyệt đối không có ngoại lệ). Vui lòng chọn lại trải nghiệm đó và thực hiện đặt chỗ thanh toán mới.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2">
                    <button
                      type="button"
                      onClick={() => onNavigate(info.tour_id ? `/tours/${info.tour_id}` : '/tours')}
                      className="flex-1 min-h-11 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Chọn lại trải nghiệm &amp; Đặt mới</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate('/journey')}
                      className="min-h-11 px-4 rounded-xl border border-border bg-surface hover:border-accent text-ink text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                    >
                      Về Hành trình
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* 4 Client-side Payment Method Radio Cards (ref-2.png + G-08) */}
                  <fieldset className="space-y-2.5">
                    <legend className="text-xs font-bold text-ink mb-1">
                      Chọn phương thức thanh toán
                    </legend>
                    <div className="space-y-2">
                      {PAYMENT_METHODS.map((pm) => {
                        const Icon = pm.icon;
                        const active = selectedMethod === pm.id;
                        return (
                          <label
                            key={pm.id}
                            className={`flex items-center justify-between gap-3 p-3.5 rounded-2xl border transition-colors cursor-pointer ${
                              active
                                ? 'border-accent bg-accent-soft/45 shadow-2xs'
                                : 'border-border-warm bg-surface hover:border-border-strong'
                            }`}
                          >
                            <span className="flex items-center gap-3 min-w-0">
                              <input
                                type="radio"
                                name="payment_method"
                                value={pm.id}
                                checked={active}
                                onChange={() => setSelectedMethod(pm.id)}
                                className="w-4 h-4 accent-[#9E2A2B] shrink-0"
                              />
                              <span
                                className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${pm.badgeClass}`}
                              >
                                <Icon className="w-4 h-4" />
                              </span>
                              <span className="min-w-0">
                                <span className="block text-sm font-semibold text-ink leading-tight">
                                  {pm.label}
                                </span>
                                <span className="block text-[11px] text-ink-muted truncate">
                                  {pm.subtitle}
                                </span>
                              </span>
                            </span>
                            <span className="hidden sm:inline-block px-2 py-0.5 rounded-md bg-cream text-[10px] font-mono font-semibold text-ink-muted shrink-0">
                              {pm.badge}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                    <p className="text-[11px] text-ink-muted italic leading-snug pt-0.5">
                      Lưu ý: Lựa chọn phương thức chỉ là mô phỏng giao diện — giao dịch được
                      xác nhận trực tiếp qua cổng thanh toán thử nghiệm.
                    </p>
                  </fieldset>

                  {slotTier?.tier === 'non_refundable' && (
                    <div
                      role="alert"
                      className="rounded-2xl border border-danger-border bg-danger-soft/85 p-3.5 flex items-start gap-2.5 text-xs"
                    >
                      <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" aria-hidden="true" />
                      <p className="text-ink-body leading-relaxed">
                        <strong className="text-danger">
                          Cảnh báo suất sát giờ (còn {formatHoursRemainingVi(slotTier.hoursUntilSlot)} trước giờ học):
                        </strong>{' '}
                        Sau khi thanh toán thành công, nếu hủy đơn bạn sẽ được{' '}
                        <strong className="text-danger">hoàn tiền 0% (không hoàn tiền)</strong>,
                        chỉ hỗ trợ đổi suất 1 lần.
                      </p>
                    </div>
                  )}

                  {slotTier?.tier === 'partial' && (
                    <div className="rounded-2xl border border-warning-border bg-warning-soft/75 p-3.5 flex items-start gap-2.5 text-xs">
                      <Info className="w-4 h-4 text-warning-strong shrink-0 mt-0.5" aria-hidden="true" />
                      <p className="text-ink-body leading-relaxed">
                        <strong className="text-warning-strong">
                          Lưu ý (còn {formatHoursRemainingVi(slotTier.hoursUntilSlot)} trước giờ học):
                        </strong>{' '}
                        Suất diễn ra trong 24–48 giờ tới — sau khi thanh toán, hủy đơn được{' '}
                        <strong>hoàn 50%</strong> (hoặc đổi suất miễn phí).
                      </p>
                    </div>
                  )}

                  {/* Primary Crimson CTA */}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => triggerOutcome('PAID', false)}
                    className="w-full min-h-12 py-3 rounded-2xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-[var(--shadow-card)] transition-colors cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>{busy ? 'Đang xử lý giao dịch...' : 'Thanh toán ngay'}</span>
                  </button>

                  {/* Collapsible Secondary Dev Simulation Controls */}
                  <div className="pt-2 border-t border-dashed border-border">
                    <button
                      type="button"
                      onClick={() => setShowDevOptions((v) => !v)}
                      aria-expanded={showDevOptions}
                      className="w-full flex items-center justify-between text-xs font-semibold text-ink-muted hover:text-ink py-1.5 cursor-pointer"
                    >
                      <span>Tùy chọn mô phỏng nâng cao (Dev)</span>
                      <ChevronDown
                        className={`w-4 h-4 transition-transform ${showDevOptions ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {showDevOptions && (
                      <div className="mt-2.5 space-y-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => triggerOutcome('PAID', true)}
                          className="w-full min-h-10 py-2 rounded-xl border border-warning-border bg-warning-soft hover:brightness-95 disabled:opacity-60 text-warning-strong text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>Mô phỏng thanh toán trễ (&gt;15 phút · Tự tạo Refund)</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => triggerOutcome('FAILED', false)}
                          className="w-full min-h-10 py-2 rounded-xl border border-danger-border bg-danger-soft hover:brightness-95 disabled:opacity-60 text-danger text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Mô phỏng thất bại (FAILED)</span>
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>
  );
}
