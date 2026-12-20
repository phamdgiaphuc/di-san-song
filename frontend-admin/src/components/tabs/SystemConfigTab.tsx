import React, { useCallback, useEffect, useState } from 'react';
import { RotateCcw, Save, Sliders } from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { AlertNotice, PageHeader } from '../ui';

const CONFIG_META: Record<string, { label: string; hint: string; unit?: string }> = {
  default_commission_rate: {
    label: 'Tỷ lệ chiết khấu nền tảng mặc định',
    hint: 'Áp dụng cho làng nghề mới khi chưa chỉ định mức chiết khấu riêng.',
    unit: '%',
  },
  hold_minutes: {
    label: 'Thời gian giữ chỗ nguyên tử',
    hint: 'Số phút khóa chỗ cho đơn pending trước khi tự động nhả suất.',
    unit: 'phút',
  },
  booking_hold_minutes: {
    label: 'Thời gian giữ chỗ nguyên tử',
    hint: 'Số phút khóa chỗ cho đơn pending trước khi tự động nhả suất.',
    unit: 'phút',
  },
  refund_large_threshold_vnd: {
    label: 'Ngưỡng hoàn tiền lớn cần Dry-run HMAC',
    hint: 'Các khoản hoàn tiền từ mức này trở lên bắt buộc chạy thử (Dry-run HMAC) trước khi Super Admin phê duyệt.',
    unit: 'VND',
  },
};

export function SystemConfigTab() {
  const { confirmAction } = useAdminAuth();
  const [configs, setConfigs] = useState<any[]>([]);
  const [policies, setPolicies] = useState<any[]>([]);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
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
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Không tải được cấu hình hệ thống.' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleSaveConfig = async (key: string) => {
    if (busyKey) return;
    const raw = draftValues[key];
    const numVal = Number(raw);
    if (!Number.isFinite(numVal)) {
      setMsg({ ok: false, text: 'Giá trị cấu hình phải là một số hợp lệ.' });
      return;
    }
    if (!(await confirmAction(`Cập nhật tham số hệ thống "${key}" = ${numVal}`))) return;
    setBusyKey(key);
    setMsg(null);
    try {
      await adminFetch('/api/v1/admin/config', {
        method: 'PATCH',
        body: JSON.stringify({
          key,
          value: numVal,
          reason: `Cập nhật ${key} qua Admin Dashboard`,
        }),
      });
      setMsg({
        ok: true,
        text: `Đã lưu ${key} = ${numVal} (nâng phiên bản cấu hình và ghi nhận vào Audit Log).`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Lưu cấu hình thất bại.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleSavePolicies = async () => {
    if (busyKey) return;
    if (!(await confirmAction('Cập nhật bảng bậc hoàn tiền khi hủy tour'))) return;
    setBusyKey('policies');
    setMsg(null);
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
      setMsg({ ok: true, text: 'Đã cập nhật chính sách bậc hoàn tiền thành công.' });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Cập nhật thất bại.' });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Tham số động có đánh phiên bản"
        title="Cấu hình hệ thống & Chính sách hoàn tiền"
        description="Toàn bộ tỷ lệ chiết khấu, thời gian giữ chỗ và ngưỡng xác thực hoàn tiền lớn được lưu trong system_config có quản lý phiên bản."
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {/* Versioned System Parameters */}
      <div className="rounded-2xl border border-border-warm bg-surface p-6 space-y-4 shadow-[var(--shadow-soft)]">
        <div className="flex items-center gap-2">
          <Sliders className="w-5 h-5 text-accent" />
          <h3 className="font-display font-bold text-lg text-ink">
            Tham số vận hành (`system_config`)
          </h3>
        </div>

        <div className="divide-y divide-border-warm/70">
          {configs.map((c) => {
            const meta = CONFIG_META[c.key];
            const dirty = String(c.value) !== String(draftValues[c.key] ?? '');
            return (
              <div
                key={c.key}
                className="py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
              >
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-sm text-ink">
                      {meta?.label || c.key}
                    </p>
                    <span className="px-2 py-0.2 rounded-md bg-surface-muted font-mono text-[11px] text-ink-muted">
                      {c.key} · v{c.version}
                    </span>
                  </div>
                  {meta?.hint && <p className="text-xs text-ink-muted">{meta.hint}</p>}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <div className="relative">
                    <input
                      type="number"
                      value={draftValues[c.key] ?? ''}
                      onChange={(e) =>
                        setDraftValues((prev) => ({ ...prev, [c.key]: e.target.value }))
                      }
                      className="w-40 h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-xs font-bold text-ink"
                    />
                    {meta?.unit && (
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[10px] text-ink-muted pointer-events-none">
                        {meta.unit}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    disabled={busyKey === c.key}
                    onClick={() => handleSaveConfig(c.key)}
                    className={`h-10 px-3.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 cursor-pointer ${
                      dirty
                        ? 'bg-accent hover:bg-accent-hover text-white shadow-2xs'
                        : 'border border-border bg-canvas text-ink hover:border-accent'
                    }`}
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>Lưu</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Refund Policy Tiers */}
      <div className="rounded-2xl border border-border-warm bg-surface p-6 space-y-4 shadow-[var(--shadow-soft)]">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <RotateCcw className="w-5 h-5 text-accent" />
            <h3 className="font-display font-bold text-lg text-ink">
              Bậc hoàn tiền theo thời điểm hủy (`refund_policies`)
            </h3>
          </div>
          <button
            type="button"
            disabled={busyKey === 'policies'}
            onClick={handleSavePolicies}
            className="h-10 px-4 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>Lưu bảng chính sách</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
          {policies.map((p) => (
            <div
              key={p.id}
              className="p-4 rounded-2xl bg-canvas border border-border-warm flex flex-col justify-between gap-3"
            >
              <div>
                <span className="px-2.5 py-0.5 rounded-full bg-accent-soft text-accent font-mono text-[11px] font-bold">
                  Trước ≥ {p.hours_before} giờ
                </span>
                <p className="mt-2 text-ink-body font-medium leading-relaxed">{p.description}</p>
              </div>
              <div className="pt-2 border-t border-dashed border-border flex items-center justify-between">
                <span className="text-ink-muted font-medium">Mức hoàn trả:</span>
                <span className="font-mono font-bold text-accent inline-flex items-center gap-1">
                  <input
                    type="number"
                    min={0}
                    max={100}
                    aria-label={`Tỷ lệ hoàn khi hủy trước ${p.hours_before} giờ`}
                    value={p.refund_percent}
                    onChange={(e) =>
                      setPolicies((prev) =>
                        prev.map((x) =>
                          x.id === p.id ? { ...x, refund_percent: e.target.value } : x
                        )
                      )
                    }
                    className="w-16 h-9 px-2 rounded-xl bg-surface border border-border text-right text-ink"
                  />
                  <span>%</span>
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
