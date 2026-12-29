import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Download,
  ExternalLink,
  Eye,
  Info,
  Lock,
  Maximize2,
  Package,
  QrCode,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Star,
  Ticket,
  X,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Booking, CraftDeliveryStatus, TourSlot } from '../types/domain';
import { formatSlotDate, formatVND, getSlotRemaining } from '../utils/business';
import {
  BOOKING_STATUS_META,
  CANCEL_REASON_META,
  CRAFT_DELIVERY_LABELS,
  PAYMENT_STATUS_META,
  canUserRescheduleOrCancel,
  formatHoursRemainingVi,
  getBookableTourSlots,
  getSlotRefundTier,
  resolveBookingSlotSnapshot,
} from '../utils/workflow';
import { QrCodeSvg } from '../components/QrCodeSvg';
import { HoldCountdown } from '../components/tour/HoldCountdown';
import {
  FilterTabs,
  HorizontalScrollArea,
  Modal,
  StatCard,
  StatusBadge,
  type BadgeTone,
  type FilterTabItem,
} from '../components/ui/DesignSystem';

type JourneyFilter = 'all' | 'active' | 'completed' | 'cancelled';

const CRAFT_STEPS: Array<{ key: CraftDeliveryStatus; short: string }> = [
  { key: 'crafting', short: 'Đang chế tác / nung' },
  { key: 'ready_pickup', short: 'Chờ nhận tại xưởng' },
  { key: 'shipped', short: 'Đang gửi ship' },
  { key: 'delivered', short: 'Đã nhận thành phẩm' },
];

const BOOKING_BADGE_TONE: Record<Booking['status'], BadgeTone> = {
  pending: 'warning',
  confirmed: 'moss',
  checked_in: 'info',
  completed: 'success',
  cancelled: 'neutral',
  expired: 'danger',
  no_show: 'neutral',
  refunded: 'info',
};

function getBookingStepState(status: Booking['status']): {
  step: 0 | 1 | 2 | 3;
  closed: boolean;
} {
  switch (status) {
    case 'pending':
      return { step: 0, closed: false };
    case 'confirmed':
      return { step: 1, closed: false };
    case 'checked_in':
      return { step: 2, closed: false };
    case 'completed':
      return { step: 3, closed: false };
    default:
      return { step: 0, closed: true };
  }
}

