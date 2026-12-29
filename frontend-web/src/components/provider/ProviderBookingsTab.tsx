import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Lock,
  QrCode,
  Search,
  ShieldCheck,
  Stamp,
  X,
} from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { Booking, CraftDeliveryStatus, Tour, TourSlot } from '../../types/domain';
import { formatSlotDate, formatVND } from '../../utils/business';
import {
  BOOKING_STATUS_META,
  CANCEL_REASON_META,
  CRAFT_DELIVERY_LABELS,
  PAYMENT_STATUS_META,
  formatSlotOperatingTimeRange,
  getBookingOperatingPhase,
  isBookingActionableNow,
  parseCheckInInput,
  resolveBookingSlotSnapshot,
} from '../../utils/workflow';
import { CraftReturnQueuePanel } from './CraftReturnQueuePanel';
import { QrCameraScannerButton } from './QrCameraScannerButton';
import { SessionCheckInPanel } from './SessionCheckInPanel';
import { FilterTabs, StatusBadge, type BadgeTone } from '../ui/DesignSystem';

type StatusFilter = 'all' | 'confirmed' | 'checked_in' | 'completed' | 'pending' | 'closed';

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

const PAYMENT_BADGE_TONE: Record<Booking['paymentStatus'], BadgeTone> = {
  unpaid: 'neutral',
  paid: 'success',
  non_refundable: 'warning',
  refund_pending: 'warning',
  partially_refunded: 'info',
  refunded: 'info',
  refund_failed: 'danger',
  refund_rejected: 'danger',
};

