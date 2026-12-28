import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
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
}: {
  bookings: Booking[];
  tours: Tour[];
  slots: TourSlot[];
}) {
  const { checkInBooking, stampBookingComplete, updateBookingCraftStatus } = useApp();
  const [qrInput, setQrInput] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [busyAction, setBusyAction] = useState(false);
  const busyActionRef = useRef(false);
  const qrInputRef = useRef<HTMLInputElement | null>(null);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const copyTimerRef = useRef<number | null>(null);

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

  const handleQrSubmit = async (rawValue: string, mode: 'checkin' | 'stamp') => {
    if (busyActionRef.current) return;
    const val = rawValue.trim();
    if (!val) {
      setFeedback({
        ok: false,
        text:
          mode === 'checkin'
            ? 'Vui lòng quét mã QR trên vé của khách hoặc dán token vé ES256 từ khách hàng.'
            : 'Vui lòng nhập mã đơn DSS-XXXXXX hoặc quét vé QR để đóng dấu hoàn tất.',
      });
      return;
    }
    if (mode === 'checkin' && val.split('.').length !== 3) {
      setFeedback({
        ok: false,
        text: 'Check-in bắt buộc dùng mã QR ký số ES256 do khách xuất trình tại xưởng (không nhận tự nhập mã đơn DSS-XXXXXX).',
      });
      return;
    }
    busyActionRef.current = true;
    setBusyAction(true);
    setFeedback(null);
    try {
      if (mode === 'checkin') {
        const res = await checkInBooking({ token: val });
        setFeedback({ ok: res.ok, text: res.message });
      } else {
        const targetIdOrCode = extractBookingIdOrCodeFromQrOrRaw(val);
        const res = await stampBookingComplete(targetIdOrCode);
        setFeedback({ ok: res.ok, text: res.message });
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

  const tourMap = new Map(tours.map((t) => [t.id, t]));
  const slotMap = new Map(slots.map((s) => [s.id, s]));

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
                Bàn đón khách &amp; Quét vé QR ES256
              </h2>
              <p className="text-xs text-ink-muted">
                Quét camera trực tiếp hoặc dán token vé QR ES256 từ khách hàng để xác thực có mặt 1 lần.
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-surface border border-border font-mono text-[11px] font-semibold text-moss">
            <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
            ECDSA P-256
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
                  Bước 1: Quét hoặc dán mã vé QR ES256
                </p>
                <p className="text-[11px] text-ink-muted mt-0.5">
                  Mở camera hoặc dán token vé do khách xuất trình tại xưởng.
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
                  Xác nhận check-in một lần, sau đó đóng dấu hoàn tất khi buổi học kết thúc.
                </p>
              </div>
            </li>
          </ol>

          <QrCameraScannerButton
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
              placeholder="Dán token vé QR ES256 của khách (hoặc mã DSS-XXXXXX khi đóng dấu hoàn tất)..."
              aria-label="Token vé QR ES256 hoặc mã đơn để check-in"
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
                feedback.ok
                  ? 'bg-success-soft border-success-border text-success-strong'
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
        busy={busyAction}
        onCheckIn={(id) => {
          const b = bookings.find((x) => x.id === id);
          setFeedback({
            ok: false,
            text: `Vui lòng quét mã QR hoặc dán mã vé ES256 trên điện thoại của khách ${b ? `${b.visitorName} (${b.code})` : ''} tại bàn đón khách phía trên.`,
          });
          qrInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          qrInputRef.current?.focus();
        }}
        onStamp={async (id) => {
          if (busyActionRef.current) return;
          busyActionRef.current = true;
          setBusyAction(true);
          setFeedback(null);
          try {
            const res = await stampBookingComplete(id);
            setFeedback({ ok: res.ok, text: res.message });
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
              const displaySlotText = resolvedSlot
                ? `${formatSlotDate(resolvedSlot.date)} ${resolvedSlot.startTime}`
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
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleQrSubmit(bk.code, 'checkin')}
                        className="px-3.5 min-h-[40px] py-2 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                      >
                        Check-in ngay
                      </button>
                    )}
                    {bk.status === 'checked_in' && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={() => handleQrSubmit(bk.id, 'stamp')}
                        className="px-3.5 min-h-[40px] py-2 rounded-xl bg-moss hover:bg-moss-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Stamp className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Hoàn tất &amp; Đóng dấu</span>
                      </button>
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
                              ok: true,
                              text: `Đã cập nhật trạng thái thành phẩm cho ${bk.code}.`,
                            });
                          } catch (err) {
                            setFeedback({
                              ok: false,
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
