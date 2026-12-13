import React, { useCallback, useEffect, useState } from 'react';
import { Save, Settings } from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';

export function SystemConfigTab() {
  const { requestMfaCode } = useAdminAuth();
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
    const mfa = await requestMfaCode(`Cập nhật cấu hình hệ thống "${key}" = ${numVal}`);
    if (!mfa) return;
    await adminFetch('/api/v1/admin/config', {
      method: 'PATCH',
      mfaToken: mfa,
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
    const mfa = await requestMfaCode('Cập nhật chính sách hoàn tiền');
    if (!mfa) return;
    try {
      await adminFetch('/api/v1/admin/refund-policies', {
        method: 'PUT',
        mfaToken: mfa,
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
        <h2 className="font-display font-bold text-2xl text-[#2C221A] flex items-center gap-2">
          <Settings className="w-5 h-5 text-[#AD421E]" />
          <span>Cấu hình hệ thống & chính sách hoàn tiền</span>
        </h2>
        <p className="text-xs text-[#6C5E52]">
          Không viết cứng tỷ lệ chiết khấu hay ngưỡng hoàn tiền trong code — mọi thông số được quản
          lý theo phiên bản trong `system_config`.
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

      <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 space-y-3">
        <h3 className="font-display font-bold text-lg text-[#2C221A]">
          Tham số vận hành (`system_config`)
        </h3>
        <div className="divide-y divide-[#EFE6D6]">
          {configs.map((c) => (
            <div key={c.key} className="py-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-mono text-sm font-semibold text-[#2C221A]">{c.key}</p>
                <p className="text-[11px] text-[#6C5E52]">Phiên bản v{c.version}</p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  value={draftValues[c.key] ?? ''}
                  onChange={(e) =>
                    setDraftValues((prev) => ({ ...prev, [c.key]: e.target.value }))
                  }
                  className="w-36 h-9 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={() => handleSaveConfig(c.key)}
                  className="h-9 px-3.5 rounded-lg bg-[#AD421E] text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Lưu</span>
                </button>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 space-y-3">
        <h3 className="font-display font-bold text-lg text-[#2C221A]">
          Bậc hoàn tiền khi hủy tour (`refund_policies`)
        </h3>
        <div className="space-y-2 text-xs">
          {policies.map((p) => (
            <div
              key={p.id}
              className="p-3 rounded-lg bg-[#FBF7EE] border border-[#E4DAC9] flex justify-between items-center"
            >
              <span>
                Trước giờ trải nghiệm <strong>≥ {p.hours_before} giờ</strong> — {p.description}
              </span>
              <span className="font-mono font-bold text-[#AD421E] inline-flex items-center gap-1">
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
                  className="w-20 h-8 px-2 rounded-lg bg-white border border-[#DDD1BE] text-right"
                />
                %
              </span>
            </div>
          ))}
        </div>
        <button type="button" onClick={handleSavePolicies} className="h-9 px-3.5 rounded-lg bg-[#AD421E] text-white text-xs font-medium cursor-pointer">
          Lưu chính sách hoàn tiền
        </button>
      </div>
    </div>
  );
}
