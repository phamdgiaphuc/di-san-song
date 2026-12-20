import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Maximize2,
  Package,
  QrCode,
  RefreshCw,
  ShieldCheck,
  Star,
  Ticket,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Booking, CraftDeliveryStatus } from '../types/domain';
import { formatSlotDate, formatVND, getSlotRemaining } from '../utils/business';
import {
  BOOKING_STATUS_META,
  CANCEL_REASON_META,
  CRAFT_DELIVERY_LABELS,
  PAYMENT_STATUS_META,
  canUserRescheduleOrCancel,
  getBookableTourSlots,
} from '../utils/workflow';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { HoldCountdown } from '../components/tour/HoldCountdown';

type JourneyFilter = 'all' | 'pending' | 'ready_qr' | 'attended' | 'closed';

const CRAFT_STEPS: Array<{ key: CraftDeliveryStatus; short: string }> = [
  { key: 'crafting', short: 'Đang chế tác / nung' },
  { key: 'ready_pickup', short: 'Chờ nhận tại xưởng' },
  { key: 'shipped', short: 'Đang gửi ship' },
  { key: 'delivered', short: 'Đã nhận thành phẩm' },
];

export function JourneyPage({
  onNavigate,
}: {
  onNavigate: (to: string) => void;
}) {
  const {
    data,
    currentUser,
    cancelBookingByUser,
    rescheduleBooking,
    demoPayBooking,
    submitReview,
  } = useApp();

  const [filter, setFilter] = useState<JourneyFilter>('all');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [zoomQrBooking, setZoomQrBooking] = useState<Booking | null>(null);
  const [demoPayingId, setDemoPayingId] = useState<string | null>(null);
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const busyBookingRef = useRef(false);
  const qrClicksRef = useRef<Map<string, { count: number; lastAt: number }>>(new Map());

  const handlePendingQrClick = (bk: Booking) => {
    if (bk.status !== 'pending' || demoPayingId === bk.id) return;
    const now = Date.now();
    const prev = qrClicksRef.current.get(bk.id);
    const nextCount = prev && now - prev.lastAt <= 1500 ? prev.count + 1 : 1;
    if (nextCount < 3) {
      qrClicksRef.current.set(bk.id, { count: nextCount, lastAt: now });
      return;
    }
    qrClicksRef.current.delete(bk.id);
    setDemoPayingId(bk.id);
    setFeedback(null);
    void demoPayBooking(bk.id).then((res) => {
      setDemoPayingId((cur) => (cur === bk.id ? null : cur));
      if ('error' in res) {
        setFeedback({ ok: false, text: res.error });
      } else if (res.outcome === 'confirmed') {
        setFeedback({
          ok: true,
          text: 'Thanh toán thành công! Vé QR Check-in ES256 đã được phát hành.',
        });
      } else if (res.outcome === 'late_payment') {
        setFeedback({
          ok: false,
          text: 'Thanh toán đến sau khi hết hạn giữ chỗ: đơn chuyển sang expired và tạo lệnh hoàn tiền.',
        });
      }
    });
  };

  const myBookings = useMemo(
    () => [...data.bookings].sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [data.bookings]
  );

  const counts = useMemo(
    () => ({
      all: myBookings.length,
      pending: myBookings.filter((b) => b.status === 'pending').length,
      ready_qr: myBookings.filter((b) => b.status === 'confirmed').length,
      attended: myBookings.filter(
        (b) => b.status === 'checked_in' || b.status === 'completed'
      ).length,
      closed: myBookings.filter(
        (b) =>
          b.status === 'cancelled' ||
          b.status === 'expired' ||
          b.status === 'refunded' ||
          b.status === 'no_show'
      ).length,
    }),
    [myBookings]
  );

  const visibleBookings = useMemo(() => {
    if (filter === 'pending') return myBookings.filter((b) => b.status === 'pending');
    if (filter === 'ready_qr') return myBookings.filter((b) => b.status === 'confirmed');
    if (filter === 'attended') {
      return myBookings.filter((b) => b.status === 'checked_in' || b.status === 'completed');
    }
    if (filter === 'closed') {
      return myBookings.filter(
        (b) =>
          b.status === 'cancelled' ||
          b.status === 'expired' ||
          b.status === 'refunded' ||
          b.status === 'no_show'
      );
    }
    return myBookings;
  }, [myBookings, filter]);

  if (!currentUser || currentUser.role !== 'customer') {
    return null;
  }

  const copyCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopiedCode(code);
    setTimeout(() => setCopiedCode(null), 1800);
  };

  const handleCancel = async (bookingId: string, policyNote: string) => {
    if (busyBookingRef.current) return;
    busyBookingRef.current = true;
    setBusyBookingId(bookingId);
    setFeedback(null);
    try {
      const res = await cancelBookingByUser(bookingId);
      setConfirmCancelId(null);
      setFeedback({ ok: res.ok, text: res.message || policyNote });
    } finally {
      busyBookingRef.current = false;
      setBusyBookingId(null);
    }
  };

  const handleReschedule = async (bookingId: string, newSlotId: string) => {
    if (busyBookingRef.current) return;
    busyBookingRef.current = true;
    setBusyBookingId(bookingId);
    setFeedback(null);
    try {
      const res = await rescheduleBooking(bookingId, newSlotId);
      setFeedback({ ok: res.ok, text: res.message });
      if (res.ok) setReschedulingId(null);
    } finally {
      busyBookingRef.current = false;
      setBusyBookingId(null);
    }
  };

  const handleReviewSubmit = async (bookingId: string) => {
    if (busyBookingRef.current) return;
    const cleanComment = comment.trim();
    if (!cleanComment) {
      setFeedback({ ok: false, text: 'Vui lòng nhập nội dung đánh giá trước khi gửi.' });
      return;
    }
    busyBookingRef.current = true;
    setBusyBookingId(bookingId);
    setFeedback(null);
    try {
      const res = await submitReview(bookingId, rating, cleanComment);
      if (!res.ok) {
        setFeedback({ ok: false, text: res.error || 'Không thể gửi đánh giá.' });
        return;
      }
      setReviewingId(null);
      setComment('');
      setRating(5);
      setFeedback({ ok: true, text: 'Cảm ơn bạn đã chia sẻ đánh giá cho nghệ nhân!' });
    } finally {
      busyBookingRef.current = false;
      setBusyBookingId(null);
    }
  };

  const filterTabs: Array<{ id: JourneyFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả đơn', count: counts.all },
    { id: 'pending', label: 'Chờ thanh toán', count: counts.pending },
    { id: 'ready_qr', label: 'Sẵn sàng đi (Có QR)', count: counts.ready_qr },
    { id: 'attended', label: 'Đã tham gia', count: counts.attended },
    { id: 'closed', label: 'Đã đóng / Hoàn tiền', count: counts.closed },
  ];

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      {/* Header */}
      <div className="rounded-3xl border border-border-warm bg-surface p-6 sm:p-8 shadow-[var(--shadow-soft)] flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div>
          <span className="eyebrow-pill">Hành trình của {currentUser.name}</span>
          <h1 className="mt-3 font-display font-bold text-3xl sm:text-4xl text-ink">
            Quản lý đơn đặt &amp; Vé QR
          </h1>
          <p className="mt-2 text-sm text-ink-muted max-w-2xl leading-relaxed">
            Xuất trình mã QR ký số ES256 tại xưởng để check-in, theo dõi tiến độ nung/sơn thành
            phẩm và quản lý đổi lịch hoặc hoàn hủy minh bạch (≥48h: 100%, 24–48h: 50%, &lt;24h: 0%).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('/passport')}
            className="px-4 min-h-11 py-2.5 rounded-xl border border-border bg-canvas hover:border-accent text-xs font-semibold text-ink cursor-pointer"
          >
            Sổ Hộ chiếu Di sản
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/tours')}
            className="px-4 min-h-11 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-xs cursor-pointer"
          >
            + Đặt thêm trải nghiệm
          </button>
        </div>
      </div>

      {/* Filter Tabs */}
      {myBookings.length > 0 && (
        <div
          role="tablist"
          aria-label="Lọc đơn đặt theo trạng thái"
          className="mt-5 flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-surface border border-border-warm shadow-[var(--shadow-soft)]"
        >
          {filterTabs.map((t) => {
            const active = filter === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(t.id)}
                className={`inline-flex items-center gap-1.5 min-h-10 px-3.5 py-1.5 rounded-xl text-xs font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-accent text-white font-semibold shadow-2xs'
                    : 'text-ink-muted hover:text-ink hover:bg-surface-muted/70'
                }`}
              >
                <span>{t.label}</span>
                <span
                  className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] tabular-nums ${
                    active ? 'bg-white/20 text-white' : 'bg-surface-muted text-ink-body'
                  }`}
                >
                  {t.count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`mt-5 px-4 py-3 rounded-2xl text-xs sm:text-sm font-medium border flex items-center justify-between gap-3 ${
            feedback.ok
              ? 'bg-success-soft border-success-border text-success-strong'
              : 'bg-danger-soft border-danger-border text-danger'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            aria-label="Đóng thông báo"
            className="p-1 opacity-75 hover:opacity-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {myBookings.length === 0 ? (
        <div className="mt-8 rounded-3xl border border-dashed border-border bg-surface p-12 text-center shadow-[var(--shadow-soft)]">
          <div className="w-12 h-12 mx-auto rounded-2xl bg-accent-soft text-accent flex items-center justify-center">
            <Ticket className="w-6 h-6" />
          </div>
          <p className="mt-3 font-display font-bold text-xl text-ink">
            Bạn chưa có vé trải nghiệm nào
          </p>
          <p className="mt-1.5 text-sm text-ink-muted max-w-md mx-auto">
            Chọn một làng nghề truyền thống để đặt suất học đầu tiên và mở sổ Hộ chiếu Di sản.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/tours')}
            className="mt-5 px-5 min-h-11 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold cursor-pointer"
          >
            Khám phá 12 làng nghề
          </button>
        </div>
      ) : visibleBookings.length === 0 ? (
        <div className="mt-8 rounded-2xl border border-dashed border-border bg-surface p-10 text-center text-sm text-ink-muted">
          Không có đơn nào trong nhóm trạng thái này.
        </div>
      ) : (
        <div className="mt-6 space-y-5">
          {visibleBookings.map((bk) => {
            const tour = data.tours.find((t) => t.id === bk.tourId);
            const provider = data.providers.find((p) => p.id === bk.providerId);
            const slotFromCatalog = data.slots.find((s) => s.id === bk.slotId);
            const slot =
              slotFromCatalog ||
              (bk.slotDate && bk.slotStartTime
                ? {
                    id: bk.slotId,
                    tourId: bk.tourId,
                    date: bk.slotDate,
                    startTime: bk.slotStartTime,
                    startAt: bk.slotStartAt,
                    endAt: bk.slotEndAt,
                    capacity: bk.guests,
                    bookedSeats: bk.guests,
                  }
                : undefined);
            const displayTourTitle = tour?.title || bk.tourTitle || 'Trải nghiệm làng nghề';
            const displayProviderName = provider?.name || bk.providerName || 'Làng nghề';
            const statusMeta = BOOKING_STATUS_META[bk.status];
            const paymentMeta = PAYMENT_STATUS_META[bk.paymentStatus];
            const cancelReasonLabel = bk.cancelledReason
              ? CANCEL_REASON_META[bk.cancelledReason] || bk.cancelledReason
              : null;
            const policy = canUserRescheduleOrCancel(bk, slot);
            const bookableSlots = tour
              ? getBookableTourSlots(data.slots, tour.id).filter(
                  (s) => s.id !== bk.slotId && getSlotRemaining(s) >= bk.guests
                )
              : [];
            const craftMeta = bk.craftStatus ? CRAFT_DELIVERY_LABELS[bk.craftStatus] : null;
            const canReview =
              (bk.status === 'checked_in' || bk.status === 'completed') && !bk.reviewId;

            return (
              <article
                key={bk.id}
                className="rounded-3xl border border-border-warm bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)] overflow-hidden"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
                  {/* Left Boarding-Pass Info */}
                  <div className="space-y-2.5 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copyCode(bk.code)}
                        title="Sao chép mã đơn"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-surface-muted font-mono text-xs font-bold text-ink hover:text-accent cursor-pointer"
                      >
                        <span>{bk.code}</span>
                        {copiedCode === bk.code ? (
                          <Check className="w-3 h-3 text-success" />
                        ) : (
                          <Copy className="w-3 h-3 text-ink-muted" />
                        )}
                      </button>
                      <span
                        className={`px-2.5 py-1 rounded-full text-xs font-semibold ${statusMeta?.cls || ''}`}
                      >
                        {statusMeta?.label || bk.status}
                      </span>
                      {bk.refundAmount ? (
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                            paymentMeta?.cls || 'bg-teal-soft text-teal'
                          }`}
                        >
                          Hoàn tiền: {formatVND(bk.refundAmount)} · {paymentMeta?.label || bk.paymentStatus}
                        </span>
                      ) : bk.status === 'cancelled' || bk.status === 'expired' || bk.status === 'no_show' ? (
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-semibold ${
                            paymentMeta?.cls || 'bg-parchment text-ink-muted'
                          }`}
                        >
                          {bk.paymentStatus === 'non_refundable'
                            ? 'Không hoàn tiền (0%)'
                            : bk.paymentStatus === 'unpaid'
                              ? 'Chưa thanh toán'
                              : paymentMeta?.label || bk.paymentStatus}
                        </span>
                      ) : null}
                      {cancelReasonLabel && (
                        <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-surface-muted text-ink-muted">
                          {cancelReasonLabel}
                        </span>
                      )}
                    </div>

                    <div>
                      {tour ? (
                        <a
                          href={`/tours/${tour.id}`}
                          onClick={(e) => {
                            e.preventDefault();
                            onNavigate(`/tours/${tour.id}`);
                          }}
                          className="font-display font-bold text-xl sm:text-2xl text-ink hover:text-accent transition-colors"
                        >
                          {displayTourTitle}
                        </a>
                      ) : (
                        <p className="font-display font-bold text-xl sm:text-2xl text-ink">
                          {displayTourTitle}
                        </p>
                      )}
                      {!tour && bk.tourStatus && bk.tourStatus !== 'published' && (
                        <p className="mt-0.5 text-[11px] font-medium text-warning-strong">
                          {bk.tourStatus === 'pending_review'
                            ? 'Tour đang được cập nhật và chờ Admin kiểm duyệt lại.'
                            : bk.tourStatus === 'suspended'
                              ? 'Tour đang tạm đình chỉ.'
                              : 'Tour hiện không còn mở bán.'}
                        </p>
                      )}
                      <p className="mt-1 text-sm text-ink-muted">
                        {displayProviderName} ·{' '}
                        <strong className="text-ink">{bk.guests} khách</strong> · Tổng thanh toán{' '}
                        <span className="font-mono font-bold text-accent">
                          {formatVND(bk.totalAmount)}
                        </span>
                      </p>
                    </div>

                    {slot && (
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-canvas border border-border-warm text-xs font-medium text-ink">
                        <Calendar className="w-3.5 h-3.5 text-accent" />
                        <span>
                          {formatSlotDate(slot.date)} · <strong>{slot.startTime}</strong> (Giờ VN UTC+7)
                        </span>
                      </div>
                    )}

                    {/* Visual 4-Stage Craft Return Lifecycle Tracker */}
                    {craftMeta && bk.craftStatus && bk.craftStatus !== 'none' && (
                      <div className="mt-3 p-3.5 rounded-2xl bg-canvas border border-border-warm space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-ink inline-flex items-center gap-1.5">
                            <Package className="w-4 h-4 text-accent" />
                            Tiến độ hoàn thiện thành phẩm
                          </span>
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${craftMeta.cls}`}>
                            {craftMeta.label}
                          </span>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5">
                          {CRAFT_STEPS.map((st, idx) => {
                            const reached = craftMeta.stepIndex >= idx + 1;
                            return (
                              <div key={st.key} className="space-y-1">
                                <div
                                  className={`h-1.5 rounded-full ${
                                    reached ? 'bg-accent' : 'bg-surface-muted'
                                  }`}
                                />
                                <p
                                  className={`text-[10px] leading-tight ${
                                    reached ? 'font-semibold text-ink' : 'text-ink-muted'
                                  }`}
                                >
                                  {st.short}
                                </p>
                              </div>
                            );
                          })}
                        </div>
                        {bk.craftNote && (
                          <p className="text-xs text-ink-body bg-surface px-3 py-1.5 rounded-lg border border-border-warm">
                            Ghi chú từ xưởng: <strong>{bk.craftNote}</strong>
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right Perforated QR Ticket Stub */}
                  {bk.status === 'pending' && (
                    <div className="md:pl-6 md:border-l md:border-dashed md:border-border flex flex-col items-center justify-center p-4 rounded-2xl bg-canvas border border-border-warm shrink-0">
                      <div
                        className="select-none"
                        onClick={() => handlePendingQrClick(bk)}
                        onMouseDown={(e) => {
                          if (e.detail > 1) e.preventDefault();
                        }}
                      >
                        <QrCodeSvg
                          value={`VIETQR:${bk.orderRef || bk.code}:${bk.totalAmount}`}
                          size={120}
                        />
                      </div>
                      <span className="mt-2 font-mono font-bold text-xs text-accent">
                        {formatVND(bk.totalAmount)}
                      </span>
                      <span className="mt-0.5 font-mono text-[10px] text-ink-muted">
                        CK: <strong className="text-ink">{bk.code}</strong>
                      </span>
                    </div>
                  )}

                  {bk.status === 'confirmed' && bk.checkinToken && (
                    <div className="md:pl-6 md:border-l md:border-dashed md:border-border flex flex-col items-center justify-center p-4 rounded-2xl bg-canvas border border-border-warm shrink-0">
                      <QrCodeSvg value={bk.checkinToken} size={120} />
                      <span className="mt-2 inline-flex items-center gap-1 font-mono text-[11px] font-semibold text-ink">
                        <ShieldCheck className="w-3.5 h-3.5 text-success" />
                        QR ES256 · 1 LẦN
                      </span>
                      <button
                        type="button"
                        onClick={() => setZoomQrBooking(bk)}
                        className="mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-accent-soft text-accent text-[11px] font-semibold hover:bg-accent hover:text-white transition-colors cursor-pointer"
                      >
                        <Maximize2 className="w-3 h-3" />
                        <span>Phóng to vé QR</span>
                      </button>
                    </div>
                  )}
                </div>

                {/* Actions Footer */}
                <div className="mt-5 pt-4 ticket-divider flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    {bk.status === 'pending' && bk.paymentUrl && bk.orderRef && (
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/dev/mock-pay?order_ref=${encodeURIComponent(bk.orderRef!)}`)
                        }
                        className="px-4 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
                      >
                        <CreditCard className="w-3.5 h-3.5" />
                        <span>Thanh toán ngay</span>
                        <ExternalLink className="w-3 h-3" />
                      </button>
                    )}

                    {bk.status === 'pending' && (
                      <span className="text-xs text-ink-muted inline-flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 text-warning-strong" />
                        <span>Giữ chỗ còn</span>
                        <HoldCountdown expiresAt={bk.holdExpiresAt} />
                      </span>
                    )}

                    {policy.canReschedule && bookableSlots.length > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmCancelId(null);
                          setReschedulingId(reschedulingId === bk.id ? null : bk.id);
                        }}
                        className="px-3.5 min-h-10 py-2 rounded-xl border border-border bg-canvas hover:border-accent text-xs font-semibold text-ink inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5 text-accent" />
                        <span>Đổi khung giờ</span>
                      </button>
                    )}

                    {policy.canCancel && (
                      <button
                        type="button"
                        onClick={() => {
                          setReschedulingId(null);
                          setConfirmCancelId(confirmCancelId === bk.id ? null : bk.id);
                        }}
                        className="px-3.5 min-h-10 py-2 rounded-xl border border-danger-border bg-danger-soft text-xs font-semibold text-danger inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>
                          Hủy đơn (
                          {bk.status === 'confirmed' ? `hoàn ${policy.refundPercent}%` : 'miễn phí'}
                          )
                        </span>
                      </button>
                    )}

                    {canReview && (
                      <button
                        type="button"
                        onClick={() =>
                          setReviewingId(reviewingId === bk.id ? null : bk.id)
                        }
                        className="px-4 min-h-10 py-2 rounded-xl bg-night hover:bg-night-elevated text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5 text-[#F0C66F]" />
                        <span>Viết đánh giá trải nghiệm</span>
                      </button>
                    )}
                  </div>

                  {(bk.status === 'pending' || bk.status === 'confirmed') && (
                    <p className="text-[11px] text-ink-muted">{policy.policyNote}</p>
                  )}
                </div>

                {/* Safe Two-Step Cancel Confirmation Drawer */}
                {confirmCancelId === bk.id && (
                  <div className="mt-4 p-4 rounded-2xl bg-danger-soft/75 border border-danger-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start gap-2.5 text-xs text-danger">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-bold">Xác nhận hủy đơn {bk.code}?</p>
                        <p className="mt-0.5 text-ink-body">{policy.policyNote}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmCancelId(null)}
                        className="px-3.5 min-h-9 rounded-xl border border-border bg-surface text-xs font-medium text-ink cursor-pointer"
                      >
                        Giữ lại vé
                      </button>
                      <button
                        type="button"
                        disabled={busyBookingId === bk.id}
                        onClick={() => handleCancel(bk.id, policy.policyNote)}
                        className="px-3.5 min-h-9 rounded-xl bg-danger-strong disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        {busyBookingId === bk.id ? 'Đang hủy...' : 'Xác nhận hủy'}
                      </button>
                    </div>
                  </div>
                )}

                {/* Reschedule Slot Picker */}
                {reschedulingId === bk.id && (
                  <div className="mt-4 p-4 rounded-2xl bg-canvas border border-border-warm space-y-2.5">
                    <p className="text-xs font-bold text-ink">
                      Chọn khung giờ mới muốn chuyển sang:
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {bookableSlots.map((ns) => (
                        <button
                          key={ns.id}
                          type="button"
                          disabled={busyBookingId === bk.id}
                          onClick={() => handleReschedule(bk.id, ns.id)}
                          className="px-3.5 min-h-10 py-1.5 rounded-xl border border-border bg-surface hover:border-accent hover:text-accent disabled:opacity-50 text-xs font-medium text-ink transition-colors cursor-pointer"
                        >
                          {formatSlotDate(ns.date)} · {ns.startTime} (còn {getSlotRemaining(ns)} chỗ)
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Review Composer */}
                {reviewingId === bk.id && (
                  <div className="mt-4 p-4 rounded-2xl bg-canvas border border-border-warm space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-semibold text-ink">Đánh giá chất lượng buổi học:</span>
                      <div className="inline-flex items-center gap-1">
                        {[1, 2, 3, 4, 5].map((n) => (
                          <button
                            key={n}
                            type="button"
                            aria-label={`${n} sao`}
                            onClick={() => setRating(n)}
                            className="p-0.5 cursor-pointer"
                          >
                            <Star
                              className={`w-5 h-5 ${
                                n <= rating
                                  ? 'fill-[#E5A034] text-[#E5A034]'
                                  : 'text-border'
                              }`}
                            />
                          </button>
                        ))}
                      </div>
                    </div>
                    <textarea
                      rows={3}
                      maxLength={2000}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Chia sẻ cảm nhận thực tế về sự hướng dẫn của nghệ nhân và không gian xưởng..."
                      className="w-full p-3 rounded-xl bg-surface border border-border text-sm text-ink"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busyBookingId === bk.id}
                        onClick={() => handleReviewSubmit(bk.id)}
                        className="px-4 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        {busyBookingId === bk.id ? 'Đang gửi...' : 'Gửi đánh giá xác thực'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setReviewingId(null)}
                        className="px-3.5 min-h-10 py-2 rounded-xl border border-border text-xs font-medium text-ink-muted cursor-pointer"
                      >
                        Đóng
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {/* Fullscreen High-Contrast QR Boarding Modal for Workshop Check-in */}
      {zoomQrBooking && zoomQrBooking.checkinToken && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setZoomQrBooking(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Vé QR Check-in ${zoomQrBooking.code}`}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-surface border border-border-warm p-6 text-center shadow-[var(--shadow-float)] space-y-4"
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-accent">
                <QrCode className="w-4 h-4" />
                Vé Check-in tại xưởng
              </span>
              <button
                type="button"
                aria-label="Đóng vé phóng to"
                onClick={() => setZoomQrBooking(null)}
                className="w-8 h-8 rounded-lg border border-border inline-flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex justify-center py-3 bg-white rounded-2xl border border-border-warm">
              <QrCodeSvg value={zoomQrBooking.checkinToken} size={232} />
            </div>
            <div>
              <p className="font-mono font-bold text-lg text-ink">{zoomQrBooking.code}</p>
              <p className="text-xs text-ink-muted mt-0.5">
                {zoomQrBooking.visitorName} · {zoomQrBooking.guests} khách
              </p>
              <p className="mt-2 text-[11px] text-success-strong font-medium">
                Đưa màn hình này cho nghệ nhân quét camera hoặc nhập mã đơn
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
