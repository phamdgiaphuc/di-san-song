import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, XCircle } from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { StatusPill } from '../ui';

export function ProvidersModerationTab() {
  const { requestMfaCode } = useAdminAuth();
  const [providers, setProviders] = useState<any[]>([]);
  const [commissionInputs, setCommissionInputs] = useState<Record<string, number>>({});
  const [notesInputs, setNotesInputs] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await adminFetch('/api/v1/admin/providers');
    setProviders(res.data || []);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleVerify = async (p: any, action: 'approve' | 'reject') => {
    const notes = notesInputs[p.id] || '';
    if (action === 'reject' && !notes.trim()) {
      setMsg({ ok: false, text: 'Vui lòng nhập lý do từ chối hồ sơ.' });
      return;
    }
    const mfa = await requestMfaCode(
      `${action === 'approve' ? 'Duyệt' : 'Từ chối'} làng nghề ${p.business_name}`
    );
    if (!mfa) return;
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/providers/${p.id}/verify`, {
        method: 'PATCH',
        mfaToken: mfa,
        body: JSON.stringify({
          action,
          notes: notes.trim() || undefined,
          commission_rate: commissionInputs[p.id] ?? p.commission_rate,
        }),
      });
      setMsg({ ok: true, text: `Đã ${action === 'approve' ? 'duyệt' : 'từ chối'} ${p.business_name}.` });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    }
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="font-display font-bold text-2xl text-[#2C221A]">
          Duyệt hồ sơ Làng nghề
        </h2>
        <p className="mt-1 text-sm text-[#6C5E52]">
          Nhà cung cấp mới đăng ký ở trạng thái pending và điểm khởi tạo 0/0 cho đến khi được duyệt.
        </p>
      </div>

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
        {providers.map((p) => (
          <div
            key={p.id}
            className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 shadow-[var(--shadow-soft)] flex flex-col lg:flex-row lg:items-center justify-between gap-4"
          >
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="font-display font-bold text-lg text-[#2C221A]">
                  {p.business_name}
                </span>
                <StatusPill status={p.verification_status} />
              </div>
              <p className="text-xs text-[#6C5E52]">
                {p.artisan_name} · Nghề: {p.craft} · {p.address} · SĐT: {p.phone}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs text-[#6C5E52] flex items-center gap-1">
                <span>Chiết khấu %:</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={commissionInputs[p.id] ?? p.commission_rate}
                  onChange={(e) =>
                    setCommissionInputs((prev) => ({
                      ...prev,
                      [p.id]: Number(e.target.value),
                    }))
                  }
                  className="w-16 h-8 px-2 rounded border border-[#DDD1BE] font-mono text-xs bg-[#FBF7EE]"
                />
              </label>
              <input
                type="text"
                value={notesInputs[p.id] || ''}
                onChange={(e) =>
                  setNotesInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                }
                placeholder="Ghi chú duyệt / lý do từ chối..."
                className="h-8 px-2.5 rounded border border-[#DDD1BE] text-xs bg-[#FBF7EE]"
              />
              <button
                type="button"
                onClick={() => handleVerify(p, 'approve')}
                className="h-8 px-3 rounded-lg bg-[#166534] text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Duyệt</span>
              </button>
              <button
                type="button"
                onClick={() => handleVerify(p, 'reject')}
                className="h-8 px-3 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
              >
                <XCircle className="w-3.5 h-3.5" />
                <span>Từ chối</span>
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
