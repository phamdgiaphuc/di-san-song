import React, { useCallback, useEffect, useState } from 'react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { StatusPill } from '../ui';

export function ToursModerationTab() {
  const { requestMfaCode } = useAdminAuth();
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
    const mfa = await requestMfaCode(`Duyệt bản sửa tour "${tour.title}" (${action})`);
    if (!mfa) return;
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/tours/${tour.id}/revision`, {
        method: 'POST',
        mfaToken: mfa,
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
    const mfa = await requestMfaCode(`Kiểm duyệt tour "${tour.title}" (${action})`);
    if (!mfa) return;
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/tours/${tour.id}/moderate`, {
        method: 'PATCH',
        mfaToken: mfa,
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
      <h2 className="font-display font-bold text-2xl text-[#2C221A]">
        Kiểm duyệt trải nghiệm
      </h2>

      {msg && (
        <div
          className={`px-4 py-2.5 rounded-lg text-xs border ${
            msg.ok
              ? 'bg-[#DCFCE7] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FEE2E2] border-[#FCA5A5] text-[#991B1B]'
          }`}
        >
          {msg.text}
        </div>
      )}

      <div className="space-y-3">
        {tours.map((t) => (
          <div
            key={t.id}
            className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 shadow-[var(--shadow-soft)] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display font-bold text-lg text-[#2C221A]">{t.title}</span>
                <StatusPill status={t.status} />
              </div>
              <p className="text-xs text-[#6C5E52]">
                {t.provider_name} · {t.craft} · {formatVND(t.price_per_person)} · {t.duration_minutes}p
              </p>
              {t.has_pending_revision && (
                <div className="text-xs text-[#B45309] bg-[#FEF3C7] rounded-lg px-3 py-2 space-y-1">
                  <p className="font-semibold">Bản sửa chờ duyệt:</p>
                  {Object.entries(t.pending_changes || {}).map(([k, v]) => (
                    <p key={k} className="break-all">
                      {k}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}
                    </p>
                  ))}
                  <div className="flex gap-2 pt-1">
                    <button type="button" onClick={() => handleRevision(t, 'approve')} className="h-7 px-3 rounded-lg bg-[#166534] text-white font-medium cursor-pointer">
                      Duyệt bản sửa
                    </button>
                    <button type="button" onClick={() => handleRevision(t, 'reject')} className="h-7 px-3 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] font-medium cursor-pointer">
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
                className="h-8 px-2.5 rounded border border-[#DDD1BE] text-xs bg-[#FBF7EE]"
              />
              {(t.status === 'pending_review' || t.status === 'draft') && (
                <>
                  <button
                    type="button"
                    onClick={() => handleModerate(t, 'publish')}
                    className="h-8 px-3 rounded-lg bg-[#166534] text-white text-xs font-medium cursor-pointer"
                  >
                    Duyệt xuất bản
                  </button>
                  <button
                    type="button"
                    onClick={() => handleModerate(t, 'reject')}
                    className="h-8 px-3 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] text-xs font-medium cursor-pointer"
                  >
                    Từ chối
                  </button>
                </>
              )}
              {t.status === 'published' && (
                <button
                  type="button"
                  onClick={() => handleModerate(t, 'suspend')}
                  className="h-8 px-3 rounded-lg bg-[#B45309] text-white text-xs font-medium cursor-pointer"
                >
                  Tạm đình chỉ
                </button>
              )}
              {t.status === 'suspended' && (
                <button
                  type="button"
                  onClick={() => handleModerate(t, 'reinstate')}
                  className="h-8 px-3 rounded-lg bg-[#166534] text-white text-xs font-medium cursor-pointer"
                >
                  Khôi phục
                </button>
              )}
              {t.status !== 'archived' && (
                <button
                  type="button"
                  onClick={() => handleModerate(t, 'archive')}
                  className="h-8 px-3 rounded-lg border border-[#DDD1BE] text-xs text-[#6C5E52] cursor-pointer"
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