function JourneyStepper({ status }: { status: Booking['status'] }) {
  const { step, closed } = getBookingStepState(status);
  const steps = [
    { key: 'booked', label: 'Đặt vé', reached: step >= 1, active: step === 0 && !closed },
    { key: 'visit', label: 'Tham quan', reached: step >= 2, active: step === 1 && !closed },
    { key: 'done', label: 'Hoàn thành', reached: step >= 3, active: step === 2 && !closed },
  ];

  return (
    <div className="pt-1 pb-2" aria-label="Tiến trình hành trình">
      <div className="relative flex items-center justify-between max-w-md">
        <div
          className="absolute left-9 right-9 top-3.5 -translate-y-1/2 h-0.5 bg-border"
          aria-hidden="true"
        />
        {!closed && step >= 2 && (
          <div
            className={`absolute left-9 top-3.5 -translate-y-1/2 h-0.5 bg-moss transition-[width,right] duration-300 ${
              step >= 3 ? 'right-9' : 'w-[calc(50%-2.25rem)]'
            }`}
            aria-hidden="true"
          />
        )}

        {steps.map((st, idx) => (
          <div key={st.key} className="relative z-10 flex flex-col items-center gap-1.5 w-[72px] shrink-0">
            <div
              className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-bold border-2 transition-colors ${
                closed
                  ? 'bg-surface-muted border-border text-ink-muted'
                  : st.reached
                    ? 'bg-moss border-moss text-white shadow-xs'
                    : st.active
                      ? 'bg-surface border-moss text-moss'
                      : 'bg-surface border-border text-ink-muted'
              }`}
            >
              {!closed && st.reached ? (
                <Check className="w-3.5 h-3.5 stroke-[2.6]" aria-hidden="true" />
              ) : (
                <span className="font-mono text-[11px] tabular-nums">{idx + 1}</span>
              )}
            </div>
            <span
              className={`text-[11px] leading-none whitespace-nowrap ${
                closed
                  ? 'text-ink-muted'
                  : st.reached || st.active
                    ? 'font-semibold text-ink'
                    : 'text-ink-muted'
              }`}
            >
              {st.label}
            </span>
          </div>
        ))}
      </div>
      {closed && (
        <p className="mt-2 text-[11px] font-medium text-ink-muted">
          Hành trình đã khép lại ({BOOKING_STATUS_META[status]?.label || status}).
        </p>
      )}
    </div>
  );
}

/**
 * Client-side ticket download (PNG rendered from the live QR SVG element, falling back to SVG).
 */
function downloadTicketFromQr(
  container: HTMLElement | null,
  booking: Booking,
  tourTitle: string,
  slotLabel: string
) {
  const svgEl = container?.querySelector('svg');
  if (!svgEl) return;

  const serializer = new XMLSerializer();
  const svgString = serializer.serializeToString(svgEl);
  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const svgUrl = URL.createObjectURL(svgBlob);

  const triggerDownload = (href: string, filename: string, revoke?: () => void) => {
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (revoke) setTimeout(revoke, 1000);
  };

  const img = new Image();
  img.onload = () => {
    try {
      const width = 640;
      const height = 780;
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        triggerDownload(svgUrl, `ve-qr-${booking.code}.svg`, () => URL.revokeObjectURL(svgUrl));
        return;
      }

      // Warm cream heritage ticket background
      ctx.fillStyle = '#FFFDF9';
      ctx.fillRect(0, 0, width, height);

      // Top burgundy strip
      ctx.fillStyle = '#7A1C1D';
      ctx.fillRect(0, 0, width, 16);

      // Inner border
      ctx.strokeStyle = '#E6DBC9';
      ctx.lineWidth = 3;
      ctx.strokeRect(24, 34, width - 48, height - 58);

      // Brand label
      ctx.fillStyle = '#9E2A2B';
      ctx.font = 'bold 20px Georgia, serif';
      ctx.textAlign = 'center';
      ctx.fillText('DI SẢN SỐNG · VÉ TRẢI NGHIỆM QR', width / 2, 86);

      // Tour title (simple wrap)
      ctx.fillStyle = '#241B15';
      ctx.font = 'bold 24px sans-serif';
      const clippedTitle = tourTitle.length > 36 ? `${tourTitle.slice(0, 35)}…` : tourTitle;
      ctx.fillText(clippedTitle, width / 2, 134);

      // Metadata
      ctx.fillStyle = '#6B5C50';
      ctx.font = '18px sans-serif';
      if (slotLabel) {
        ctx.fillText(slotLabel, width / 2, 170);
      }
      ctx.fillText(`${booking.visitorName} · ${booking.guests} khách`, width / 2, 200);

      // QR frame
      const qrSize = 360;
      const qrX = (width - qrSize) / 2;
      const qrY = 232;
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(qrX - 14, qrY - 14, qrSize + 28, qrSize + 28);
      ctx.strokeStyle = '#D7C7B0';
      ctx.lineWidth = 2;
      ctx.strokeRect(qrX - 14, qrY - 14, qrSize + 28, qrSize + 28);
      ctx.drawImage(img, qrX, qrY, qrSize, qrSize);

      // Dashed divider
      ctx.save();
      ctx.setLineDash([8, 6]);
      ctx.strokeStyle = '#D7C7B0';
      ctx.beginPath();
      ctx.moveTo(56, 636);
      ctx.lineTo(width - 56, 636);
      ctx.stroke();
      ctx.restore();

      // Booking code & footer
      ctx.fillStyle = '#241B15';
      ctx.font = 'bold 28px monospace';
      ctx.fillText(booking.code, width / 2, 686);

      ctx.fillStyle = '#4A5D46';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText('Xuất trình mã QR điện tử tại xưởng để check-in', width / 2, 724);

      const pngUrl = canvas.toDataURL('image/png');
      URL.revokeObjectURL(svgUrl);
      triggerDownload(pngUrl, `ve-qr-${booking.code}.png`);
    } catch {
      triggerDownload(svgUrl, `ve-qr-${booking.code}.svg`, () => URL.revokeObjectURL(svgUrl));
    }
  };
  img.onerror = () => {
    triggerDownload(svgUrl, `ve-qr-${booking.code}.svg`, () => URL.revokeObjectURL(svgUrl));
  };
  img.src = svgUrl;
}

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
    fetchBookingRescheduleSlots,
    demoPayBooking,
    retryBookingPayment,
    submitReview,
  } = useApp();

  const [filter, setFilter] = useState<JourneyFilter>('all');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);
  const [confirmCancelId, setConfirmCancelId] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [detailBookingId, setDetailBookingId] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const [zoomQrBooking, setZoomQrBooking] = useState<Booking | null>(null);
  const [demoPayingId, setDemoPayingId] = useState<string | null>(null);
  const [retryingPaymentId, setRetryingPaymentId] = useState<string | null>(null);
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [hiddenRescheduleSlots, setHiddenRescheduleSlots] = useState<Record<string, TourSlot[]>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());
  const busyBookingRef = useRef(false);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const qrClicksRef = useRef<Map<string, { count: number; lastAt: number }>>(new Map());
  const qrContainersRef = useRef<Map<string, HTMLDivElement | null>>(new Map());
  const zoomQrContainerRef = useRef<HTMLDivElement | null>(null);

  // Schedule a single precision timer at the earliest unexpired pending hold's deadline
  // instead of re-rendering the entire 1,200-line page every second.
  const nextPendingExpiryMs = useMemo(() => {
    let earliest: number | null = null;
    for (const b of data.bookings) {
      if (b.status !== 'pending' || !b.holdExpiresAt) continue;
      const ts = new Date(b.holdExpiresAt).getTime();
      if (!Number.isFinite(ts) || ts <= nowMs) continue;
      if (earliest === null || ts < earliest) {
        earliest = ts;
      }
    }
    return earliest;
  }, [data.bookings, nowMs]);

  useEffect(() => {
    if (nextPendingExpiryMs === null) return;
    const delay = Math.max(50, nextPendingExpiryMs - Date.now() + 250);
    const id = window.setTimeout(() => setNowMs(Date.now()), Math.min(delay, 2_147_483_647));
    return () => window.clearTimeout(id);
  }, [nextPendingExpiryMs]);

  const isBookingHoldExpired = (bk: Booking) =>
    bk.status === 'expired' ||
    (bk.status === 'pending' &&
      Boolean(bk.holdExpiresAt) &&
      new Date(bk.holdExpiresAt).getTime() <= nowMs);

  const handlePendingQrClick = (bk: Booking) => {
    if (
      bk.status !== 'pending' ||
      bk.canRetryPayment ||
      isBookingHoldExpired(bk) ||
      demoPayingId === bk.id
    ) {
      return;
    }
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
          text: 'Thanh toán thành công! Vé QR check-in đã được phát hành.',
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
      active: myBookings.filter((b) => b.status === 'pending' || b.status === 'confirmed').length,
      completed: myBookings.filter(
        (b) => b.status === 'checked_in' || b.status === 'completed'
      ).length,
      cancelled: myBookings.filter(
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
    if (filter === 'active') {
      return myBookings.filter((b) => b.status === 'pending' || b.status === 'confirmed');
    }
    if (filter === 'completed') {
      return myBookings.filter((b) => b.status === 'checked_in' || b.status === 'completed');
    }
    if (filter === 'cancelled') {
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

  const tourById = useMemo(
    () => new Map(data.tours.map((t) => [t.id, t])),
    [data.tours]
  );
  const providerById = useMemo(
    () => new Map(data.providers.map((p) => [p.id, p])),
    [data.providers]
  );
  const slotById = useMemo(
    () => new Map(data.slots.map((s) => [s.id, s])),
    [data.slots]
  );

  const hiddenRescheduleTargetsKey = useMemo(
    () =>
      myBookings
        .filter(
          (b) =>
            !tourById.has(b.tourId) &&
            (b.status === 'pending' || b.status === 'confirmed') &&
            b.tourStatus !== 'suspended' &&
            b.tourStatus !== 'archived' &&
            b.tourStatus !== 'deleted'
        )
        .map((b) => `${b.id}:${b.slotId}:${b.rescheduleCount || 0}:${b.status}`)
        .join('|'),
    [myBookings, tourById]
  );

  useEffect(() => {
    if (!currentUser || currentUser.role !== 'customer') return;
    if (!hiddenRescheduleTargetsKey) {
      setHiddenRescheduleSlots({});
      return;
    }
    const targetIds = hiddenRescheduleTargetsKey
      .split('|')
      .map((entry) => entry.split(':')[0])
      .filter(Boolean);
    let cancelled = false;
    void Promise.all(
      targetIds.map(async (id) => [id, await fetchBookingRescheduleSlots(id)] as const)
    ).then((pairs) => {
      if (cancelled) return;
      const next: Record<string, TourSlot[]> = {};
      for (const [id, slots] of pairs) {
        next[id] = slots;
      }
      setHiddenRescheduleSlots(next);
    });
    return () => {
      cancelled = true;
    };
  }, [currentUser, hiddenRescheduleTargetsKey, fetchBookingRescheduleSlots]);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    };
  }, []);

  if (!currentUser || currentUser.role !== 'customer') {
    return null;
  }

  const copyCode = (code: string) => {
    navigator.clipboard?.writeText(code).catch(() => undefined);
    setCopiedCode(code);
    if (copyTimerRef.current !== null) clearTimeout(copyTimerRef.current);
    copyTimerRef.current = setTimeout(() => {
      copyTimerRef.current = null;
      setCopiedCode(null);
    }, 1800);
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

  const filterTabs: Array<FilterTabItem<JourneyFilter>> = [
    { id: 'all', label: 'Tất cả', count: counts.all },
    { id: 'active', label: 'Đã đặt / Chờ TT', count: counts.active },
    { id: 'completed', label: 'Hoàn thành', count: counts.completed },
    { id: 'cancelled', label: 'Đã hủy', count: counts.cancelled },
  ];

  const detailBooking = detailBookingId
    ? myBookings.find((b) => b.id === detailBookingId) || null
    : null;

  const resolveBookingMeta = (bk: Booking) => {
    const tour = tourById.get(bk.tourId);
    const provider = providerById.get(bk.providerId);
    const slotFromCatalog = slotById.get(bk.slotId);
    const slot = resolveBookingSlotSnapshot(bk, slotFromCatalog);
    return {
      tour,
      provider,
      slot,
      displayTourTitle: tour?.title || bk.tourTitle || 'Trải nghiệm làng nghề',
      displayProviderName: provider?.name || bk.providerName || 'Làng nghề',
      slotLabel: slot ? `${formatSlotDate(slot.date)} · ${slot.startTime}` : '',
    };
  };

  const zoomMeta = zoomQrBooking ? resolveBookingMeta(zoomQrBooking) : null;
  const detailMeta = detailBooking ? resolveBookingMeta(detailBooking) : null;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-6 page-enter">
      {/* Header */}
      <div className="rounded-3xl border border-border bg-surface p-6 sm:p-8 shadow-[var(--shadow-soft)] flex flex-col md:flex-row md:items-end justify-between gap-5">
        <div>
          <span className="eyebrow-pill-moss">Hành trình của {currentUser.name}</span>
          <h1 className="mt-3 font-display font-bold text-3xl sm:text-4xl text-ink tracking-tight">
            Hành trình và vé QR
          </h1>
          <p className="mt-2 text-sm text-ink-muted max-w-2xl leading-relaxed">
            Xuất trình mã QR điện tử tại xưởng để check-in, theo dõi tiến độ nung/sơn thành
            phẩm và quản lý đổi lịch hoặc hủy đơn minh bạch (hủy trước giờ học ≥48h: hoàn 100%,
            24–48h: hoàn 50%, &lt;24h: hoàn 0%).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('/passport')}
            className="px-4 min-h-11 py-2.5 rounded-xl border border-moss-border bg-moss-soft hover:bg-moss hover:text-white text-xs font-semibold text-moss transition-colors cursor-pointer"
          >
            Hộ chiếu di sản
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/tours')}
            className="px-4 min-h-11 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs sm:text-sm font-semibold shadow-[var(--shadow-soft)] transition-colors cursor-pointer"
          >
            + Đặt thêm trải nghiệm
          </button>
        </div>
      </div>

      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <StatCard
          label="Đang hoạt động"
          value={counts.active}
          hint="Đơn chờ xác nhận hoặc đã xác nhận"
          tone="moss"
          icon={<Ticket className="w-4 h-4" aria-hidden="true" />}
        />
        <StatCard
          label="Chờ thanh toán"
          value={myBookings.filter((b) => b.status === 'pending').length}
          hint="Giữ chỗ tạm thời trong 15 phút"
          tone="gold"
          icon={<CreditCard className="w-4 h-4" aria-hidden="true" />}
        />
        <StatCard
          label="Đã hoàn tất"
          value={counts.completed}
          hint="Đã check-in hoặc hoàn thành trải nghiệm"
          tone="info"
          icon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
        />
        <StatCard
          label="Tổng hành trình"
          value={counts.all}
          hint="Toàn bộ vé đã đặt trong sổ"
          tone="crimson"
          icon={<Calendar className="w-4 h-4" aria-hidden="true" />}
        />
      </div>

      {/* Status Filter Pill Tabs */}
      {myBookings.length > 0 && (
        <div className="flex items-center justify-between gap-4">
          <FilterTabs<JourneyFilter>
            items={filterTabs}
            value={filter}
            onChange={(next) => setFilter(next)}
            variant="crimson"
            ariaLabel="Lọc đơn đặt theo trạng thái"
          />
        </div>
      )}

      {feedback && (
        <div
          role="status"
          className={`px-4 py-3 rounded-2xl text-xs sm:text-sm font-medium border flex items-center justify-between gap-3 ${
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
        <div className="rounded-3xl border border-dashed border-border bg-surface p-12 text-center shadow-[var(--shadow-soft)]">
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
        <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center text-sm text-ink-muted">
          Không có đơn nào trong nhóm trạng thái này.
        </div>
      ) : (
        <div className="space-y-5">
          {visibleBookings.map((bk, idx) => {
            const { tour, slot, displayTourTitle, displayProviderName, slotLabel } =
              resolveBookingMeta(bk);
            const statusMeta = BOOKING_STATUS_META[bk.status];
            const paymentMeta = PAYMENT_STATUS_META[bk.paymentStatus];
            const cancelReasonLabel = bk.cancelledReason
              ? CANCEL_REASON_META[bk.cancelledReason] || bk.cancelledReason
              : null;
            const nowDate = new Date(nowMs);
            const policy = canUserRescheduleOrCancel(bk, slot, nowDate);
            const slotTier = slot ? getSlotRefundTier(slot, nowDate) : null;
            const bookableSlots = tour
              ? getBookableTourSlots(data.slots, tour.id, nowDate).filter(
                  (s) => s.id !== bk.slotId && getSlotRemaining(s) >= bk.guests
                )
              : (hiddenRescheduleSlots[bk.id] || []).filter(
                  (s) => s.id !== bk.slotId && getSlotRemaining(s) >= bk.guests
                );
            const craftMeta = bk.craftStatus ? CRAFT_DELIVERY_LABELS[bk.craftStatus] : null;
            const canReview =
              (bk.status === 'checked_in' || bk.status === 'completed') && !bk.reviewId;
            const holdExpired = isBookingHoldExpired(bk);
            const effectiveStatus = bk.status === 'pending' && holdExpired ? 'expired' : bk.status;
            const badgeTone = BOOKING_BADGE_TONE[effectiveStatus] || 'neutral';
            const badgeLabel =
              effectiveStatus === 'confirmed'
                ? 'Đã xác nhận'
                : BOOKING_STATUS_META[effectiveStatus]?.label || effectiveStatus;
            const timelineDot =
              effectiveStatus === 'confirmed' || effectiveStatus === 'completed'
                ? 'bg-moss border-moss'
                : effectiveStatus === 'pending'
                  ? 'bg-gold-bright border-gold-bright'
                  : effectiveStatus === 'checked_in'
                    ? 'bg-accent border-accent'
                    : 'bg-border-strong border-border-strong';

            return (
              <div key={bk.id} className="relative pl-4 sm:pl-6">
                {idx < visibleBookings.length - 1 && (
                  <span
                    className="absolute left-[5px] top-7 bottom-[-20px] w-px bg-border"
                    aria-hidden="true"
                  />
                )}
                <span
                  className={`absolute left-[5px] top-6 -translate-x-1/2 w-2.5 h-2.5 rounded-full border-2 ${timelineDot}`}
                  aria-hidden="true"
                />
                <article className="rounded-2xl border border-border bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)] overflow-hidden transition-shadow hover:shadow-[var(--shadow-card)]">
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-6">
                  {/* Left Ticket Info */}
                  <div className="space-y-3 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => copyCode(bk.code)}
                        title="Sao chép mã đơn"
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-cream border border-border font-mono text-xs font-bold text-ink hover:text-accent hover:border-accent-border transition-colors cursor-pointer"
                      >
                        <span>{bk.code}</span>
                        {copiedCode === bk.code ? (
                          <Check className="w-3 h-3 text-success" />
                        ) : (
                          <Copy className="w-3 h-3 text-ink-muted" />
                        )}
                      </button>

                      <StatusBadge tone={badgeTone} dot>
                        {badgeLabel}
                      </StatusBadge>

                      {bk.status === 'confirmed' && (
                        <StatusBadge tone="moss">Có vé QR</StatusBadge>
                      )}

                      {bk.refundAmount ? (
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                            paymentMeta?.cls || 'bg-teal-soft text-teal'
                          }`}
                        >
                          Hoàn tiền: {formatVND(bk.refundAmount)} · {paymentMeta?.label || bk.paymentStatus}
                        </span>
                      ) : bk.status === 'cancelled' ||
                        bk.status === 'expired' ||
                        bk.status === 'no_show' ? (
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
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
                          className="font-display font-bold text-xl sm:text-2xl text-ink hover:text-accent transition-colors leading-snug"
                        >
                          {displayTourTitle}
                        </a>
                      ) : (
                        <p className="font-display font-bold text-xl sm:text-2xl text-ink leading-snug">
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
                      {!tour && bk.tourStatus === 'published' && (bk.status === 'pending' || bk.status === 'confirmed') && (
                        <p className="mt-0.5 text-[11px] font-medium text-ink-muted">
                          Tour đang tạm ẩn với khách mới; đơn hiện tại của bạn vẫn được phục vụ và hỗ trợ đổi lịch.
                        </p>
                      )}
                      <p className="mt-1 text-sm text-ink-muted">
                        {displayProviderName} ·{' '}
                        <strong className="text-ink tabular-nums">{bk.guests} khách</strong> ·{' '}
                        <span className="font-mono font-bold text-accent tabular-nums">
                          {formatVND(bk.totalAmount)}
                        </span>
                      </p>
                    </div>

                    {slot && (
                      <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-canvas border border-border border-l-2 border-l-moss text-xs font-medium text-ink tabular-nums">
                        <Calendar className="w-3.5 h-3.5 text-accent shrink-0" />
                        <span>
                          {formatSlotDate(slot.date)} · <strong>{slot.startTime}</strong> (Giờ VN)
                        </span>
                      </div>
                    )}

                    {/* 3-Step Journey Stepper (ref-1.png) */}
                    <JourneyStepper status={bk.status} />

                    {/* Visual 4-Stage Craft Return Lifecycle Tracker */}
                    {craftMeta && bk.craftStatus && bk.craftStatus !== 'none' && (
                      <div className="mt-2 p-3.5 rounded-2xl bg-canvas border border-border space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="font-semibold text-ink inline-flex items-center gap-1.5">
                            <Package className="w-4 h-4 text-moss" />
                            Tiến độ hoàn thiện thành phẩm
                          </span>
                          <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${craftMeta.cls}`}>
                            {craftMeta.label}
                          </span>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                          {CRAFT_STEPS.map((st, idx) => {
                            const reached = craftMeta.stepIndex >= idx + 1;
                            return (
                              <div key={st.key} className="space-y-1">
                                <div
                                  className={`h-1.5 rounded-full ${
                                    reached ? 'bg-moss' : 'bg-surface-muted'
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
                          <p className="text-xs text-ink-body bg-surface px-3 py-1.5 rounded-lg border border-border">
                            Ghi chú từ xưởng: <strong>{bk.craftNote}</strong>
                          </p>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Right Perforated QR Ticket Stub */}
                  {bk.status === 'pending' && !holdExpired && (
                    <div className="md:pl-6 md:border-l md:border-dashed md:border-border flex flex-col items-center justify-center p-4 rounded-2xl bg-canvas border border-border shrink-0 w-full md:w-[196px]">
                      <div
                        className="select-none"
                        onClick={() => handlePendingQrClick(bk)}
                        onMouseDown={(e) => {
                          if (e.detail > 1) e.preventDefault();
                        }}
                      >
                        <QrCodeSvg
                          value={`VIETQR:${bk.orderRef || bk.code}:${bk.totalAmount}`}
                          size={128}
                        />
                      </div>
                      <span className="mt-2 font-mono font-bold text-xs text-accent tabular-nums">
                        {formatVND(bk.totalAmount)}
                      </span>
                      <span className="mt-0.5 font-mono text-[10px] text-ink-muted">
                        CK: <strong className="text-ink">{bk.code}</strong>
                      </span>
                    </div>
                  )}

                  {bk.status === 'confirmed' && bk.checkinToken && (
                    <div className="md:pl-6 md:border-l md:border-dashed md:border-border flex flex-col items-center justify-center p-4 rounded-2xl bg-canvas border border-border shrink-0 w-full md:w-[208px]">
                      <div
                        ref={(el) => {
                          qrContainersRef.current.set(bk.id, el);
                        }}
                      >
                        <QrCodeSvg value={bk.checkinToken} size={132} />
                      </div>
                      <span className="mt-2 inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-moss">
                        <ShieldCheck className="w-3.5 h-3.5 text-success" />
                        VÉ QR · DÙNG 1 LẦN
                      </span>
                      <div className="mt-2.5 flex flex-col gap-1.5 w-full">
                        <button
                          type="button"
                          onClick={() =>
                            downloadTicketFromQr(
                              qrContainersRef.current.get(bk.id) || null,
                              bk,
                              displayTourTitle,
                              slotLabel
                            )
                          }
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-[11px] font-semibold transition-colors cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Tải xuống vé</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => setZoomQrBooking(bk)}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-surface hover:border-moss hover:text-moss text-[11px] font-semibold text-ink transition-colors cursor-pointer"
                        >
                          <Maximize2 className="w-3 h-3" />
                          <span>Phóng to vé QR</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => copyCode(bk.checkinToken!)}
                          className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl border border-border bg-surface hover:border-moss hover:text-moss text-[11px] font-semibold text-ink transition-colors cursor-pointer"
                        >
                          {copiedCode === bk.checkinToken ? (
                            <Check className="w-3 h-3 text-success" />
                          ) : (
                            <Copy className="w-3 h-3 text-ink-muted" />
                          )}
                          <span>
                            {copiedCode === bk.checkinToken ? 'Đã chép mã vé QR' : 'Chép mã vé QR'}
                          </span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Pre-payment Last-Minute / Partial Refund Warning for Pending Bookings */}
                {bk.status === 'pending' && !holdExpired && slotTier?.tier === 'non_refundable' && (
                  <div
                    role="alert"
                    className="mt-4 rounded-2xl border border-danger-border bg-danger-soft/80 px-3.5 py-2.5 flex items-start gap-2.5 text-xs"
                  >
                    <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="text-ink-body leading-relaxed">
                      <strong className="text-danger">
                        Cảnh báo suất sát giờ (còn {formatHoursRemainingVi(slotTier.hoursUntilSlot)} trước giờ học):
                      </strong>{' '}
                      Bạn có thể hủy miễn phí lúc chưa thanh toán. Nếu tiếp tục thanh toán thành
                      công, đơn hủy sau đó sẽ được <strong className="text-danger">hoàn tiền 0%</strong>{' '}
                      (chỉ hỗ trợ đổi suất 1 lần).
                    </p>
                  </div>
                )}
                {bk.status === 'pending' && !holdExpired && slotTier?.tier === 'partial' && (
                  <div className="mt-4 rounded-2xl border border-warning-border bg-warning-soft/75 px-3.5 py-2.5 flex items-start gap-2.5 text-xs">
                    <Info className="w-4 h-4 text-warning-strong shrink-0 mt-0.5" aria-hidden="true" />
                    <p className="text-ink-body leading-relaxed">
                      <strong className="text-warning-strong">
                        Lưu ý trước khi thanh toán (còn {formatHoursRemainingVi(slotTier.hoursUntilSlot)}):
                      </strong>{' '}
                      Suất diễn ra trong 24–48 giờ tới — sau khi thanh toán, nếu hủy đơn bạn được{' '}
                      <strong>hoàn 50%</strong> (hoặc đổi suất miễn phí).
                    </p>
                  </div>
                )}

                {/* Perforated Divider & Actions Footer */}
                <div className="mt-5 pt-4 ticket-divider flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setDetailBookingId(bk.id)}
                      className="px-3.5 min-h-10 py-2 rounded-xl border border-border bg-surface hover:border-moss hover:text-moss text-xs font-semibold text-ink inline-flex items-center gap-1.5 transition-colors cursor-pointer"
                    >
                      <Eye className="w-3.5 h-3.5 text-moss" />
                      <span>Xem chi tiết</span>
                    </button>

                    {bk.status === 'pending' && !holdExpired && bk.paymentUrl && bk.orderRef && (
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

                    {bk.status === 'pending' && !holdExpired && !bk.paymentUrl && bk.canRetryPayment && (
                      <button
                        type="button"
                        disabled={retryingPaymentId === bk.id}
                        onClick={async () => {
                          setRetryingPaymentId(bk.id);
                          setFeedback(null);
                          const res = await retryBookingPayment(bk.id);
                          setRetryingPaymentId((cur) => (cur === bk.id ? null : cur));
                          if ('error' in res) {
                            setFeedback({ ok: false, text: res.error });
                            return;
                          }
                          if (
                            res.orderRef &&
                            (!res.paymentUrl || res.paymentUrl.includes('/dev/mock-pay'))
                          ) {
                            onNavigate(`/dev/mock-pay?order_ref=${encodeURIComponent(res.orderRef)}`);
                          } else if (res.paymentUrl && /^https?:\/\//i.test(res.paymentUrl)) {
                            window.location.assign(res.paymentUrl);
                          }
                        }}
                        className="px-4 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>
                          {retryingPaymentId === bk.id ? 'Đang tạo giao dịch...' : 'Thanh toán lại'}
                        </span>
                      </button>
                    )}

                    {bk.status === 'pending' && !holdExpired && (
                      <span className="text-xs text-ink-muted inline-flex items-center gap-1.5 px-1">
                        <Clock className="w-3.5 h-3.5 text-warning-strong" />
                        <span>Giữ chỗ còn</span>
                        <HoldCountdown
                          expiresAt={bk.holdExpiresAt}
                          onExpire={() => setNowMs(Date.now())}
                        />
                      </span>
                    )}

                    {(bk.status === 'expired' || (bk.status === 'pending' && holdExpired)) && (
                      <>
                        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-danger-soft border border-danger-border/80 text-xs font-semibold text-danger">
                          <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Đã hết hạn · Khóa thanh toán</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => onNavigate(`/tours/${bk.tourId}`)}
                          className="px-4 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Chọn lại trải nghiệm &amp; Đặt mới</span>
                        </button>
                      </>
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
                        className="px-4 min-h-10 py-2 rounded-xl bg-moss hover:bg-moss-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Star className="w-3.5 h-3.5 text-gold-bright fill-gold-bright" />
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
                  <div className="mt-4 p-4 rounded-2xl bg-canvas border border-border space-y-2.5">
                    <p className="text-xs font-bold text-ink">
                      Chọn khung giờ mới muốn chuyển sang:
                    </p>
                    <HorizontalScrollArea
                      variant="strip"
                      tone="canvas"
                      wheelToHorizontal
                      ariaLabel="Khung giờ khả dụng để đổi suất"
                      contentClassName="flex items-center gap-2 py-1"
                    >
                      {bookableSlots.map((ns) => {
                        const targetTier = getSlotRefundTier(ns, new Date(nowMs));
                        return (
                          <button
                            key={ns.id}
                            type="button"
                            disabled={busyBookingId === bk.id}
                            onClick={() => handleReschedule(bk.id, ns.id)}
                            className="px-3.5 min-h-10 py-1.5 rounded-xl border border-border bg-surface hover:border-accent hover:text-accent disabled:opacity-50 text-xs font-medium text-ink whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                          >
                            {formatSlotDate(ns.date)} · {ns.startTime} (còn {getSlotRemaining(ns)} chỗ
                            {targetTier.tier === 'non_refundable'
                              ? ' · sát giờ, hoàn 0%'
                              : targetTier.tier === 'partial'
                                ? ' · hoàn 50%'
                                : ''}
                            )
                          </button>
                        );
                      })}
                    </HorizontalScrollArea>
                  </div>
                )}

                {/* Review Composer */}
                {reviewingId === bk.id && (
                  <div className="mt-4 p-4 rounded-2xl bg-canvas border border-border space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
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
                                  ? 'fill-gold-bright text-gold-bright'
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
              </div>
            );
          })}
        </div>
      )}

      {/* Booking Detail Modal ("Xem chi tiết") */}
      <Modal
        open={Boolean(detailBooking && detailMeta)}
        onClose={() => setDetailBookingId(null)}
        title={detailMeta?.displayTourTitle || 'Chi tiết đơn đặt'}
        description={detailBooking ? `Mã vé: ${detailBooking.code}` : undefined}
        size="md"
        footer={
          detailBooking && detailMeta && (
            <>
              {detailBooking.status === 'confirmed' && detailBooking.checkinToken && (
                <button
                  type="button"
                  onClick={() =>
                    downloadTicketFromQr(
                      qrContainersRef.current.get(detailBooking.id) || null,
                      detailBooking,
                      detailMeta.displayTourTitle,
                      detailMeta.slotLabel
                    )
                  }
                  className="px-4 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Tải xuống vé</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setDetailBookingId(null)}
                className="px-4 min-h-10 py-2 rounded-xl border border-border bg-surface text-xs font-semibold text-ink cursor-pointer"
              >
                Đóng
              </button>
            </>
          )
        }
      >
        {detailBooking && detailMeta && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={BOOKING_BADGE_TONE[detailBooking.status]} dot>
                {detailBooking.status === 'confirmed'
                  ? 'Đã xác nhận'
                  : BOOKING_STATUS_META[detailBooking.status]?.label || detailBooking.status}
              </StatusBadge>
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${
                  PAYMENT_STATUS_META[detailBooking.paymentStatus]?.cls || ''
                }`}
              >
                {PAYMENT_STATUS_META[detailBooking.paymentStatus]?.label || detailBooking.paymentStatus}
              </span>
            </div>

            <JourneyStepper status={detailBooking.status} />

            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-2xl bg-canvas border border-border p-4 text-xs">
              <div>
                <dt className="text-ink-muted">Làng nghề</dt>
                <dd className="mt-0.5 font-semibold text-ink">{detailMeta.displayProviderName}</dd>
              </div>
              <div>
                <dt className="text-ink-muted">Khung giờ</dt>
                <dd className="mt-0.5 font-semibold text-ink tabular-nums">
                  {detailMeta.slotLabel ? `${detailMeta.slotLabel} (Giờ VN)` : '—'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Khách tham gia</dt>
                <dd className="mt-0.5 font-semibold text-ink">
                  {detailBooking.visitorName} ({detailBooking.guests} khách)
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Số điện thoại</dt>
                <dd className="mt-0.5 font-mono font-semibold text-ink">
                  {detailBooking.visitorPhone || '—'}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Tổng thanh toán</dt>
                <dd className="mt-0.5 font-mono font-bold text-accent text-sm tabular-nums">
                  {formatVND(detailBooking.totalAmount)}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">Ngày tạo đơn</dt>
                <dd className="mt-0.5 font-mono text-ink">
                  {new Date(detailBooking.createdAt).toLocaleString('vi-VN')}
                </dd>
              </div>
              {detailBooking.refundAmount ? (
                <div className="sm:col-span-2 pt-2 border-t border-dashed border-border">
                  <dt className="text-ink-muted">Số tiền hoàn lại</dt>
                  <dd className="mt-0.5 font-mono font-bold text-success-strong tabular-nums">
                    {formatVND(detailBooking.refundAmount)}
                  </dd>
                </div>
              ) : null}
              {detailBooking.craftStatus && detailBooking.craftStatus !== 'none' && (
                <div className="sm:col-span-2 pt-2 border-t border-dashed border-border">
                  <dt className="text-ink-muted">Tiến độ thành phẩm</dt>
                  <dd className="mt-0.5 font-semibold text-ink flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-moss" />
                    <span>{CRAFT_DELIVERY_LABELS[detailBooking.craftStatus].label}</span>
                  </dd>
                  {detailBooking.craftNote && (
                    <dd className="mt-1 text-ink-muted">{detailBooking.craftNote}</dd>
                  )}
                </div>
              )}
            </dl>
          </div>
        )}
      </Modal>

      {/* Fullscreen High-Contrast QR Boarding Modal for Workshop Check-in */}
      <Modal
        open={Boolean(zoomQrBooking && zoomQrBooking.checkinToken && zoomMeta)}
        onClose={() => setZoomQrBooking(null)}
        title={
          zoomQrBooking
            ? `Vé QR Check-in · ${zoomQrBooking.code}`
            : 'Vé QR Check-in tại xưởng'
        }
        description="Xuất trình mã QR điện tử tại xưởng để nghệ nhân điểm danh"
        size="sm"
        footer={
          zoomQrBooking &&
          zoomMeta && (
            <button
              type="button"
              onClick={() =>
                downloadTicketFromQr(
                  zoomQrContainerRef.current,
                  zoomQrBooking,
                  zoomMeta.displayTourTitle,
                  zoomMeta.slotLabel
                )
              }
              className="w-full sm:w-auto min-h-11 px-4 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              <span>Tải xuống vé QR (PNG)</span>
            </button>
          )
        }
      >
        {zoomQrBooking && zoomQrBooking.checkinToken && (
          <div className="text-center space-y-4">
            <span className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-accent">
              <QrCode className="w-4 h-4" aria-hidden="true" />
              Vé Check-in tại xưởng
            </span>
            <div
              ref={zoomQrContainerRef}
              className="flex justify-center py-3 bg-white rounded-2xl border border-border mx-auto w-fit px-4"
            >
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
        )}
      </Modal>
    </div>
  );
}
