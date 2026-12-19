import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Archive, CheckCircle2, PauseCircle, RotateCcw, Search, Sparkles, XCircle } from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { AlertNotice, EmptyState, PageHeader, StatusPill } from '../ui';

type TourFilter = 'all' | 'review' | 'published' | 'inactive';

export function ToursModerationTab() {
  const { confirmAction } = useAdminAuth();
  const [tours, setTours] = useState<any[]>([]);
  const [filter, setFilter] = useState<TourFilter>('all');
  const [search, setSearch] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [aiReviews, setAiReviews] = useState<Record<string, any>>({});
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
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

  const filtered = useMemo(() => {
    return tours.filter((t) => {
      if (
        filter === 'review' &&
        t.status !== 'pending_review' &&
        t.status !== 'draft' &&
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
    const note = (notes[tour.id] || '').trim();
    if (action === 'reject' && !note) {
      setMsg({ ok: false, text: 'Bắt buộc nhập lý do khi từ chối bản sửa nội dung.' });
      return;
    }
    if (!(await confirmAction(`Duyệt bản sửa tour "${tour.title}" (${action})`))) return;
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/tours/${tour.id}/revision`, {
        method: 'POST',
        body: JSON.stringify({ action, notes: note || undefined }),
      });
      setMsg({ ok: true, text: `Đã xử lý bản sửa của "${tour.title}" (${action}).` });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    }
  };

  const handleModerate = async (
    tour: any,
    action: 'publish' | 'reject' | 'suspend' | 'reinstate' | 'archive'
  ) => {
    const note = notes[tour.id] || '';
    if (action === 'reject' && !note.trim()) {
      setMsg({ ok: false, text: 'Bắt buộc nhập lý do khi từ chối xuất bản tour.' });
      return;
    }
    if (!(await confirmAction(`Kiểm duyệt tour "${tour.title}" (${action})`))) return;
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/tours/${tour.id}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({ action, notes: note.trim() || undefined }),
      });
      setMsg({ ok: true, text: `Đã cập nhật trạng thái tour "${tour.title}" (${action}).` });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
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
        description="Phê duyệt xuất bản tour mới, duyệt bản chỉnh sửa nội dung từ xưởng hoặc tạm đình chỉ khi cần."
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
          {filtered.map((t) => (
            <div
              key={t.id}
              className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)] space-y-4"
            >
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display font-bold text-lg text-ink">{t.title}</span>
                    <StatusPill status={t.status} />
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
                  <input
                    type="text"
                    value={notes[t.id] || ''}
                    onChange={(e) => setNotes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                    placeholder="Ghi chú kiểm duyệt / lý do..."
                    className="h-10 px-3 rounded-xl border border-border text-xs bg-canvas text-ink min-w-[190px]"
                  />

                  {(t.status === 'pending_review' || t.status === 'draft') && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleModerate(t, 'publish')}
                        className="h-10 px-3.5 rounded-xl bg-success-strong hover:bg-success-hover text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>Duyệt xuất bản</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleModerate(t, 'reject')}
                        className="h-10 px-3 rounded-xl border border-danger-border bg-danger-soft text-danger text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Từ chối</span>
                      </button>
                    </>
                  )}

                  {t.status === 'published' && (
                    <button
                      type="button"
                      onClick={() => handleModerate(t, 'suspend')}
                      className="h-10 px-3 rounded-xl bg-warning-solid text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <PauseCircle className="w-3.5 h-3.5" />
                      <span>Tạm đình chỉ</span>
                    </button>
                  )}

                  {t.status === 'suspended' && (
                    <button
                      type="button"
                      onClick={() => handleModerate(t, 'reinstate')}
                      className="h-10 px-3.5 rounded-xl bg-success-strong text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Khôi phục</span>
                    </button>
                  )}

                    <button
                      type="button"
                      disabled={aiLoadingId === t.id}
                      onClick={() => void handleAiReview(t)}
                      className="h-10 px-3 rounded-xl border border-accent-border bg-accent-soft hover:bg-accent/15 disabled:opacity-60 text-accent text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{aiLoadingId === t.id ? 'Đang rà soát...' : 'AI rà soát'}</span>
                    </button>
                  {t.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => handleModerate(t, 'archive')}
                      className="h-10 px-3 rounded-xl border border-border bg-canvas hover:border-accent text-xs font-medium text-ink-muted hover:text-ink inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Archive className="w-3.5 h-3.5" />
                      <span>Lưu trữ</span>
                    </button>
                  )}
                </div>
              </div>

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
                <div className="rounded-xl border border-warning-border bg-warning-soft/75 p-4 text-xs space-y-2.5">
                  <p className="font-bold text-warning-strong">
                    Đề xuất chỉnh sửa nội dung đang chờ duyệt:
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 font-mono text-[11px] text-ink">
                    {Object.entries(t.pending_changes || {}).map(([k, v]) => (
                      <div key={k} className="p-2 rounded-lg bg-surface border border-border-warm break-all">
                        <strong className="text-accent">{k}:</strong>{' '}
                        {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleRevision(t, 'approve')}
                      className="h-9 px-3.5 rounded-xl bg-success-strong text-white font-semibold cursor-pointer"
                    >
                      Chấp thuận bản sửa
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRevision(t, 'reject')}
                      className="h-9 px-3.5 rounded-xl border border-danger-border bg-danger-soft text-danger font-semibold cursor-pointer"
                    >
                      Từ chối bản sửa
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
