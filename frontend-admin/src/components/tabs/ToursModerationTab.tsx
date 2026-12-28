import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  Eye,
  PauseCircle,
  RefreshCw,
  RotateCcw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import {
  AlertNotice,
  Button,
  Card,
  EmptyState,
  ErrorState,
  FilterTabs,
  LoadMoreFooter,
  Modal,
  PageHeader,
  Skeleton,
  StatusPill,
} from '../ui';

const QUEUE_UPDATED_EVENT = 'dss-admin-queue-updated';

function notifyQueueUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(QUEUE_UPDATED_EVENT));
  }
}

type TourFilter = 'all' | 'pending' | 'revision' | 'published' | 'suspended' | 'rejected';

const FIELD_LABELS: Record<string, string> = {
  title: 'Tên tour',
  craft: 'Nhóm nghề',
  duration_minutes: 'Thời lượng (phút)',
  price_per_person: 'Học phí / khách (VND)',
  max_capacity: 'Sức chứa tối đa',
  description: 'Mô tả chi tiết',
  highlights: 'Điểm nổi bật',
  image_url: 'Ảnh đại diện',
  group_discount_min_guests: 'SL khách ưu đãi nhóm',
  group_discount_percent: '% ưu đãi nhóm',
  addons: 'Dịch vụ bổ sung',
};

function formatFieldValue(key: string, val: any): string {
  if (val === null || val === undefined || val === '') return '—';
  if (key === 'price_per_person' && Number.isFinite(Number(val))) {
    return formatVND(Number(val));
  }
  if (Array.isArray(val)) {
    if (val.length === 0) return '—';
    return val
      .map((item) =>
        typeof item === 'object' && item !== null
          ? item.name || item.title || JSON.stringify(item)
          : String(item)
      )
      .join(' · ');
  }
  if (typeof val === 'object') {
    return JSON.stringify(val);
  }
  return String(val);
}

const CRAFT_FALLBACK_STYLE: Record<string, string> = {
  Gốm: 'bg-accent-soft text-accent border-accent-border/80',
  Dệt: 'bg-gold-soft text-gold border-gold-border/80',
  'Nón lá': 'bg-moss-soft text-moss border-moss-border/80',
  'Tò he': 'bg-info-soft text-info border-info-border/80',
  'Tranh dân gian': 'bg-warning-soft text-warning-strong border-warning-border/80',
};

