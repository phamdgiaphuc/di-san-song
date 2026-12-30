import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import {
  AlertNotice,
  Button,
  DataTable,
  EmptyState,
  ErrorState,
  FilterTabs,
  FormField,
  LoadMoreFooter,
  Modal,
  PageHeader,
  Skeleton,
  StatusPill,
} from '../ui';
import { LucianCopyButton } from '../lucian/LucianCopyButton';

const QUEUE_UPDATED_EVENT = 'dss-admin-queue-updated';

function notifyQueueUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(QUEUE_UPDATED_EVENT));
  }
}

const CANCEL_REASON_LABEL: Record<string, string> = {
  customer: 'Khách hủy',
  tour_deleted: 'Xóa tour',
  tour_archived: 'Lưu trữ tour',
  tour_suspended: 'Tạm đình chỉ tour',
  provider_locked: 'Khóa tài khoản làng nghề',
  provider_cancel: 'Hủy từ làng nghề',
  user_deleted: 'Xóa tài khoản',
};

const AVATAR_TONES = [
  'bg-moss-soft text-moss border-moss-border/80',
  'bg-accent-soft text-accent border-accent-border/80',
  'bg-gold-soft text-gold border-gold-border/80',
  'bg-info-soft text-info border-info-border/80',
  'bg-neutral-soft text-neutral border-border',
];

