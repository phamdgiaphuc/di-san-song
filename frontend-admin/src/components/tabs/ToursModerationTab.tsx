import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Clock,
  PauseCircle,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { AlertNotice, EmptyState, PageHeader, StatusPill } from '../ui';

type TourFilter = 'all' | 'review' | 'published' | 'inactive';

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
  if (typeof val === 'object') {
    return JSON.stringify(val);
  }
  return String(val);
}

export function ToursModerationTab() {
  const { confirmAction } = useAdminAuth();
  const [tours, setTours] = useState<any[]>([]);
  const [filter, setFilter] = useState<TourFilter>('all');
  const [search, setSearch] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [aiReviews, setAiReviews] = useState<Record<string, any>>({});
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
  const [busyTourId, setBusyTourId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<any | null>(null);
  const [confirmTitle, setConfirmTitle] = useState('');
  const [deleteReason, setDeleteReason] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const autoDeletingIdsRef = useRef<Set<string>>(new Set());
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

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

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/v1/admin/tours');
      setTours(res.data || []);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Không tải được danh sách tour.' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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
        setMsg({
          ok: true,
          text: auto
            ? `Đã tự động xóa tour bị từ chối "${tour.title}".`
            : `Đã xóa tour bị từ chối "${tour.title}".`,
        });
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
    [load]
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

  const filtered = useMemo(() => {
    return tours.filter((t) => {
      if (
        filter === 'review' &&
        t.status !== 'pending_review' &&
        t.status !== 'draft' &&
        t.status !== 'rejected' &&
        !t.has_pending_revision
      ) {
        return false;
      }
      if (filter === 'published' && t.status !== 'published') return false;
      if (
        filter === 'inactive' &&
        t.status !== 'suspended' &&
        t.status !== 'archived'
      ) {
        return false;
      }
      const q = search.trim().toLowerCase();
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
    const note = notes[tour.id] || '';
    if (action === 'reject' && !note.trim()) {
      setMsg({ ok: false, text: 'Bắt buộc nhập lý do khi từ chối xuất bản tour.' });
      return;
    }
    const actionLabel =
      action === 'reject'
        ? `Từ chối tour "${tour.title}" (sẽ tự động xóa sau 10 giây)`
        : `Kiểm duyệt tour "${tour.title}" (${action})`;
    if (!(await confirmAction(actionLabel))) return;
    busyRef.current = true;
    setBusyTourId(tour.id);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/tours/${tour.id}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({ action, notes: note.trim() || undefined }),
      });
      setMsg({
        ok: true,
        text:
          action === 'reject'
            ? `Đã từ chối tour "${tour.title}". Tour sẽ tự động bị xóa sau 10 giây.`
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
      const cancelled = Number(res.cancelled_bookings || 0);
      setMsg({
        ok: true,
        text:
          cancelled > 0
            ? `Đã xóa tour "${deleteTarget.title}" và hủy/tạo hoàn tiền cho ${cancelled} đơn đặt liên quan.`
            : `Đã xóa tour "${deleteTarget.title}".`,
      });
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

  const filterTabs: Array<{ id: TourFilter; label: string }> = [
    { id: 'all', label: `Tất cả (${tours.length})` },
    {
      id: 'review',
      label: `Cần duyệt (${
        tours.filter(
          (x) =>
            x.status === 'pending_review' ||
            x.status === 'draft' ||
            x.status === 'rejected' ||
            x.has_pending_revision
        ).length
      })`,
    },
    {
      id: 'published',
      label: `Đang mở (${tours.filter((x) => x.status === 'published').length})`,
    },
    {
      id: 'inactive',
      label: `Đình chỉ / Lưu trữ (${
        tours.filter((x) => x.status === 'suspended' || x.status === 'archived').length
      })`,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Chất lượng nội dung"
        title="Kiểm duyệt trải nghiệm & Bản sửa"
        description="Phê duyệt tour mới, duyệt bản cập nhật (từ chối sẽ giữ bản gốc), hoặc xóa tour bị từ chối (tự động xóa sau 10 giây) / xóa chủ quan có xác nhận tên tour."
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      <div className="rounded-2xl border border-border-warm bg-surface p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-[var(--shadow-soft)]">
        <div className="flex flex-wrap gap-1.5">
          {filterTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setFilter(t.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                filter === t.id
                  ? 'bg-accent text-white'
                  : 'bg-surface-muted text-ink-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="relative w-full md:w-64">
          <Search className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm tên tour, xưởng, nghề..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-canvas border border-border text-xs text-ink"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Không có trải nghiệm nào khớp bộ lọc"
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
              <div
                key={t.id}
                className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)] space-y-4"
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display font-bold text-lg text-ink">{t.title}</span>
                      <StatusPill status={t.status} />
                      {t.has_pending_revision && (
                        <span className="px-2 py-0.5 rounded-full bg-warning-soft text-warning-strong text-[11px] font-semibold">
                          Cập nhật chờ duyệt
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-ink-muted">
                      <strong className="text-ink-body">{t.provider_name}</strong> · Nghề {t.craft} ·{' '}
                      <span className="font-mono font-semibold text-accent">
                        {formatVND(t.price_per_person)}
                      </span>{' '}
                      · {t.duration_minutes} phút
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {t.status !== 'rejected' && (
                      <input
                        type="text"
                        value={notes[t.id] || ''}
                        onChange={(e) => setNotes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                        placeholder="Ghi chú kiểm duyệt / lý do..."
                        className="h-10 px-3 rounded-xl border border-border text-xs bg-canvas text-ink min-w-[190px]"
                      />
                    )}

                    {!t.has_pending_revision &&
                      (t.status === 'pending_review' || t.status === 'draft') && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleModerate(t, 'publish')}
                            className="h-10 px-3.5 rounded-xl bg-success-strong hover:bg-success-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Duyệt xuất bản</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleModerate(t, 'reject')}
                            className="h-10 px-3 rounded-xl border border-danger-border bg-danger-soft disabled:opacity-50 text-danger text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>Từ chối</span>
                          </button>
                        </>
                      )}

                    {t.status === 'published' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleModerate(t, 'suspend')}
                        className="h-10 px-3 rounded-xl bg-warning-solid disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <PauseCircle className="w-3.5 h-3.5" />
                        <span>Tạm đình chỉ</span>
                      </button>
                    )}

                    {t.status === 'suspended' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleModerate(t, 'reinstate')}
                        className="h-10 px-3.5 rounded-xl bg-success-strong disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Khôi phục</span>
                      </button>
                    )}

                    {t.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={aiLoadingId === t.id}
                        onClick={() => void handleAiReview(t)}
                        className="h-10 px-3 rounded-xl border border-accent-border bg-accent-soft hover:bg-accent/15 disabled:opacity-60 text-accent text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>{aiLoadingId === t.id ? 'Đang rà soát...' : 'AI rà soát'}</span>
                      </button>
                    )}

                    {t.status !== 'archived' && t.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleModerate(t, 'archive')}
                        className="h-10 px-3 rounded-xl border border-border bg-canvas hover:border-accent disabled:opacity-50 text-xs font-medium text-ink-muted hover:text-ink inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Archive className="w-3.5 h-3.5" />
                        <span>Lưu trữ</span>
                      </button>
                    )}

                    {t.status === 'rejected' ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleManualDeleteRejected(t)}
                        className="h-10 px-3.5 rounded-xl bg-danger-strong hover:brightness-95 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Xóa ngay</span>
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openSubjectiveDelete(t)}
                        className="h-10 px-3 rounded-xl border border-danger-border bg-danger-soft hover:brightness-95 disabled:opacity-50 text-danger text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Xóa tour</span>
                      </button>
                    )}
                  </div>
                </div>

                {t.status === 'rejected' && (
                  <div className="rounded-xl border border-danger-border bg-danger-soft p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-danger">
                    <span className="inline-flex items-center gap-2 font-semibold">
                      <Clock className="w-4 h-4 shrink-0" />
                      <span>
                        Tour bị từ chối · Tự động xóa sau{' '}
                        <strong className="font-mono text-sm">
                          {remainingSecs !== null ? `${remainingSecs}s` : '10s'}
                        </strong>
                        {t.review_notes ? ` — Lý do: ${t.review_notes}` : ''}
                      </span>
                    </span>
                  </div>
                )}

                {aiReviews[t.id] && (
                  <div className="rounded-xl border border-accent-border bg-accent-soft/40 p-4 text-xs space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-bold text-accent">
                        <Sparkles className="w-3.5 h-3.5" />
                        <span>Gợi ý rà soát từ AI (Admin tự quyết định)</span>
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold uppercase text-[10px] ${
                          aiReviews[t.id].risk_level === 'high'
                            ? 'bg-danger-soft text-danger'
                            : aiReviews[t.id].risk_level === 'medium'
                              ? 'bg-warning-soft text-warning-strong'
                              : 'bg-success-soft text-success-strong'
                        }`}
                      >
                        Rủi ro: {aiReviews[t.id].risk_level}
                      </span>
                    </div>
                    <p className="text-ink-body">{aiReviews[t.id].summary}</p>
                    {(aiReviews[t.id].warnings || []).length > 0 && (
                      <ul className="list-disc pl-4 text-warning-strong space-y-0.5">
                        {aiReviews[t.id].warnings.map((w: string, i: number) => (
                          <li key={i}>{w}</li>
                        ))}
                      </ul>
                    )}
                    {(aiReviews[t.id].suggestions || []).length > 0 && (
                      <ul className="list-disc pl-4 text-ink-muted space-y-0.5">
                        {aiReviews[t.id].suggestions.map((s: string, i: number) => (
                          <li key={i}>{s}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {t.has_pending_revision && (
                  <div className="rounded-xl border border-warning-border bg-warning-soft/75 p-4 text-xs space-y-3">
                    <p className="font-bold text-warning-strong">
                      Đề xuất cập nhật đang chờ duyệt (tour đang tạm ẩn khỏi khách hàng):
                    </p>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {Object.entries(t.pending_changes || {}).map(([k, v]) => (
                        <div
                          key={k}
                          className="p-2.5 rounded-lg bg-surface border border-border-warm space-y-1 break-words"
                        >
                          <p className="font-bold text-accent text-[11px]">
                            {FIELD_LABELS[k] || k}
                          </p>
                          <p className="text-[11px] text-ink-muted">
                            <span className="font-semibold">Bản hiện tại:</span>{' '}
                            {formatFieldValue(k, t.original_values?.[k])}
                          </p>
                          <p className="text-[11px] text-ink font-medium">
                            <span className="font-semibold text-success-strong">Đề xuất mới:</span>{' '}
                            {formatFieldValue(k, v)}
                          </p>
                        </div>
                      ))}
                    </div>
                    <div className="flex flex-wrap gap-2 pt-1">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRevision(t, 'approve')}
                        className="h-9 px-3.5 rounded-xl bg-success-strong disabled:opacity-50 text-white font-semibold cursor-pointer"
                      >
                        Chấp thuận cập nhật
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleRevision(t, 'reject')}
                        className="h-9 px-3.5 rounded-xl border border-danger-border bg-danger-soft disabled:opacity-50 text-danger font-semibold cursor-pointer"
                      >
                        Từ chối cập nhật (giữ bản cũ)
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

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
                <AlertTriangle className="w-5 h-5" />
                <h3 className="font-display font-bold text-base">Xác nhận xóa tour</h3>
              </div>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                aria-label="Đóng hộp thoại xóa"
                className="p-1 text-white/80 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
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
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => setDeleteTarget(null)}
                  className="px-4 min-h-10 py-2 rounded-xl border border-border bg-canvas text-xs font-medium text-ink cursor-pointer"
                >
                  Hủy bỏ
                </button>
                <button
                  type="submit"
                  disabled={deleting || confirmTitle.trim() !== deleteTarget.title.trim()}
                  className="px-4 min-h-10 py-2 rounded-xl bg-danger-strong disabled:opacity-45 text-white text-xs font-semibold cursor-pointer"
                >
                  {deleting ? 'Đang xóa...' : 'Xác nhận xóa vĩnh viễn tour'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
