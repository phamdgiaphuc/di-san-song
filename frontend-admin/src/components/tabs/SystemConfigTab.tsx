import React, { useCallback, useEffect, useState } from 'react';
import { Save, Settings } from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';

export function SystemConfigTab() {
  const { confirmAction } = useAdminAuth();
  const [configs, setConfigs] = useState<any[]>([]);
  const [policies, setPolicies] = useState<any[]>([]);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const [cfgRes, polRes] = await Promise.all([
      adminFetch('/api/v1/admin/config'),
      adminFetch('/api/v1/admin/refund-policies'),
    ]);
    const list = cfgRes.configs || [];
    setConfigs(list);
    setPolicies(polRes.policies || []);
    const map: Record<string, string> = {};
    for (const c of list) map[c.key] = String(c.value);
    setDraftValues(map);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveConfig = async (key: string) => {
    const raw = draftValues[key];
    const numVal = Number(raw);
    if (!Number.isFinite(numVal)) {
      setMsg({ ok: false, text: 'Giá trị cấu hình phải là số hợp lệ.' });
      return;
    }
    if (!(await confirmAction(`Cập nhật cấu hình hệ thống "${key}" = ${numVal}`))) return;
    await adminFetch('/api/v1/admin/config', {
      method: 'PATCH',
      body: JSON.stringify({
        key,
        value: numVal,
        reason: `Cập nhật ${key} qua Admin Dashboard`,
      }),
    });
    setMsg({ ok: true, text: `Đã cập nhật ${key} = ${numVal} (tạo version mới và ghi Audit Log).` });
    await load();
  };

  const handleSavePolicies = async () => {
    if (!(await confirmAction('Cập nhật chính sách hoàn tiền'))) return;
    try {
      await adminFetch('/api/v1/admin/refund-policies', {
        method: 'PUT',
        body: JSON.stringify({
          policies: policies.map((p) => ({
            hours_before: p.hours_before,
            refund_percent: Number(p.refund_percent),
            description: p.description,
          })),
        }),
      });
      setMsg({ ok: true, text: 'Đã cập nhật chính sách hoàn tiền.' });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Cập nhật thất bại.' });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display font-bold text-2xl text-ink flex items-center gap-2">
          <Settings className="w-5 h-5 text-accent" />
          <span>Cấu hình hệ thống & chính sách hoàn tiền</span>
        </h2>
        <p className="text-xs text-ink-muted">
          Không viết cứng tỷ lệ chiết khấu hay ngưỡng hoàn tiền trong code — mọi thông số được quản
          lý theo phiên bản trong `system_config`.
        </p>
      </div>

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

      <div className="rounded-xl border border-border-warm bg-surface p-5 space-y-3">
        <h3 className="font-display font-bold text-lg text-ink">
          Tham số vận hành (`system_config`)
        </h3>
        <div className="divide-y divide-parchment">
          {configs.map((c) => (
            <div key={c.key} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-sm font-semibold text-ink">{c.key}</p>
                <p className="text-[11px] text-ink-muted">Phiên bản v{c.version}</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={draftValues[c.key] ?? ''}
                  onChange={(e) =>
                    setDraftValues((prev) => ({ ...prev, [c.key]: e.target.value }))
                  }
                  className="w-36 h-11 px-3 rounded-lg bg-canvas border border-border font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleSaveConfig(c.key)}
                  className="h-11 px-3.5 rounded-lg bg-accent text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Lưu</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-border-warm bg-surface p-5 space-y-3">
        <h3 className="font-display font-bold text-lg text-ink">
          Bậc hoàn tiền khi hủy tour (`refund_policies`)
        </h3>
        <div className="space-y-2 text-xs">
          {policies.map((p) => (
            <div
              key={p.id}
              className="p-3 rounded-lg bg-canvas border border-border-warm flex justify-between items-center"
            >
              <span>
                Trước giờ trải nghiệm <strong>≥ {p.hours_before} giờ</strong> — {p.description}
              </span>
              <span className="font-mono font-bold text-accent inline-flex items-center gap-1">
                <input
                  type="number"
                  min={0}
                  max={100}
                  aria-label={`Tỷ lệ hoàn khi hủy trước ${p.hours_before} giờ`}
                  value={p.refund_percent}
                  onChange={(e) =>
                    setPolicies((prev) =>
                      prev.map((x) => (x.id === p.id ? { ...x, refund_percent: e.target.value } : x))
                    )
                  }
                  className="w-20 h-11 px-2 rounded-lg bg-white border border-border text-right"
                />
                %
              </span>
            </div>
          ))}
        </div>
        <button type="button" onClick={handleSavePolicies} className="h-11 px-3.5 rounded-lg bg-accent text-white text-xs font-medium cursor-pointer">
          Lưu chính sách hoàn tiền
        </button>
      </div>
    </div>
  );
}