export function ProviderBookingsTab({
  bookings,
  tours,
  slots,
  nowDate = new Date(),
}: {
  bookings: Booking[];
  tours: Tour[];
  slots: TourSlot[];
  nowDate?: Date;
}) {
  const { checkInBooking, stampBookingComplete, updateBookingCraftStatus } = useApp();
  const [qrInput, setQrInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [busyAction, setBusyAction] = useState(false);
  const [cameraUnavailable, setCameraUnavailable] = useState(false);
  const busyActionRef = useRef(false);
  const qrInputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

  const tourMap = useMemo(() => new Map(tours.map((t) => [t.id, t])), [tours]);
  const slotMap = useMemo(() => new Map(slots.map((s) => [s.id, s])), [slots]);
  const activeOperatingBookingsCount = useMemo(
    () =>
      bookings.filter((b) =>
        isBookingActionableNow(b, slotMap.get(b.slotId), tourMap.get(b.tourId), nowDate)
      ).length,
    [bookings, slotMap, tourMap, nowDate]
  );

  const handleCopyCode = async (code: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(code);
      } else {
        const ta = document.createElement('textarea');
        ta.value = code;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
    } catch {
      // clipboard may be unavailable; still confirm the click feedback
    }
    setCopiedCode(code);
    if (copyTimerRef.current) window.clearTimeout(copyTimerRef.current);
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedCode((cur) => (cur === code ? null : cur));
    }, 1800);
  };

  const extractBookingIdOrCodeFromQrOrRaw = (val: string): string => {
    const parts = val.split('.');
    if (parts.length === 3) {
      try {
        const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
        const decoded = JSON.parse(atob(b64));
        if (typeof decoded?.sub === 'string' && decoded.sub) return decoded.sub;
        if (typeof decoded?.code === 'string' && decoded.code) return decoded.code;
      } catch {
        // fall through to raw value
      }
    }
    return val;
  };

  const focusQrDeskForBooking = (bk: Booking) => {
    const phase = getBookingOperatingPhase(
      bk,
      slotMap.get(bk.slotId),
      tourMap.get(bk.tourId),
      new Date()
    );
    if (phase === 'upcoming') {
      setFeedback({
        tone: 'error',
        text: `Suất của đơn ${bk.code} chưa đến thời gian hoạt động. Chỉ có thể check-in trong khoảng từ thời gian bắt đầu đến thời gian kết thúc suất.`,
      });
      return;
    }
    if (phase === 'ended') {
      setFeedback({
        tone: 'error',
        text: `Suất của đơn ${bk.code} đã kết thúc thời gian hoạt động nên không thể check-in.`,
      });
      return;
    }
    setQrInput(bk.code);
    setFeedback({
      tone: 'info',
      text: `Mở camera để quét vé QR của khách ${bk.visitorName} (${bk.code}), hoặc bấm "Xác nhận Check-in" bên dưới bằng mã đơn ${bk.code} nếu không thể dùng camera.`,
    });
    qrInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    qrInputRef.current?.focus();
  };

  const handleQrSubmit = async (rawValue: string, mode: 'checkin' | 'stamp') => {
    if (busyActionRef.current) return;
    const val = rawValue.trim();
    if (!val) {
      setFeedback({
        tone: 'error',
        text:
          mode === 'checkin'
            ? 'Vui lòng quét mã QR trên vé, dán mã vé QR hoặc nhập mã đơn DSS-XXXXXX để check-in.'
            : 'Vui lòng nhập mã đơn DSS-XXXXXX hoặc quét vé QR để đóng dấu hoàn tất.',
      });
      return;
    }
    const parsedCheckIn = mode === 'checkin' ? parseCheckInInput(val) : null;
    if (mode === 'checkin' && parsedCheckIn?.kind === 'invalid') {
      setFeedback({
        tone: 'error',
        text: 'Mã không hợp lệ. Vui lòng quét/dán mã vé QR của khách hoặc nhập đúng mã đơn dạng DSS-XXXXXX.',
      });
      return;
    }
    const targetIdOrCode = extractBookingIdOrCodeFromQrOrRaw(val);
    const matchedBooking = bookings.find(
      (b) =>
        b.id === targetIdOrCode ||
        b.code.toUpperCase() === targetIdOrCode.toUpperCase()
    );
    if (matchedBooking) {
      const phase = getBookingOperatingPhase(
        matchedBooking,
        slotMap.get(matchedBooking.slotId),
        tourMap.get(matchedBooking.tourId),
        new Date()
      );
      if (phase === 'upcoming') {
        setFeedback({
          tone: 'error',
          text:
            mode === 'checkin'
              ? `Suất của đơn ${matchedBooking.code} chưa đến thời gian hoạt động. Chỉ có thể check-in trong khoảng từ thời gian bắt đầu đến thời gian kết thúc suất.`
              : `Suất của đơn ${matchedBooking.code} chưa đến thời gian hoạt động. Chỉ có thể đóng dấu hoàn tất trong khoảng từ thời gian bắt đầu đến thời gian kết thúc suất.`,
        });
        return;
      }
      if (phase === 'ended') {
        setFeedback({
          tone: 'error',
          text:
            mode === 'checkin'
              ? `Suất của đơn ${matchedBooking.code} đã kết thúc thời gian hoạt động nên không thể check-in.`
              : `Suất của đơn ${matchedBooking.code} đã kết thúc thời gian hoạt động nên không thể đóng dấu hoàn tất.`,
        });
        return;
      }
    }
    busyActionRef.current = true;
    setBusyAction(true);
    setFeedback(null);
    try {
      if (mode === 'checkin' && parsedCheckIn && parsedCheckIn.kind !== 'invalid') {
        const res = await checkInBooking(
          parsedCheckIn.kind === 'token'
            ? { token: parsedCheckIn.token }
            : { code: parsedCheckIn.code }
        );
        if (res.ok) setQrInput('');
        setFeedback({ tone: res.ok ? 'success' : 'error', text: res.message });
      } else {
        const res = await stampBookingComplete(targetIdOrCode);
        if (res.ok) setQrInput('');
        setFeedback({ tone: res.ok ? 'success' : 'error', text: res.message });
      }
    } finally {
      busyActionRef.current = false;
      setBusyAction(false);
    }
  };

  const filtered = useMemo(() => {
    return bookings.filter((b) => {
      if (statusFilter === 'closed') {
        if (
          b.status !== 'cancelled' &&
          b.status !== 'expired' &&
          b.status !== 'refunded' &&
          b.status !== 'no_show'
        ) {
          return false;
        }
      } else if (statusFilter !== 'all' && b.status !== statusFilter) {
        return false;
      }
      if (!search.trim()) return true;
      const q = search.trim().toLowerCase();
      return (
        b.code.toLowerCase().includes(q) ||
        b.visitorName.toLowerCase().includes(q) ||
        b.visitorPhone.includes(q)
      );
    });
  }, [bookings, search, statusFilter]);

  const statusCounts = useMemo(() => {
    const closedStatuses = new Set(['cancelled', 'expired', 'refunded', 'no_show']);
    return {
      all: bookings.length,
      confirmed: bookings.filter((b) => b.status === 'confirmed').length,
      checked_in: bookings.filter((b) => b.status === 'checked_in').length,
      completed: bookings.filter((b) => b.status === 'completed').length,
      pending: bookings.filter((b) => b.status === 'pending').length,
      closed: bookings.filter((b) => closedStatuses.has(b.status)).length,
    };
  }, [bookings]);

  const filterPills: Array<{ id: StatusFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: statusCounts.all },
    { id: 'confirmed', label: 'Chờ Check-in', count: statusCounts.confirmed },
    { id: 'checked_in', label: 'Đang tại xưởng', count: statusCounts.checked_in },
    { id: 'completed', label: 'Hoàn tất', count: statusCounts.completed },
    { id: 'pending', label: 'Chờ thanh toán', count: statusCounts.pending },
    { id: 'closed', label: 'Đã đóng / Hủy', count: statusCounts.closed },
  ];

  return (
    <div className="space-y-6">
      {/* Sleek Studio QR Check-in Toolbar */}
      <div className="rounded-2xl border border-border bg-surface overflow-hidden shadow-[var(--shadow-soft)]">
        <div className="bg-cream/60 border-b border-border px-5 sm:px-6 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span
              className="w-10 h-10 rounded-xl bg-moss-soft border border-moss-border flex items-center justify-center text-moss shrink-0"
              aria-hidden="true"
            >
              <QrCode className="w-5 h-5" />
            </span>
            <div>
              <h2 className="font-display font-bold text-lg text-ink">
                Bàn đón khách &amp; Quét vé QR
              </h2>
              <p className="text-xs text-ink-muted">
                Quét camera vé QR trực tiếp, dán mã vé QR hoặc nhập mã đơn DSS-XXXXXX nếu không thể sử dụng camera.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface border border-border font-mono text-[11px] font-semibold text-moss">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            Vé QR bảo mật
          </span>
        </div>

        <div className="p-5 sm:p-6 space-y-4">
          {/* 2-Step Visual Workflow Strip */}
          <ol
            className="grid grid-cols-1 sm:grid-cols-2 gap-2.5"
            aria-label="Quy trình check-in QR gồm 2 bước"
          >
            <li className="rounded-xl border border-accent-border bg-accent-soft/60 px-3.5 py-2.5 flex items-start gap-2.5">
              <span
                className="w-6 h-6 rounded-full bg-accent text-white text-[11px] font-bold font-mono inline-flex items-center justify-center shrink-0 tabular-nums"
                aria-hidden="true"
              >
                1
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-ink">
                  Bước 1: Quét vé QR hoặc nhập mã đơn
                </p>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  Mở camera quét vé QR do khách xuất trình, hoặc nhập mã đơn DSS-XXXXXX nếu không thể sử dụng camera.
                </p>
              </div>
            </li>
            <li className="rounded-xl border border-moss-border bg-moss-soft/70 px-3.5 py-2.5 flex items-start gap-2.5">
              <span
                className="w-6 h-6 rounded-full bg-moss text-white text-[11px] font-bold font-mono inline-flex items-center justify-center shrink-0 tabular-nums"
                aria-hidden="true"
              >
                2
              </span>
              <div className="min-w-0">
                <p className="text-xs font-bold text-ink">
                  Bước 2: Xác nhận khách vào xưởng &amp; hoàn tất trải nghiệm
                </p>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  Xác nhận check-in một lần và đóng dấu hoàn tất trong thời gian hoạt động của suất (từ thời gian bắt đầu đến thời gian kết thúc).
                </p>
              </div>
            </li>
          </ol>

          {activeOperatingBookingsCount === 0 && (
            <div className="rounded-xl border border-border bg-cream/70 px-3.5 py-2.5 flex items-center gap-2 text-xs text-ink-muted">
              <Clock className="w-4 h-4 shrink-0 text-warning-strong" aria-hidden="true" />
              <span>
                Hiện chưa có suất nào nằm trong thời gian hoạt động. Nút check-in và đóng dấu sẽ tự động mở khóa khi suất bắt đầu.
              </span>
            </div>
          )}

          <QrCameraScannerButton
            onCameraUnavailable={() => setCameraUnavailable(true)}
            onDetected={(val) => {
              setQrInput(val);
              handleQrSubmit(val, 'checkin');
            }}
          />

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              ref={qrInputRef}
              type="text"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="Dán mã vé QR của khách hoặc nhập mã đơn DSS-XXXXXX..."
              aria-label="Mã vé QR hoặc mã đơn để check-in"
              className="flex-1 h-11 px-3.5 rounded-xl bg-canvas border border-border font-mono text-xs text-ink focus:border-accent"
            />
            <button
              type="button"
              disabled={busyAction}
              onClick={() => handleQrSubmit(qrInput, 'checkin')}
              className="min-h-11 px-4 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>Xác nhận Check-in</span>
            </button>
            <button
              type="button"
              disabled={busyAction}
              onClick={() => handleQrSubmit(qrInput, 'stamp')}
              className="min-h-11 px-4 rounded-xl bg-moss hover:bg-moss-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shadow-2xs cursor-pointer"
            >
              <Stamp className="w-4 h-4" aria-hidden="true" />
              <span>Hoàn tất &amp; Đóng dấu</span>
            </button>
          </div>

          {feedback && (
            <div
              role="status"
              className={`px-4 py-2.5 rounded-xl text-xs font-semibold border ${
                feedback.tone === 'success'
                  ? 'bg-success-soft border-success-border text-success-strong'
                  : feedback.tone === 'info'
                    ? 'bg-info-soft border-info-border text-info'
                    : 'bg-danger-soft border-danger-border text-danger'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>
      </div>

      {/* Session Quick Attendance */}
      <SessionCheckInPanel
        tours={tours}
        slots={slots}
        bookings={bookings}
        nowDate={nowDate}
        cameraUnavailable={cameraUnavailable}
        busy={busyAction}
        onCheckIn={(id) => {
          const b = bookings.find((x) => x.id === id);
          if (!b) return;
          if (cameraUnavailable) {
            void handleQrSubmit(b.code, 'checkin');
          } else {
            focusQrDeskForBooking(b);
          }
        }}
        onStamp={async (id) => {
          if (busyActionRef.current) return;
          const b = bookings.find((x) => x.id === id);
          if (b) {
            const phase = getBookingOperatingPhase(
              b,
              slotMap.get(b.slotId),
              tourMap.get(b.tourId),
              new Date()
            );
            if (phase === 'upcoming') {
              setFeedback({
                tone: 'error',
                text: `Suất của đơn ${b.code} chưa đến thời gian hoạt động. Chỉ có thể đóng dấu hoàn tất trong khoảng từ thời gian bắt đầu đến thời gian kết thúc suất.`,
              });
              return;
            }
            if (phase === 'ended') {
              setFeedback({
                tone: 'error',
                text: `Suất của đơn ${b.code} đã kết thúc thời gian hoạt động nên không thể đóng dấu hoàn tất.`,
              });
              return;
            }
          }
          busyActionRef.current = true;
          setBusyAction(true);
          setFeedback(null);
          try {
            const res = await stampBookingComplete(id);
            setFeedback({ tone: res.ok ? 'success' : 'error', text: res.message });
          } finally {
            busyActionRef.current = false;
            setBusyAction(false);
          }
        }}
      />

      {/* Workshop Bookings Directory */}
      <div className="rounded-2xl border border-border bg-surface p-5 sm:p-6 space-y-4 shadow-[var(--shadow-soft)]">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="min-w-0 flex-1 space-y-2">
            <h3 className="font-display font-bold text-lg text-ink">
              Danh sách đơn đặt của xưởng ({filtered.length})
            </h3>
            <FilterTabs<StatusFilter>
              items={filterPills}
              value={statusFilter}
              onChange={setStatusFilter}
              variant="crimson"
              tone="surface"
              ariaLabel="Lọc đơn đặt của xưởng theo trạng thái"
            />
          </div>

          <div className="relative w-full lg:w-72 shrink-0">
            <Search
              className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã đơn, tên khách, SĐT..."
              aria-label="Tìm kiếm đơn đặt theo mã đơn, tên khách hoặc số điện thoại"
              className="w-full h-10 pl-9 pr-10 rounded-xl bg-canvas border border-border text-xs text-ink focus:border-accent"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border bg-canvas py-10 text-center text-xs text-ink-muted">
            Không có đơn đặt nào khớp với bộ lọc hiện tại.
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map((bk) => {
              const tour = tourMap.get(bk.tourId);
              const slot = slotMap.get(bk.slotId);
              const meta = BOOKING_STATUS_META[bk.status];
              const payMeta = PAYMENT_STATUS_META[bk.paymentStatus];
              const isClosed =
                bk.status === 'cancelled' ||
                bk.status === 'expired' ||
                bk.status === 'refunded' ||
                bk.status === 'no_show';
              const displayTourTitle = tour?.title || bk.tourTitle || 'Trải nghiệm làng nghề';
              const resolvedSlot = resolveBookingSlotSnapshot(bk, slot);
              const durationMin = tour?.durationMinutes ?? 120;
              const operatingPhase = getBookingOperatingPhase(bk, slot, tour, nowDate);
              const inOperatingWindow = operatingPhase === 'active';
              const lockBadgeLabel =
                operatingPhase === 'upcoming'
                  ? 'Chưa đến giờ hoạt động'
                  : operatingPhase === 'ended'
                    ? 'Đã hết giờ hoạt động'
                    : null;
              const lockTitle =
                operatingPhase === 'upcoming'
                  ? 'Khóa: Suất chưa nằm trong thời gian hoạt động'
                  : operatingPhase === 'ended'
                    ? 'Khóa: Suất đã kết thúc thời gian hoạt động'
                    : undefined;
              const displaySlotText = resolvedSlot
                ? `${formatSlotDate(resolvedSlot.date)} ${formatSlotOperatingTimeRange(resolvedSlot, durationMin)}`
                : '';
              const isCopied = copiedCode === bk.code;
              return (
                <div
                  key={bk.id}
                  className="rounded-2xl border border-border bg-canvas p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 hover:border-border-strong/80 transition-colors"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 pl-2 pr-1 py-0.5 rounded-md bg-surface border border-border">
                        <span className="font-mono text-xs font-bold text-ink tabular-nums">
                          {bk.code}
                        </span>
                        <button
                          type="button"
                          onClick={() => void handleCopyCode(bk.code)}
                          aria-label={
                            isCopied
                              ? `Đã sao chép mã đơn ${bk.code}`
                              : `Sao chép mã đơn ${bk.code}`
                          }
                          title="Sao chép mã đơn"
                          className="w-7 h-7 rounded-md inline-flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
                        >
                          {isCopied ? (
                            <Check className="w-3.5 h-3.5 text-success-strong" aria-hidden="true" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                        </button>
                      </span>
                      <StatusBadge tone={BOOKING_BADGE_TONE[bk.status] || 'neutral'} dot>
                        {meta?.label || bk.status}
                      </StatusBadge>
                      {isClosed && !(bk.status === 'refunded' && bk.paymentStatus === 'refunded') && (
                        <StatusBadge tone={PAYMENT_BADGE_TONE[bk.paymentStatus] || 'neutral'}>
                          {payMeta?.label || bk.paymentStatus}
                        </StatusBadge>
                      )}
                      {bk.cancelledReason && (
                        <span className="text-[11px] text-ink-muted">
                          ({CANCEL_REASON_META[bk.cancelledReason] || bk.cancelledReason})
                        </span>
                      )}
                      {(bk.status === 'checked_in' || bk.status === 'completed') &&
                        bk.checkinMethod === 'code_fallback' && (
                          <StatusBadge tone="neutral">Check-in mã đơn</StatusBadge>
                        )}
                    </div>
                    <p className="text-sm font-semibold text-ink">
                      {displayTourTitle} · <span className="text-accent">{bk.visitorName}</span> (
                      {bk.guests} khách)
                    </p>
                    <p className="text-xs text-ink-muted tabular-nums">
                      SĐT: <span className="font-mono">{bk.visitorPhone}</span> · CCCD:{' '}
                      <span className="font-mono">{bk.visitorCccd}</span>
                      {displaySlotText ? ` · ${displaySlotText}` : ''} ·{' '}
                      <span className="font-mono font-bold text-ink">
                        {formatVND(bk.totalAmount)}
                      </span>
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {bk.status === 'pending' && (
                      <span className="text-xs font-medium text-warning-strong bg-warning-soft border border-warning-border px-3 py-1.5 rounded-xl">
                        Chờ cổng thanh toán xác nhận
                      </span>
                    )}
                    {bk.status === 'confirmed' && (
                      <>
                        {!inOperatingWindow && lockBadgeLabel && (
                          <StatusBadge
                            tone={operatingPhase === 'upcoming' ? 'warning' : 'neutral'}
                          >
                            {lockBadgeLabel}
                          </StatusBadge>
                        )}
                        <button
                          type="button"
                          disabled={busyAction || !inOperatingWindow}
                          title={lockTitle}
                          onClick={() => {
                            if (cameraUnavailable) {
                              void handleQrSubmit(bk.code, 'checkin');
                            } else {
                              focusQrDeskForBooking(bk);
                            }
                          }}
                          className="px-3.5 min-h-[40px] py-2 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {!inOperatingWindow && (
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>Check-in ngay</span>
                        </button>
                      </>
                    )}
                    {bk.status === 'checked_in' && (
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                        {!inOperatingWindow && lockBadgeLabel && (
                          <StatusBadge
                            tone={operatingPhase === 'upcoming' ? 'warning' : 'neutral'}
                          >
                            {operatingPhase === 'ended'
                              ? 'Đã hết giờ · Tự động hoàn tất sau 24 giờ'
                              : lockBadgeLabel}
                          </StatusBadge>
                        )}
                        <button
                          type="button"
                          disabled={busyAction || !inOperatingWindow}
                          title={
                            operatingPhase === 'ended'
                              ? 'Đã hết giờ hoạt động · Hệ thống sẽ tự động hoàn tất sau 24 giờ'
                              : lockTitle
                          }
                          onClick={() => handleQrSubmit(bk.id, 'stamp')}
                          className="px-3.5 min-h-[40px] py-2 rounded-xl bg-moss hover:bg-moss-hover disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          {inOperatingWindow ? (
                            <Stamp className="w-3.5 h-3.5" aria-hidden="true" />
                          ) : (
                            <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                          )}
                          <span>Hoàn tất &amp; Đóng dấu</span>
                        </button>
                      </div>
                    )}
                    {(bk.status === 'checked_in' || bk.status === 'completed') && (
                      <select
                        value={bk.craftStatus || 'none'}
                        disabled={busyAction}
                        onChange={async (e) => {
                          if (busyActionRef.current) return;
                          const next = e.target.value as CraftDeliveryStatus;
                          busyActionRef.current = true;
                          setBusyAction(true);
                          setFeedback(null);
                          try {
                            await updateBookingCraftStatus(bk.id, next);
                            setFeedback({
                              tone: 'success',
                              text: `Đã cập nhật trạng thái thành phẩm cho ${bk.code}.`,
                            });
                          } catch (err) {
                            setFeedback({
                              tone: 'error',
                              text:
                                err instanceof Error
                                  ? err.message
                                  : 'Cập nhật trạng thái thành phẩm thất bại.',
                            });
                          } finally {
                            busyActionRef.current = false;
                            setBusyAction(false);
                          }
                        }}
                        aria-label={`Cập nhật trạng thái thành phẩm cho đơn ${bk.code}`}
                        className="min-h-[40px] px-2.5 rounded-xl border border-border bg-surface text-xs text-ink cursor-pointer"
                      >
                        {Object.entries(CRAFT_DELIVERY_LABELS).map(([k, v]) => (
                          <option key={k} value={k}>
                            {v.label}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Craft Return Queue */}
      <CraftReturnQueuePanel
        bookings={bookings}
        tours={tours}
        onUpdateCraftStatus={updateBookingCraftStatus}
      />
    </div>
  );
}
