import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, MapPin, Phone, Search, XCircle } from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { AlertNotice, EmptyState, PageHeader, StatusPill } from '../ui';

export function ProvidersModerationTab() {
  const { confirmAction } = useAdminAuth();
  const [providers, setProviders] = useState<any[]>([]);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [search, setSearch] = useState('');
  const [commissionInputs, setCommissionInputs] = useState<Record<string, string>>({});
  const [notesInputs, setNotesInputs] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/v1/admin/providers');
      setProviders(res.data || []);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Không tải được danh sách làng nghề.' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const filtered = useMemo(() => {
    return providers.filter((p) => {
      if (filter !== 'all' && p.verification_status !== filter) return false;
      const q = search.trim().toLowerCase();
      if (!q) return true;
      return (
        (p.business_name || '').toLowerCase().includes(q) ||
        (p.artisan_name || '').toLowerCase().includes(q) ||
        (p.craft || '').toLowerCase().includes(q) ||
        (p.address || '').toLowerCase().includes(q)
      );
    });
  }, [providers, filter, search]);

  const handleVerify = async (p: any, action: 'approve' | 'reject') => {
    if (busyRef.current) return;
    const notes = notesInputs[p.id] || '';
    if (action === 'reject' && !notes.trim()) {
      setMsg({ ok: false, text: 'Bắt buộc nhập lý do khi từ chối hồ sơ làng nghề.' });
      return;
    }
    const rawRate = commissionInputs[p.id];
    let parsedRate = Number(p.commission_rate);
    if (rawRate !== undefined) {
      const trimmedRate = rawRate.trim();
      const numRate = Number(trimmedRate);
      if (!trimmedRate || !Number.isInteger(numRate) || numRate < 0 || numRate > 50) {
        setMsg({ ok: false, text: 'Tỷ lệ chiết khấu phải là số nguyên từ 0% đến 50%.' });
        return;
      }
      parsedRate = numRate;
    }
    if (
      !(await confirmAction(
        `${action === 'approve' ? 'Phê duyệt' : 'Từ chối'} hồ sơ làng nghề "${p.business_name}"`
      ))
    )
      return;
    busyRef.current = true;
    setBusyId(p.id);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/providers/${p.id}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({
          action,
          notes: notes.trim() || undefined,
          commission_rate: parsedRate,
        }),
      });
      setMsg({
        ok: true,
        text: `Đã ${action === 'approve' ? 'phê duyệt' : 'từ chối'} hồ sơ ${p.business_name}.`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  };

  const tabs: Array<{ id: typeof filter; label: string }> = [
    { id: 'all', label: `Tất cả (${providers.length})` },
    {
      id: 'pending',
      label: `Chờ duyệt (${providers.filter((x) => x.verification_status === 'pending').length})`,
    },
    {
      id: 'approved',
      label: `Đã duyệt (${providers.filter((x) => x.verification_status === 'approved').length})`,
    },
    {
      id: 'rejected',
      label: `Từ chối (${providers.filter((x) => x.verification_status === 'rejected').length})`,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Kiểm duyệt đối tác"
        title="Thẩm định hồ sơ Làng nghề"
        description="Xưởng mới đăng ký khởi tạo ở trạng thái pending với điểm xếp hạng 0/0 cho tới khi được xác minh."
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {/* Filter & Search Bar */}
      <div className="rounded-2xl border border-border-warm bg-surface p-4 flex flex-col md:flex-row md:items-center justify-between gap-3 shadow-[var(--shadow-soft)]">
        <div className="flex flex-wrap gap-1.5">
          {tabs.map((t) => (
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
            placeholder="Tìm tên xưởng, nghệ nhân, nghề..."
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-canvas border border-border text-xs text-ink"
          />
        </div>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="Không có hồ sơ làng nghề nào khớp bộ lọc"
          hint="Chọn tab trạng thái khác hoặc xóa từ khóa tìm kiếm."
        />
      ) : (
        <div className="space-y-3.5">
          {filtered.map((p) => (
            <div
              key={p.id}
              className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)] flex flex-col xl:flex-row xl:items-center justify-between gap-4"
            >
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-display font-bold text-lg text-ink">
                    {p.business_name}
                  </span>
                  <StatusPill status={p.verification_status} />
                  <span className="px-2.5 py-0.5 rounded-full bg-surface-muted text-xs font-medium text-ink-body">
                    Nghề {p.craft}
                  </span>
                </div>
                <p className="text-xs font-medium text-ink-body">{p.artisan_name}</p>
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-accent" />
                    {p.address}
                  </span>
                  <span className="inline-flex items-center gap-1 font-mono">
                    <Phone className="w-3.5 h-3.5 text-accent" />
                    {p.phone}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label className="text-xs font-medium text-ink-muted flex items-center gap-1.5 bg-canvas border border-border-warm px-2.5 h-10 rounded-xl">
                  <span>Phí %:</span>
                  <input
                    type="number"
                    min={0}
                    max={50}
                    step={1}
                    value={commissionInputs[p.id] ?? String(p.commission_rate)}
                    onChange={(e) =>
                      setCommissionInputs((prev) => ({
                        ...prev,
                        [p.id]: e.target.value,
                      }))
                    }
                    className="w-12 bg-transparent font-mono font-bold text-ink text-right border-0 focus:shadow-none"
                  />
                </label>

                <input
                  type="text"
                  value={notesInputs[p.id] || ''}
                  onChange={(e) =>
                    setNotesInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                  }
                  placeholder="Ghi chú thẩm định / lý do từ chối..."
                  className="h-10 px-3 rounded-xl border border-border text-xs bg-canvas text-ink min-w-[200px]"
                />

                <button
                  type="button"
                  disabled={busyId === p.id}
                  onClick={() => handleVerify(p, 'approve')}
                  className="h-10 px-3.5 rounded-xl bg-success-strong hover:bg-success-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Duyệt</span>
                </button>
                <button
                  type="button"
                  disabled={busyId === p.id}
                  onClick={() => handleVerify(p, 'reject')}
                  className="h-10 px-3.5 rounded-xl border border-danger-border bg-danger-soft disabled:opacity-50 text-danger text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  <span>Từ chối</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