function getInitials(name?: string): string {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'KH';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function getAvatarTone(seed?: string): string {
  let hash = 0;
  const s = seed || '';
  for (let i = 0; i < s.length; i++) {
    hash = (hash * 31 + s.charCodeAt(i)) >>> 0;
  }
  return AVATAR_TONES[hash % AVATAR_TONES.length];
}

type BookingTabId = '' | 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'other';

const BOOKINGS_PAGE_SIZE = 100;

export function BookingsManagementTab() {
  const [bookings, setBookings] = useState<any[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<BookingTabId>('');
  const [extraStatus, setExtraStatus] = useState('');
  const [search, setSearch] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Confirm Payment modal state (ONLY for active non-expired pending bookings — ZERO override!)
  const [confirmTarget, setConfirmTarget] = useState<any | null>(null);
  const [confirmNote, setConfirmNote] = useState('Super Admin đối soát chuyển khoản thành công');
  const [cleanupPolicyHours, setCleanupPolicyHours] = useState<number>(24);
  const [cleanupModalOpen, setCleanupModalOpen] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const loadPage = useCallback(async (offset: number, append: boolean) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoadError(null);
    }
    try {
      const qs = new URLSearchParams({
        limit: String(BOOKINGS_PAGE_SIZE),
        offset: String(offset),
      });
      const res = await adminFetch(`/api/v1/admin/bookings?${qs.toString()}`);
      const rows: any[] = res.data || [];
      if (append) {
        setBookings((prev) => {
          const seen = new Set(prev.map((b) => b.id));
          return [...prev, ...rows.filter((b) => !seen.has(b.id))];
        });
      } else {
        setBookings(rows);
      }
      setTotal(typeof res.total === 'number' ? res.total : rows.length);
      if (typeof res.cleanup_policy_hours === 'number') {
        setCleanupPolicyHours(res.cleanup_policy_hours);
      }
      if (!append && typeof res.auto_cleaned_count === 'number' && res.auto_cleaned_count > 0) {
        setMsg({
          ok: true,
          text: `Hệ thống đã tự động dọn ${res.auto_cleaned_count} đơn hết hạn / hủy chưa thanh toán quá hạn lưu giữ.`,
        });
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Không tải được danh sách đơn đặt.';
      if (!append) setLoadError(text);
      else setMsg({ ok: false, text });
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  const load = useCallback(() => loadPage(0, false), [loadPage]);
  const loadMore = useCallback(() => loadPage(bookings.length, true), [loadPage, bookings.length]);

  useEffect(() => {
    load();
  }, [load]);

  const nextPendingExpiryMs = useMemo(() => {
    let earliest: number | null = null;
    for (const b of bookings) {
      if (b.status !== 'pending' || !b.hold_expires_at) continue;
      const ts = new Date(b.hold_expires_at).getTime();
      if (!Number.isFinite(ts) || ts <= nowMs) continue;
      if (earliest === null || ts < earliest) earliest = ts;
    }
    return earliest;
  }, [bookings, nowMs]);

  useEffect(() => {
    if (nextPendingExpiryMs === null) return;
    const delay = Math.max(100, nextPendingExpiryMs - Date.now() + 250);
    const id = window.setTimeout(() => setNowMs(Date.now()), Math.min(delay, 2_147_483_647));
    return () => window.clearTimeout(id);
  }, [nextPendingExpiryMs]);

  const isBookingHoldExpired = useCallback(
    (b: any) =>
      b.status === 'expired' ||
      (b.status === 'pending' &&
        Boolean(b.hold_expires_at) &&
        new Date(b.hold_expires_at).getTime() <= nowMs),
    [nowMs]
  );

  const minCleanupHours = Math.max(24, cleanupPolicyHours);
  const cleanableCount = useMemo(() => {
    const cutoffMs = Date.now() - minCleanupHours * 60 * 60 * 1000;
    return bookings.filter((b) => {
      if (b.status !== 'expired' && b.status !== 'cancelled') return false;
      if (b.payment_status !== 'unpaid' || b.refund_amount > 0) return false;
      const holdMs = b.hold_expires_at ? Date.parse(b.hold_expires_at) : NaN;
      const updatedMs = b.updated_at ? Date.parse(b.updated_at) : b.created_at ? Date.parse(b.created_at) : NaN;
      return (
        Number.isFinite(holdMs) &&
        holdMs <= cutoffMs &&
        Number.isFinite(updatedMs) &&
        updatedMs <= cutoffMs
      );
    }).length;
  }, [bookings, minCleanupHours]);

  const counts = useMemo(() => {
    const c = { all: bookings.length, pending: 0, confirmed: 0, completed: 0, cancelled: 0, other: 0 };
    for (const b of bookings) {
      if (b.status === 'pending') c.pending++;
      else if (b.status === 'confirmed') c.confirmed++;
      else if (b.status === 'completed') c.completed++;
      else if (b.status === 'cancelled') c.cancelled++;
      else c.other++;
    }
    return c;
  }, [bookings]);

  const tabs = useMemo(
    () => [
      { id: '' as BookingTabId, label: 'Tất cả', count: counts.all },
      { id: 'pending' as BookingTabId, label: 'Chờ xác nhận', count: counts.pending },
      { id: 'confirmed' as BookingTabId, label: 'Đã xác nhận', count: counts.confirmed },
      { id: 'completed' as BookingTabId, label: 'Hoàn thành', count: counts.completed },
      { id: 'cancelled' as BookingTabId, label: 'Đã hủy', count: counts.cancelled },
      ...(counts.other > 0
        ? [{ id: 'other' as BookingTabId, label: 'Khác', count: counts.other }]
        : []),
    ],
    [counts]
  );

  const filteredBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (extraStatus && b.status !== extraStatus) return false;
      if (!extraStatus) {
        if (tab === 'other') {
          if (['pending', 'confirmed', 'completed', 'cancelled'].includes(b.status)) return false;
        } else if (tab && b.status !== tab) {
          return false;
        }
      }
      if (!q) return true;
      return (
        (b.code || '').toLowerCase().includes(q) ||
        (b.visitor_name || '').toLowerCase().includes(q) ||
        (b.visitor_phone || '').toLowerCase().includes(q) ||
        (b.tour_title || '').toLowerCase().includes(q) ||
        (b.provider_name || '').toLowerCase().includes(q)
      );
    });
  }, [bookings, tab, extraStatus, search]);

  const openConfirmModal = (booking: any) => {
    if (booking.status !== 'pending' || isBookingHoldExpired(booking)) {
      setMsg({
        ok: false,
        text: `Đơn ${booking.code} đã quá hạn giữ chỗ và bị khóa thanh toán. Không có ngoại lệ — khách hàng phải chọn lại trải nghiệm và đặt mới.`,
      });
      return;
    }
    setConfirmTarget(booking);
    setConfirmNote('Super Admin đối soát chuyển khoản thành công');
  };

  const handleSubmitConfirmPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmTarget || busyKey) return;
    setBusyKey(confirmTarget.id);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/bookings/${confirmTarget.id}/confirm-payment`, {
        method: 'POST',
        body: JSON.stringify({
          note: confirmNote.trim() || 'Super Admin đối soát chuyển khoản thành công',
        }),
      });
      notifyQueueUpdated();
      setMsg({
        ok: true,
        text: `Đã xác nhận thanh toán đơn ${confirmTarget.code} và phát hành vé QR check-in.`,
      });
      setConfirmTarget(null);
      await load();
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Xác nhận thanh toán thất bại.',
      });
      setConfirmTarget(null);
      await load();
    } finally {
      setBusyKey(null);
    }
  };

  const handleCleanupUnpaid = async () => {
    if (busyKey) return;
    setBusyKey('cleanup');
    setMsg(null);
    try {
      const res = await adminFetch('/api/v1/admin/bookings/cleanup-unpaid', {
        method: 'POST',
        body: JSON.stringify({ older_than_hours: Math.max(24, cleanupPolicyHours) }),
      });
      notifyQueueUpdated();
      setCleanupModalOpen(false);
      setMsg({
        ok: true,
        text: `Đã dọn dẹp ${res.cleaned_bookings ?? 0} đơn hết hạn/hủy chưa thanh toán (và thu hồi ${res.expired_holds ?? 0} đơn giữ chỗ quá hạn). Các đơn đã thanh toán hoặc có hoàn tiền được bảo toàn tuyệt đối.`,
      });
      await load();
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Dọn dẹp đơn chưa thanh toán thất bại.',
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
        setMsg({
          ok: true,
          text: 'Job định kỳ đang chạy ở phiên khác, vui lòng thử lại sau giây lát.',
        });
        return;
      }
      notifyQueueUpdated();
      setMsg({
        ok: true,
        text: `Đã chạy job định kỳ: thu hồi ${res.expired_holds ?? 0} đơn quá hạn giữ chỗ, dọn ${res.unpaid_bookings_cleaned ?? 0} đơn chưa TT cũ, xử lý ${res.refunds_processed ?? 0} hoàn tiền.`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Chạy job định kỳ thất bại.' });
    } finally {
      setBusyKey(null);
    }
  };

  const renderBookingMeta = (b: any) => {
    if (!b.cancelled_reason && !(b.refund_amount > 0) && b.payment_status !== 'non_refundable') {
      return null;
    }
    return (
      <p className="text-[11px] text-ink-muted leading-snug">
        {b.cancelled_reason ? CANCEL_REASON_LABEL[b.cancelled_reason] || b.cancelled_reason : ''}
        {b.cancelled_reason && (b.refund_amount > 0 || b.payment_status === 'non_refundable')
          ? ' · '
          : ''}
        {b.refund_amount > 0 ? (
          <>
            Hoàn:{' '}
            <span className="font-mono font-semibold text-teal">{formatVND(b.refund_amount)}</span>
            {b.retained_amount > 0 && (
              <>
                {' '}
                · Giữ lại:{' '}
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
    );
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Tài chính & Đặt chỗ"
        title="Quản lý đơn đặt"
        description={`Xác nhận thanh toán chuyển khoản thủ công khi còn hạn giữ chỗ (tuyệt đối không ghi đè đơn hết hạn). Tự động dọn đơn hết hạn/hủy chưa thanh toán sau ${cleanupPolicyHours} giờ.`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              loading={busyKey === 'sweeper'}
              disabled={busyKey !== null}
              leftIcon={
                busyKey !== 'sweeper' ? (
                  <RefreshCw className="w-3.5 h-3.5 text-moss" aria-hidden="true" />
                ) : undefined
              }
              onClick={handleRunSweeper}
            >
              Quét giữ chỗ hết hạn
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={busyKey === 'cleanup'}
              disabled={busyKey !== null || cleanableCount === 0}
              leftIcon={
                busyKey !== 'cleanup' ? (
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                ) : undefined
              }
              onClick={() => setCleanupModalOpen(true)}
            >
              {`Dọn đơn hết hạn / chưa TT (${cleanableCount})`}
            </Button>
          </div>
        }
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {/* Filter Tabs + Search Toolbar (ref-2.png) */}
      <div className="rounded-2xl border border-border bg-surface p-4 space-y-3.5 shadow-[var(--shadow-soft)]">
        <FilterTabs
          items={tabs}
          value={extraStatus ? ('' as BookingTabId) : tab}
          onChange={(next) => {
            setExtraStatus('');
            setTab(next);
          }}
          variant="moss"
          ariaLabel="Lọc đơn đặt theo trạng thái"
        />

        <div className="flex flex-col sm:flex-row sm:items-center gap-3 pt-1 border-t border-border/60">
          <div className="relative flex-1 max-w-md">
            <Search
              className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã DSS-XXXXXX, khách hàng, SĐT, tour..."
              aria-label="Tìm kiếm đơn đặt theo mã, khách hàng, SĐT hoặc tour"
              className="w-full h-10 pl-9 pr-9 rounded-xl bg-canvas/80 border border-border text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:bg-surface"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Xóa từ khóa tìm kiếm"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            )}
          </div>

          <select
            value={extraStatus}
            onChange={(e) => {
              setExtraStatus(e.target.value);
              if (e.target.value) setTab('');
            }}
            aria-label="Lọc trạng thái chi tiết"
            className="h-10 px-3 rounded-xl bg-canvas/80 border border-border text-xs font-medium text-ink cursor-pointer sm:w-52"
          >
            <option value="">Tất cả trạng thái chi tiết</option>
            <option value="pending">Chờ thanh toán (pending)</option>
            <option value="confirmed">Đã xác nhận (confirmed)</option>
            <option value="checked_in">Đã check-in (checked_in)</option>
            <option value="completed">Hoàn tất (completed)</option>
            <option value="expired">Hết hạn (expired)</option>
            <option value="cancelled">Đã hủy (cancelled)</option>
            <option value="no_show">Vắng mặt (no_show)</option>
            <option value="refunded">Đã hoàn tiền (refunded)</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="space-y-3" role="status" aria-label="Đang tải danh sách đơn đặt">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-20" />
          ))}
        </div>
      ) : loadError ? (
        <ErrorState
          title="Không thể tải danh sách đơn đặt"
          message={loadError}
          onRetry={load}
        />
      ) : filteredBookings.length === 0 ? (
        <EmptyState
          title="Không có đơn đặt nào khớp bộ lọc"
          hint="Thử chuyển sang tab trạng thái khác hoặc xóa từ khóa tìm kiếm."
        />
      ) : (
        <>
          {/* Desktop Table View (md+) with Avatar Monogram rows */}
          <div className="hidden md:block">
            <DataTable
              maxHeightClass="max-h-[560px]"
              ariaLabel="Danh sách đơn đặt trải nghiệm"
              headers={[
                { key: 'customer', label: 'Khách hàng / Mã đơn' },
                { key: 'tour', label: 'Trải nghiệm / Làng nghề' },
                { key: 'amount', label: 'Số tiền', align: 'right' },
                { key: 'status', label: 'Trạng thái' },
                { key: 'action', label: 'Thao tác', align: 'right' },
              ]}
            >
              {filteredBookings.map((b) => (
                <tr key={b.id}>
                  <td className="py-3.5 px-4">
                    <div className="flex items-center gap-3">
                      <span
                        className={`w-10 h-10 rounded-full border text-xs font-bold inline-flex items-center justify-center shrink-0 ${getAvatarTone(
                          b.visitor_name || b.code
                        )}`}
                        aria-hidden="true"
                      >
                        {getInitials(b.visitor_name)}
                      </span>
                      <div className="min-w-0">
                        <p className="font-semibold text-ink truncate">{b.visitor_name}</p>
                        <p className="text-[11px] text-ink-muted font-mono mt-0.5 whitespace-nowrap inline-flex items-center gap-1">
                          <span className="font-bold text-ink-body">{b.code}</span>
                          <LucianCopyButton
                            value={b.code}
                            label={`Sao chép mã đơn ${b.code}`}
                            copiedLabel="Đã chép"
                            compact
                          />
                          <span>· {b.visitor_phone} · {b.guests} khách</span>
                        </p>
                      </div>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 max-w-[260px]">
                    <p className="font-medium text-ink truncate" title={b.tour_title}>
                      {b.tour_title}
                    </p>
                    <p className="text-[11px] text-ink-muted mt-0.5 truncate">{b.provider_name}</p>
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
                      {renderBookingMeta(b)}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right whitespace-nowrap">
                    {b.status === 'pending' && !isBookingHoldExpired(b) ? (
                      <Button
                        variant="moss"
                        size="sm"
                        disabled={busyKey === b.id}
                        leftIcon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                        onClick={() => openConfirmModal(b)}
                      >
                        Xác nhận thanh toán
                      </Button>
                    ) : b.status === 'expired' || isBookingHoldExpired(b) ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-danger-soft border border-danger-border/80 text-[11px] font-semibold text-danger">
                        <Lock className="w-3 h-3" aria-hidden="true" />
                        Đã khóa thanh toán
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-ink-muted px-2">
                        <Clock className="w-3.5 h-3.5" aria-hidden="true" />
                        Đã xử lý
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </DataTable>
          </div>

          {/* Mobile Card List (< md) — Zero horizontal overflow at 375px */}
          <div className="md:hidden space-y-3">
            {filteredBookings.map((b) => (
              <div
                key={b.id}
                className="rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-soft)] space-y-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-10 h-10 rounded-full border text-xs font-bold inline-flex items-center justify-center shrink-0 ${getAvatarTone(
                        b.visitor_name || b.code
                      )}`}
                      aria-hidden="true"
                    >
                      {getInitials(b.visitor_name)}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-ink truncate">{b.visitor_name}</p>
                      <p className="font-mono text-[11px] font-bold text-ink-muted">{b.code}</p>
                    </div>
                  </div>
                  <p className="font-mono font-bold text-sm text-accent tabular-nums shrink-0">
                    {formatVND(b.total_price ?? b.total_amount)}
                  </p>
                </div>

                <div className="text-xs space-y-0.5 border-t border-border/60 pt-2.5">
                  <p className="font-medium text-ink">{b.tour_title}</p>
                  <p className="text-ink-muted">
                    {b.provider_name} · {b.visitor_phone} · {b.guests} khách
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <StatusPill status={b.status} />
                  {!(b.status === 'refunded' && b.payment_status === 'refunded') && (
                    <StatusPill status={b.payment_status} />
                  )}
                </div>
                {renderBookingMeta(b)}

                {b.status === 'pending' && !isBookingHoldExpired(b) && (
                  <Button
                    variant="moss"
                    size="sm"
                    disabled={busyKey === b.id}
                    leftIcon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                    onClick={() => openConfirmModal(b)}
                    className="w-full"
                  >
                    Xác nhận thanh toán
                  </Button>
                )}
                {(b.status === 'expired' || isBookingHoldExpired(b)) && (
                  <div className="w-full py-2 px-3 rounded-xl bg-danger-soft border border-danger-border/80 text-xs font-semibold text-danger inline-flex items-center justify-center gap-1.5">
                    <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Đã khóa thanh toán (hết hạn giữ chỗ)</span>
                  </div>
                )}
              </div>
            ))}
          </div>
          <LoadMoreFooter
            loaded={bookings.length}
            total={total}
            loadingMore={loadingMore}
            onLoadMore={() => void loadMore()}
            itemLabel="đơn đặt"
          />
        </>
      )}

      {/* Confirm Payment Modal */}
      <Modal
        open={Boolean(confirmTarget)}
        onClose={() => {
          if (!busyKey) setConfirmTarget(null);
        }}
        title="Xác nhận thanh toán thủ công"
        description={
          confirmTarget
            ? `Đơn ${confirmTarget.code} — ${confirmTarget.visitor_name}`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={Boolean(busyKey)}
              onClick={() => setConfirmTarget(null)}
            >
              Hủy bỏ
            </Button>
            <Button
              type="submit"
              form="confirm-payment-form"
              variant="moss"
              size="sm"
              loading={Boolean(confirmTarget && busyKey === confirmTarget.id)}
              leftIcon={<CheckCircle2 className="w-4 h-4" aria-hidden="true" />}
            >
              Xác nhận thanh toán
            </Button>
          </>
        }
      >
        {confirmTarget && (
          <form
            id="confirm-payment-form"
            onSubmit={handleSubmitConfirmPayment}
            className="space-y-4"
          >
            <div className="rounded-xl border border-border bg-canvas p-4 space-y-2 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-muted">Trải nghiệm</span>
                <span className="font-semibold text-ink text-right">{confirmTarget.tour_title}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-muted">Làng nghề</span>
                <span className="text-ink-body text-right">{confirmTarget.provider_name}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-muted">Số tiền cần đối soát</span>
                <span className="font-mono font-bold text-base text-accent tabular-nums">
                  {formatVND(confirmTarget.total_price ?? confirmTarget.total_amount)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-muted">Trạng thái hiện tại</span>
                <StatusPill status={confirmTarget.status} />
              </div>
            </div>

            <FormField
              label="Ghi chú đối soát"
              htmlFor="confirm-payment-note"
              hint="Nội dung này sẽ được lưu kèm trong nhật ký kiểm toán Audit Log."
            >
              <textarea
                id="confirm-payment-note"
                rows={3}
                value={confirmNote}
                onChange={(e) => setConfirmNote(e.target.value)}
                className="w-full p-3 rounded-xl bg-canvas border border-border text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:bg-surface"
                placeholder="VD: Đã nhận chuyển khoản qua VCB mã GD..."
              />
            </FormField>

            <p className="flex items-start gap-2 text-[11px] text-ink-muted leading-relaxed">
              <ShieldCheck className="w-4 h-4 text-moss shrink-0 mt-0.5" aria-hidden="true" />
              <span>
                Chỉ xác nhận được khi đơn còn trong thời hạn giữ chỗ (tuyệt đối không có ngoại lệ
                cho đơn đã hết hạn). Thao tác sẽ phát hành vé QR check-in và lưu vĩnh viễn vào
                nhật ký kiểm toán hệ thống.
              </span>
            </p>
          </form>
        )}
      </Modal>

      {/* Auto-Cleanup Confirmation Modal */}
      <Modal
        open={cleanupModalOpen}
        onClose={() => {
          if (!busyKey) setCleanupModalOpen(false);
        }}
        title="Dọn dẹp đơn hết hạn & hủy chưa thanh toán"
        description={`Hiện có ${cleanableCount} đơn hết hạn / đã hủy chưa phát sinh thanh toán quá hạn lưu giữ tối thiểu (${Math.max(24, cleanupPolicyHours)} giờ).`}
        size="sm"
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={Boolean(busyKey)}
              onClick={() => setCleanupModalOpen(false)}
            >
              Hủy bỏ
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={busyKey === 'cleanup'}
              leftIcon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
              onClick={handleCleanupUnpaid}
            >
              Xác nhận dọn dẹp
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-xs text-ink-body leading-relaxed">
          <p>
            Hệ thống sẽ quét giữ chỗ quá hạn và xóa vĩnh viễn các đơn ở trạng thái{' '}
            <strong>Hết hạn (expired)</strong> hoặc <strong>Đã hủy (cancelled)</strong> mà{' '}
            <strong>chưa từng thanh toán</strong> (không có giao dịch đã thu tiền, không có lệnh
            hoàn tiền, đánh giá hay ấn triện).
          </p>
          <div className="rounded-xl border border-moss-border/80 bg-moss-soft/50 p-3 text-moss font-medium">
            Mọi đơn đã thanh toán, hoàn tiền hoặc giữ lại doanh thu đều được bảo toàn tuyệt đối và
            danh sách mã đơn đã dọn sẽ được ghi vào Nhật ký kiểm toán hệ thống.
          </div>
          <p className="text-[11px] text-ink-muted">
            Chính sách tự động hiện tại: chỉ dọn các đơn hết hạn/hủy chưa thanh toán sau ít nhất{' '}
            <strong className="font-mono text-ink">{Math.max(24, cleanupPolicyHours)} giờ</strong> kể từ
            khi hết hạn giữ chỗ (sàn an toàn tối thiểu 24 giờ, có thể nâng tại tab{' '}
            <strong>Cấu hình hệ thống</strong>).
          </p>
        </div>
      </Modal>
    </div>
  );
}