function TourThumbnail({
  src,
  title,
  craft,
  size = 'md',
}: {
  src?: string | null;
  title?: string;
  craft?: string;
  size?: 'md' | 'lg';
}) {
  const [broken, setBroken] = useState(false);
  const cls =
    size === 'lg'
      ? 'w-full h-44 sm:h-52 rounded-2xl'
      : 'w-20 h-20 sm:w-24 sm:h-20 rounded-2xl shrink-0';
  const fallbackCls = CRAFT_FALLBACK_STYLE[craft || ''] || 'bg-cream text-ink-body border-border-warm';
  const initials = (title || craft || 'DS')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join('')
    .toUpperCase();

  useEffect(() => {
    setBroken(false);
  }, [src]);

  if (!src || broken) {
    return (
      <div
        className={`${cls} border flex flex-col items-center justify-center select-none ${fallbackCls}`}
        aria-hidden="true"
      >
        <span className={`font-display font-bold leading-none ${size === 'lg' ? 'text-3xl' : 'text-lg'}`}>
          {initials}
        </span>
        <span className="mt-1 text-[10px] font-bold uppercase tracking-wider opacity-85 px-2 truncate max-w-full">
          {craft || 'Di sản'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={title || 'Ảnh trải nghiệm'}
      loading="lazy"
      onError={() => setBroken(true)}
      className={`${cls} object-cover border border-border-warm bg-parchment`}
    />
  );
}

const TOURS_PAGE_SIZE = 100;

export function ToursModerationTab() {
  const { confirmAction } = useAdminAuth();
  const [tours, setTours] = useState<any[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<TourFilter>('all');
  const [search, setSearch] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [aiReviews, setAiReviews] = useState<Record<string, any>>({});
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
  const [busyTourId, setBusyTourId] = useState<string | null>(null);
  const [detailTourId, setDetailTourId] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [confirmTitle, setConfirmTitle] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleting, setDeleting] = useState(false);

  const [nowMs, setNowMs] = useState(() => Date.now());
  const autoDeletingIdsRef = useRef<Set<string>>(new Set());
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const detailTour = useMemo(
    () => tours.find((t) => t.id === detailTourId) ?? null,
    [tours, detailTourId]
  );

  const loadPage = useCallback(async (offset: number, append: boolean) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setError(null);
    }
    try {
      const qs = new URLSearchParams({
        limit: String(TOURS_PAGE_SIZE),
        offset: String(offset),
      });
      const res = await adminFetch(`/api/v1/admin/tours?${qs.toString()}`);
      const rows: any[] = res.data || [];
      if (append) {
        setTours((prev) => {
          const seen = new Set(prev.map((t) => t.id));
          return [...prev, ...rows.filter((t) => !seen.has(t.id))];
        });
      } else {
        setTours(rows);
      }
      setTotal(typeof res.total === 'number' ? res.total : rows.length);
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Không tải được danh sách tour.';
      if (!append) setError(text);
      else setMsg({ ok: false, text });
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  const load = useCallback(() => loadPage(0, false), [loadPage]);
  const loadMore = useCallback(() => loadPage(tours.length, true), [loadPage, tours.length]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAiReview = async (tour: any) => {
    setAiLoadingId(tour.id);
    setMsg(null);
    try {
      const res = await adminFetch(`/api/v1/admin/tours/${tour.id}/ai-review`, {
        method: 'POST',
      });
      setAiReviews((prev) => ({ ...prev, [tour.id]: res }));
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'AI rà soát tạm không khả dụng.',
      });
    } finally {
      setAiLoadingId(null);
    }
  };

  const hasPendingAutoDelete = useMemo(
    () => tours.some((t) => t.status === 'rejected' && t.auto_delete_at),
    [tours]
  );

  useEffect(() => {
    if (!hasPendingAutoDelete) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 500);
    return () => window.clearInterval(timer);
  }, [hasPendingAutoDelete]);

  const performRejectedDelete = useCallback(
    async (tour: any, auto = false) => {
      try {
        await adminFetch(`/api/v1/admin/tours/${tour.id}/delete`, {
          method: 'POST',
          body: JSON.stringify({
            reason: auto
              ? 'Tự động xóa sau 10 giây do bị từ chối kiểm duyệt.'
              : 'Xóa ngay tour bị từ chối kiểm duyệt.',
          }),
        });
        notifyQueueUpdated();
        setMsg({
          ok: true,
          text: auto
            ? `Đã tự động xóa tour bị từ chối "${tour.title}".`
            : `Đã xóa tour bị từ chối "${tour.title}".`,
        });
        if (detailTourId === tour.id) setDetailTourId(null);
      } catch (err) {
        const isNotFound =
          err &&
          typeof err === 'object' &&
          'status' in err &&
          (err as { status: number }).status === 404;
        if (!isNotFound) {
          setMsg({
            ok: false,
            text: err instanceof Error ? err.message : 'Xóa tour thất bại.',
          });
        }
      } finally {
        await load();
      }
    },
    [load, detailTourId]
  );

  useEffect(() => {
    for (const t of tours) {
      if (t.status !== 'rejected' || !t.auto_delete_at) continue;
      if (autoDeletingIdsRef.current.has(t.id)) continue;
      const deadline = Date.parse(t.auto_delete_at);
      if (!Number.isFinite(deadline)) continue;
      if (deadline <= nowMs) {
        autoDeletingIdsRef.current.add(t.id);
        void performRejectedDelete(t, true);
      }
    }
  }, [tours, nowMs, performRejectedDelete]);

  useEffect(() => {
    if (!deleteTarget) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) {
        setDeleteTarget(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [deleteTarget, deleting]);

  const counts = useMemo(
    () => ({
      all: tours.length,
      pending: tours.filter((x) => x.status === 'pending_review' || x.status === 'draft').length,
      revision: tours.filter((x) => Boolean(x.has_pending_revision)).length,
      published: tours.filter((x) => x.status === 'published').length,
      suspended: tours.filter((x) => x.status === 'suspended' || x.status === 'archived').length,
      rejected: tours.filter((x) => x.status === 'rejected').length,
    }),
    [tours]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tours.filter((t) => {
      if (filter === 'pending' && t.status !== 'pending_review' && t.status !== 'draft') {
        return false;
      }
      if (filter === 'revision' && !t.has_pending_revision) return false;
      if (filter === 'published' && t.status !== 'published') return false;
      if (filter === 'suspended' && t.status !== 'suspended' && t.status !== 'archived') {
        return false;
      }
      if (filter === 'rejected' && t.status !== 'rejected') return false;
      if (!q) return true;
      return (
        (t.title || '').toLowerCase().includes(q) ||
        (t.provider_name || '').toLowerCase().includes(q) ||
        (t.craft || '').toLowerCase().includes(q)
      );
    });
  }, [tours, filter, search]);

  const handleRevision = async (tour: any, action: 'approve' | 'reject') => {
    if (busyRef.current) return;
    const note = (notes[tour.id] || '').trim();
    if (action === 'reject' && !note) {
      setMsg({ ok: false, text: 'Bắt buộc nhập lý do khi từ chối bản cập nhật nội dung.' });
      return;
    }
    const label =
      action === 'approve'
        ? `Chấp thuận cập nhật & phát hành lại tour "${tour.title}"`
        : `Từ chối cập nhật & giữ nguyên thông tin ban đầu cho tour "${tour.title}"`;
    if (!(await confirmAction(label))) return;
    busyRef.current = true;
    setBusyTourId(tour.id);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/tours/${tour.id}/revision`, {
        method: 'POST',
        body: JSON.stringify({ action, notes: note || undefined }),
      });
      notifyQueueUpdated();
      setMsg({
        ok: true,
        text:
          action === 'approve'
            ? `Đã phê duyệt cập nhật và phát hành lại tour "${tour.title}".`
            : `Đã từ chối bản cập nhật và giữ nguyên thông tin ban đầu của tour "${tour.title}".`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    } finally {
      busyRef.current = false;
      setBusyTourId(null);
    }
  };

  const handleModerate = async (
    tour: any,
    action: 'publish' | 'reject' | 'suspend' | 'reinstate' | 'archive'
  ) => {
    if (busyRef.current) return;
    const note = (notes[tour.id] || '').trim();
    if (action === 'reject' && !note) {
      setMsg({ ok: false, text: 'Bắt buộc nhập lý do khi từ chối xuất bản tour.' });
      return;
    }
    const actionLabel =
      action === 'reject'
        ? `Từ chối tour "${tour.title}" (sẽ tự động xóa sau 10 giây)`
        : action === 'suspend'
          ? `Tạm đình chỉ tour "${tour.title}" (tự hủy & tạo lệnh hoàn tiền 100% cho toàn bộ đơn đã xác nhận chưa diễn ra)`
          : `Kiểm duyệt tour "${tour.title}" (${action})`;
    if (!(await confirmAction(actionLabel))) return;
    busyRef.current = true;
    setBusyTourId(tour.id);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/tours/${tour.id}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({ action, notes: note || undefined }),
      });
      notifyQueueUpdated();
      setMsg({
        ok: true,
        text:
          action === 'reject'
            ? `Đã từ chối tour "${tour.title}". Tour sẽ tự động bị xóa sau 10 giây.`
            : action === 'suspend'
              ? `Đã tạm đình chỉ tour "${tour.title}" và tự động hủy/tạo lệnh hoàn tiền 100% cho các đơn tương lai.`
              : `Đã cập nhật trạng thái tour "${tour.title}" (${action}).`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    } finally {
      busyRef.current = false;
      setBusyTourId(null);
    }
  };

  const handleManualDeleteRejected = async (tour: any) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusyTourId(tour.id);
    autoDeletingIdsRef.current.add(tour.id);
    try {
      await performRejectedDelete(tour, false);
    } finally {
      busyRef.current = false;
      setBusyTourId(null);
    }
  };

  const openSubjectiveDelete = (tour: any) => {
    setDeleteTarget(tour);
    setConfirmTitle('');
    setDeleteReason('');
  };

  const handleConfirmSubjectiveDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deleteTarget || deleting) return;
    if (confirmTitle.trim() !== deleteTarget.title.trim()) {
      setMsg({ ok: false, text: 'Tên tour xác nhận không khớp chính xác.' });
      return;
    }
    setDeleting(true);
    setMsg(null);
    try {
      const res = await adminFetch(`/api/v1/admin/tours/${deleteTarget.id}/delete`, {
        method: 'POST',
        body: JSON.stringify({
          confirm_title: confirmTitle.trim(),
          reason: deleteReason.trim() || undefined,
        }),
      });
      notifyQueueUpdated();
      const cancelled = Number(res.cancelled_bookings || 0);
      setMsg({
        ok: true,
        text:
          cancelled > 0
            ? `Đã xóa tour "${deleteTarget.title}" và hủy/tạo hoàn tiền cho ${cancelled} đơn đặt liên quan.`
            : `Đã xóa tour "${deleteTarget.title}".`,
      });
      if (detailTourId === deleteTarget.id) setDetailTourId(null);
      setDeleteTarget(null);
      setConfirmTitle('');
      setDeleteReason('');
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Không thể xóa tour.' });
    } finally {
      setDeleting(false);
    }
  };

  const tabItems: Array<{ id: TourFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: counts.all },
    { id: 'pending', label: 'Chờ duyệt', count: counts.pending },
    { id: 'revision', label: 'Bản sửa đổi', count: counts.revision },
    { id: 'published', label: 'Đang phát hành', count: counts.published },
    { id: 'suspended', label: 'Tạm đình chỉ', count: counts.suspended },
    { id: 'rejected', label: 'Từ chối', count: counts.rejected },
  ];

  const renderAiBox = (tourId: string) => {
    const ai = aiReviews[tourId];
    if (!ai) return null;
    const riskCls =
      ai.risk_level === 'high'
        ? 'bg-danger-soft text-danger border-danger-border'
        : ai.risk_level === 'medium'
          ? 'bg-warning-soft text-warning-strong border-warning-border'
          : 'bg-success-soft text-success-strong border-success-border';
    return (
      <div className="rounded-xl border border-accent-border bg-accent-soft/45 p-4 text-xs space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 font-bold text-accent">
            <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Gợi ý rà soát AI (Admin tự quyết định)</span>
          </span>
          <span className={`px-2 py-0.5 rounded-full border font-semibold uppercase text-[10px] ${riskCls}`}>
            Rủi ro: {ai.risk_level}
          </span>
        </div>
        <p className="text-ink-body leading-relaxed">{ai.summary}</p>
        {(ai.warnings || []).length > 0 && (
          <ul className="list-disc pl-4 text-warning-strong space-y-0.5">
            {ai.warnings.map((w: string, i: number) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        )}
        {(ai.suggestions || []).length > 0 && (
          <ul className="list-disc pl-4 text-ink-muted space-y-0.5">
            {ai.suggestions.map((s: string, i: number) => (
              <li key={i}>{s}</li>
            ))}
          </ul>
        )}
      </div>
    );
  };

  const renderRevisionDiff = (tour: any, isBusy: boolean) => {
    if (!tour.has_pending_revision) return null;
    const entries = Object.entries(tour.pending_changes || {});
    return (
      <div className="rounded-xl border border-warning-border bg-warning-soft/75 p-4 text-xs space-y-3">
        <p className="font-bold text-warning-strong">
          Đề xuất sửa đổi đang chờ duyệt (tour tạm ẩn khỏi khách hàng):
        </p>
        {entries.length === 0 ? (
          <p className="text-ink-muted italic">Không có khác biệt trường dữ liệu nào được ghi nhận.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {entries.map(([k, v]) => (
              <div
                key={k}
                className="p-3 rounded-xl bg-surface border border-warning-border/80 space-y-2 break-words shadow-[var(--shadow-soft)]"
              >
                <p className="font-bold text-accent text-[11px] uppercase tracking-wide">
                  {FIELD_LABELS[k] || k}
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="rounded-lg bg-canvas border border-border-strong/60 p-2.5 space-y-1.5">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-neutral-soft text-neutral border border-border-strong/60 text-[10px] font-bold uppercase tracking-wider">
                      Hiện tại
                    </span>
                    <p className="text-[11px] text-ink-body leading-relaxed break-words">
                      {formatFieldValue(k, tour.original_values?.[k])}
                    </p>
                  </div>
                  <div className="rounded-lg bg-success-soft/70 border border-success-border p-2.5 space-y-1.5">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-success-soft text-success-strong border border-success-border text-[10px] font-bold uppercase tracking-wider">
                      Đề xuất mới
                    </span>
                    <p className="text-[11px] text-ink font-semibold leading-relaxed break-words">
                      {formatFieldValue(k, v)}
                    </p>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        <div className="flex flex-wrap gap-2 pt-1">
          <Button
            variant="moss"
            size="sm"
            disabled={isBusy}
            onClick={() => void handleRevision(tour, 'approve')}
            leftIcon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            Chấp thuận cập nhật
          </Button>
          <Button
            variant="danger"
            size="sm"
            disabled={isBusy}
            onClick={() => void handleRevision(tour, 'reject')}
            leftIcon={<XCircle className="w-3.5 h-3.5" aria-hidden="true" />}
          >
            Từ chối cập nhật (giữ bản cũ)
          </Button>
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-5 tab-enter">
      <PageHeader
        eyebrow="Chất lượng nội dung"
        title="Duyệt tour trải nghiệm"
        description="Phê duyệt tour mới, so sánh bản sửa đổi nội dung, kích hoạt AI rà soát, tạm đình chỉ/khôi phục hoặc xóa tour (yêu cầu nhập đúng tên tour khi xóa chủ quan)."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />}
          >
            Làm mới
          </Button>
        }
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {/* Filter & Search Bar */}
      <Card padding="sm" className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
        <FilterTabs
          items={tabItems}
          value={filter}
          onChange={setFilter}
          variant="moss"
          ariaLabel="Lọc trạng thái tour trải nghiệm"
        />

        <div className="relative w-full xl:w-72 shrink-0">
          <Search
            className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên tour, làng nghề, nhóm nghề..."
            aria-label="Tìm kiếm tour trải nghiệm"
            className="w-full h-10 pl-9 pr-9 rounded-xl bg-canvas border border-border text-xs text-ink placeholder:text-ink-muted focus:bg-surface"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </Card>

      {loading && tours.length === 0 ? (
        <div className="space-y-3.5">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-36 w-full rounded-2xl" />
          ))}
        </div>
      ) : error ? (
        <ErrorState
          title="Không tải được danh sách tour"
          message={error}
          onRetry={() => void load()}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Không có tour trải nghiệm nào khớp bộ lọc"
          hint="Chọn nhóm trạng thái khác hoặc xóa từ khóa tìm kiếm."
        />
      ) : (
        <div className="space-y-3.5">
          {filtered.map((t) => {
            const isBusy = busyTourId === t.id;
            const remainingSecs =
              t.status === 'rejected' && t.auto_delete_at
                ? Math.max(0, Math.ceil((Date.parse(t.auto_delete_at) - nowMs) / 1000))
                : null;

            return (
              <Card
                key={t.id}
                padding="md"
                className="space-y-4 hover:border-border-strong transition-colors"
              >
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                  {/* Left: Thumbnail + Summary */}
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <TourThumbnail src={t.image_url} title={t.title} craft={t.craft} />

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display font-bold text-lg text-ink leading-snug">
                          {t.title}
                        </h3>
                        <StatusPill status={t.status} />
                        {t.has_pending_revision && (
                          <span className="px-2.5 py-0.5 rounded-full bg-warning-soft border border-warning-border text-warning-strong text-[11px] font-semibold">
                            Bản sửa đổi chờ duyệt
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                        <strong className="text-ink-body">{t.provider_name || '—'}</strong>
                        <span className="px-2 py-0.5 rounded-full bg-surface-muted text-ink-body font-medium text-[11px]">
                          {t.craft}
                        </span>
                        <span className="font-mono font-bold text-accent tabular-nums">
                          {formatVND(t.price_per_person)}
                        </span>
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <Clock className="w-3.5 h-3.5 text-moss" aria-hidden="true" />
                          {t.duration_minutes} phút
                        </span>
                        {t.max_capacity && (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Users className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                            Tối đa {t.max_capacity} khách
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Right: Notes + Controls */}
                  <div className="flex flex-col gap-2 shrink-0 xl:items-end">
                    <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                      {t.status !== 'rejected' && (
                        <input
                          type="text"
                          value={notes[t.id] || ''}
                          onChange={(e) => setNotes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                          placeholder="Ghi chú / lý do từ chối..."
                          aria-label={`Ghi chú kiểm duyệt cho tour ${t.title}`}
                          className="h-9 px-3 rounded-xl border border-border text-xs bg-canvas text-ink min-w-[190px] flex-1 sm:flex-none placeholder:text-ink-muted"
                        />
                      )}

                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setDetailTourId(t.id)}
                        leftIcon={<Eye className="w-3.5 h-3.5" aria-hidden="true" />}
                      >
                        Xem
                      </Button>

                      {t.status !== 'rejected' && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={aiLoadingId === t.id}
                          loading={aiLoadingId === t.id}
                          onClick={() => void handleAiReview(t)}
                          className="border-accent-border bg-accent-soft/60 text-accent hover:bg-accent-soft"
                          leftIcon={<Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}
                        >
                          {aiLoadingId === t.id ? 'Đang rà soát...' : 'AI rà soát'}
                        </Button>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 xl:justify-end">
                      {!t.has_pending_revision &&
                        (t.status === 'pending_review' || t.status === 'draft') && (
                          <>
                            <Button
                              variant="danger"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => void handleModerate(t, 'reject')}
                              leftIcon={<XCircle className="w-3.5 h-3.5" aria-hidden="true" />}
                            >
                              Từ chối
                            </Button>
                            <Button
                              variant="moss"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => void handleModerate(t, 'publish')}
                              leftIcon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                            >
                              Duyệt
                            </Button>
                          </>
                        )}

                      {t.status === 'published' && (
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleModerate(t, 'suspend')}
                          className="border-warning-border bg-warning-soft text-warning-strong hover:bg-warning-soft"
                          leftIcon={<PauseCircle className="w-3.5 h-3.5" aria-hidden="true" />}
                        >
                          Tạm đình chỉ
                        </Button>
                      )}

                      {t.status === 'suspended' && (
                        <Button
                          variant="moss"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleModerate(t, 'reinstate')}
                          leftIcon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                        >
                          Khôi phục
                        </Button>
                      )}

                      {t.status !== 'archived' && t.status !== 'rejected' && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleModerate(t, 'archive')}
                          leftIcon={<Archive className="w-3.5 h-3.5" aria-hidden="true" />}
                        >
                          Lưu trữ
                        </Button>
                      )}

                      {t.status === 'rejected' ? (
                        <Button
                          variant="crimson"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => void handleManualDeleteRejected(t)}
                          leftIcon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                        >
                          Xóa ngay
                        </Button>
                      ) : (
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={isBusy}
                          onClick={() => openSubjectiveDelete(t)}
                          leftIcon={<Trash2 className="w-3.5 h-3.5" aria-hidden="true" />}
                        >
                          Xóa
                        </Button>
                      )}
                    </div>
                  </div>
                </div>

                {t.status === 'rejected' && (
                  <div className="rounded-xl border border-danger-border bg-danger-soft p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-danger">
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <Clock className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>
                        Tour bị từ chối · Tự động xóa sau{' '}
                        <strong className="font-mono text-sm tabular-nums">
                          {remainingSecs !== null ? `${remainingSecs}s` : '10s'}
                        </strong>
                        {t.review_notes ? ` — Lý do: ${t.review_notes}` : ''}
                      </span>
                    </span>
                  </div>
                )}

                {renderAiBox(t.id)}
                {renderRevisionDiff(t, isBusy)}
              </Card>
            );
          })}
        </div>
      )}
      {!loading && !error && (
        <LoadMoreFooter
          loaded={tours.length}
          total={total}
          loadingMore={loadingMore}
          onLoadMore={() => void loadMore()}
          itemLabel="tour"
        />
      )}

      {/* Detail Modal */}
      <Modal
        open={Boolean(detailTour)}
        onClose={() => setDetailTourId(null)}
        title={detailTour?.title || 'Chi tiết tour'}
        description={
          detailTour ? `${detailTour.provider_name || '—'} · Nghề ${detailTour.craft}` : undefined
        }
        size="lg"
        footer={
          detailTour && (
            <>
              <Button variant="outline" size="sm" onClick={() => setDetailTourId(null)}>
                Đóng
              </Button>
              {detailTour.status !== 'rejected' && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={aiLoadingId === detailTour.id}
                  loading={aiLoadingId === detailTour.id}
                  onClick={() => void handleAiReview(detailTour)}
                  className="border-accent-border bg-accent-soft/60 text-accent"
                  leftIcon={<Sparkles className="w-3.5 h-3.5" aria-hidden="true" />}
                >
                  AI rà soát
                </Button>
              )}
              {!detailTour.has_pending_revision &&
                (detailTour.status === 'pending_review' || detailTour.status === 'draft') && (
                  <>
                    <Button
                      variant="danger"
                      size="sm"
                      disabled={busyTourId === detailTour.id}
                      onClick={() => void handleModerate(detailTour, 'reject')}
                      leftIcon={<XCircle className="w-3.5 h-3.5" aria-hidden="true" />}
                    >
                      Từ chối
                    </Button>
                    <Button
                      variant="moss"
                      size="sm"
                      disabled={busyTourId === detailTour.id}
                      onClick={() => void handleModerate(detailTour, 'publish')}
                      leftIcon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                    >
                      Duyệt xuất bản
                    </Button>
                  </>
                )}
            </>
          )
        }
      >
        {detailTour && (
          <div className="space-y-4 text-xs">
            <TourThumbnail
              src={detailTour.image_url}
              title={detailTour.title}
              craft={detailTour.craft}
              size="lg"
            />

            <div className="flex flex-wrap items-center gap-2">
              <StatusPill status={detailTour.status} />
              {detailTour.has_pending_revision && (
                <span className="px-2.5 py-0.5 rounded-full bg-warning-soft border border-warning-border text-warning-strong text-[11px] font-semibold">
                  Có bản sửa đổi chờ duyệt
                </span>
              )}
              <span className="px-2.5 py-0.5 rounded-full bg-surface-muted font-mono font-bold text-accent tabular-nums">
                {formatVND(detailTour.price_per_person)} / khách
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-surface-muted text-ink-body tabular-nums">
                {detailTour.duration_minutes} phút
              </span>
              <span className="px-2.5 py-0.5 rounded-full bg-surface-muted text-ink-body tabular-nums">
                Tối đa {detailTour.max_capacity ?? '—'} khách
              </span>
            </div>

            <div className="rounded-xl bg-canvas border border-border-warm p-3.5 space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                Mô tả trải nghiệm
              </p>
              <p className="text-ink-body leading-relaxed whitespace-pre-line">
                {detailTour.description || 'Chưa có mô tả chi tiết.'}
              </p>
            </div>

            {(detailTour.highlights || []).length > 0 && (
              <div className="rounded-xl bg-canvas border border-border-warm p-3.5 space-y-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted">
                  Điểm nổi bật
                </p>
                <ul className="list-disc pl-4 space-y-1 text-ink-body">
                  {detailTour.highlights.map((h: string, i: number) => (
                    <li key={i}>{h}</li>
                  ))}
                </ul>
              </div>
            )}

            {(detailTour.addons || []).length > 0 && (
              <div className="rounded-xl bg-canvas border border-border-warm p-3.5 space-y-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
                  <Tag className="w-3.5 h-3.5 text-gold" aria-hidden="true" />
                  Dịch vụ bổ sung (Add-ons)
                </p>
                <div className="space-y-1.5">
                  {detailTour.addons.map((addon: any, idx: number) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-surface border border-border-warm"
                    >
                      <span className="font-medium text-ink">
                        {addon.name || addon.title || `Dịch vụ #${idx + 1}`}
                      </span>
                      <span className="font-mono font-bold text-accent tabular-nums">
                        {Number.isFinite(Number(addon.price))
                          ? formatVND(Number(addon.price))
                          : '—'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {detailTour.group_discount_min_guests > 0 && detailTour.group_discount_percent > 0 && (
              <div className="rounded-xl bg-moss-soft/70 border border-moss-border p-3 text-moss font-medium">
                Ưu đãi nhóm: giảm{' '}
                <strong className="font-mono tabular-nums">
                  {detailTour.group_discount_percent}%
                </strong>{' '}
                từ{' '}
                <strong className="font-mono tabular-nums">
                  {detailTour.group_discount_min_guests}
                </strong>{' '}
                khách trở lên.
              </div>
            )}

            {detailTour.review_notes && (
              <div className="rounded-xl bg-cream/70 border border-border-warm p-3 text-ink-body">
                <span className="font-semibold text-ink">Ghi chú kiểm duyệt trước:</span>{' '}
                {detailTour.review_notes}
              </div>
            )}

            {detailTour.status !== 'rejected' && (
              <div className="space-y-1.5">
                <label
                  htmlFor="modal-tour-notes"
                  className="block text-[11px] font-semibold text-ink-body"
                >
                  Ghi chú / lý do kiểm duyệt
                </label>
                <input
                  id="modal-tour-notes"
                  type="text"
                  value={notes[detailTour.id] || ''}
                  onChange={(e) =>
                    setNotes((prev) => ({ ...prev, [detailTour.id]: e.target.value }))
                  }
                  placeholder="Nhập ghi chú hoặc lý do từ chối..."
                  className="w-full h-10 px-3 rounded-xl bg-canvas border border-border text-ink placeholder:text-ink-muted"
                />
              </div>
            )}

            {renderAiBox(detailTour.id)}
            {renderRevisionDiff(detailTour, busyTourId === detailTour.id)}
          </div>
        )}
      </Modal>

      {/* GitHub-style Exact Tour Name Delete Confirmation Modal */}
      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => {
            if (!deleting) setDeleteTarget(null);
          }}
        >
          <form
            role="dialog"
            aria-modal="true"
            aria-label="Xác nhận xóa vĩnh viễn tour"
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleConfirmSubjectiveDelete}
            className="w-full max-w-md rounded-3xl bg-surface border border-danger-border overflow-hidden shadow-[var(--shadow-lift)]"
          >
            <div className="bg-danger-strong text-white px-5 py-4 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5" aria-hidden="true" />
                <h3 className="font-display font-bold text-base">Xác nhận xóa tour</h3>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                aria-label="Đóng hộp thoại xóa"
                className="p-1 text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <div className="rounded-xl bg-danger-soft border border-danger-border p-3.5 text-danger space-y-1.5">
                <p className="font-bold">Hành động này không thể hoàn tác.</p>
                <p className="text-ink-body leading-relaxed">
                  Tour sẽ bị gỡ khỏi hệ thống (các đơn đặt chờ thanh toán hoặc đã xác nhận sắp tới
                  sẽ tự động hủy và tạo yêu cầu hoàn tiền cho khách).
                </p>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="confirm-tour-title" className="block text-ink-body">
                  Nhập chính xác tên tour{' '}
                  <strong className="font-mono text-ink bg-surface-muted px-1.5 py-0.5 rounded select-all">
                    {deleteTarget.title}
                  </strong>{' '}
                  để xác nhận:
                </label>
                <input
                  id="confirm-tour-title"
                  type="text"
                  autoFocus
                  autoComplete="off"
                  value={confirmTitle}
                  onChange={(e) => setConfirmTitle(e.target.value)}
                  placeholder="Nhập lại đúng tên tour..."
                  className="w-full h-11 px-3.5 rounded-xl bg-canvas border border-border text-sm text-ink focus:border-danger"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="delete-tour-reason" className="block text-ink-muted font-medium">
                  Lý do xóa (tùy chọn, ghi nhận vào Audit Log)
                </label>
                <input
                  id="delete-tour-reason"
                  type="text"
                  value={deleteReason}
                  onChange={(e) => setDeleteReason(e.target.value)}
                  placeholder="VD: Vi phạm chính sách nội dung / ngừng hợp tác..."
                  className="w-full h-10 px-3 rounded-xl bg-canvas border border-border text-xs text-ink"
                />
              </div>

              <div className="flex justify-end gap-2 pt-1">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                >
                  Hủy bỏ
                </Button>
                <Button
                  type="submit"
                  variant="crimson"
                  size="sm"
                  disabled={deleting || confirmTitle.trim() !== deleteTarget.title.trim()}
                  loading={deleting}
                  className="bg-danger-strong hover:brightness-95"
                >
                  {deleting ? 'Đang xóa...' : 'Xác nhận xóa vĩnh viễn tour'}
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
