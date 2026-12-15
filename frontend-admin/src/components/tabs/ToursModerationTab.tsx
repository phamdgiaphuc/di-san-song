import React, { useCallback, useEffect, useState } from 'react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { StatusPill } from '../ui';

export function ToursModerationTab() {
  const { confirmAction } = useAdminAuth();
  const [tours, setTours] = useState<any[]>([]);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await adminFetch('/api/v1/admin/tours');
    setTours(res.data || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleRevision = async (tour: any, action: 'approve' | 'reject') => {
    const note = (notes[tour.id] || '').trim();
    if (action === 'reject' && !note) {
      setMsg({ ok: false, text: 'Bắt buộc nhập lý do khi từ chối bản sửa.' });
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
      setMsg({ ok: false, text: 'Bắt buộc nhập lý do khi từ chối tour.' });
      return;
    }
    if (!(await confirmAction(`Kiểm duyệt tour "${tour.title}" (${action})`))) return;
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/tours/${tour.id}/moderate`, {
        method: 'PATCH',
        body: JSON.stringify({ action, notes: note.trim() || undefined }),
      });
      setMsg({ ok: true, text: `Đã cập nhật tour "${tour.title}" (${action}).` });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    }
  };

  return (
    <div className="space-y-5">
      <h2 className="font-display font-bold text-2xl text-ink">
        Kiểm duyệt trải nghiệm
      </h2>

      {msg && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs border ${
            msg.ok
              ? 'bg-success-soft border-success-border text-success-strong'
              : 'bg-danger-soft border-danger-border text-danger'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="space-y-3">
        {tours.map((t) => (
          <div
            key={t.id}
            className="rounded-xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display font-bold text-lg text-ink">{t.title}</span>
                <StatusPill status={t.status} />
              </div>
              <p className="text-xs text-ink-muted">
                {t.provider_name} · {t.craft} · {formatVND(t.price_per_person)} · {t.duration_minutes}p
              </p>
              {t.has_pending_revision && (
                <div className="text-xs text-warning-strong bg-warning-soft rounded-lg px-3 py-2 space-y-1">
                  <p className="font-semibold">Bản sửa chờ duyệt:</p>
                  {Object.entries(t.pending_changes || {}).map(([k, v]) => (
                    <p key={k} className="break-all">
                      {k}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                    </p>
                  ))}
                  <div className="flex gap-2 pt-1">
                    <button type="button" onClick={() => handleRevision(t, 'approve')} className="h-11 px-3 rounded-lg bg-success-strong text-white font-medium cursor-pointer">
                      Duyệt bản sửa
                    </button>
                    <button type="button" onClick={() => handleRevision(t, 'reject')} className="h-11 px-3 rounded-lg border border-danger-border bg-danger-soft text-danger font-medium cursor-pointer">
                      Từ chối bản sửa
                    </button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={notes[t.id] || ''}
                onChange={(e) => setNotes((prev) => ({ ...prev, [t.id]: e.target.value }))}
                placeholder="Ghi chú kiểm duyệt..."
                className="h-11 px-2.5 rounded border border-border text-xs bg-canvas"
              />
              {(t.status === 'pending_review' || t.status === 'draft') && (
                <>
                  <button
                    type="button"
                    onClick={() => handleModerate(t, 'publish')}
                    className="h-11 px-3 rounded-lg bg-success-strong text-white text-xs font-medium cursor-pointer"
                  >
                    Duyệt xuất bản
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModerate(t, 'reject')}
                    className="h-11 px-3 rounded-lg border border-danger-border bg-danger-soft text-danger text-xs font-medium cursor-pointer"
                  >
                    Từ chối
                  </button>
                </>
              )}
              {t.status === 'published' && (
                <button
                  type="button"
                  onClick={() => handleModerate(t, 'suspend')}
                  className="h-11 px-3 rounded-lg bg-warning-solid text-white text-xs font-medium cursor-pointer"
                >
                  Tạm đình chỉ
                </button>
              )}
              {t.status === 'suspended' && (
                <button
                  type="button"
                  onClick={() => handleModerate(t, 'reinstate')}
                  className="h-11 px-3 rounded-lg bg-success-strong text-white text-xs font-medium cursor-pointer"
                >
                  Khôi phục
                </button>
              )}
              {t.status !== 'archived' && (
                <button
                  type="button"
                  onClick={() => handleModerate(t, 'archive')}
                  className="h-11 px-3 rounded-lg border border-border text-xs text-ink-muted cursor-pointer"
                >
                  Lưu trữ
                </button>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
