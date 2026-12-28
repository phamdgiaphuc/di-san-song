import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CreditCard,
  Info,
  Mail,
  Moon,
  Palette,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Sliders,
  Sun,
  Trash2,
} from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import {
  ADMIN_THEME_EVENT,
  AlertNotice,
  Button,
  Card,
  ErrorState,
  FormField,
  PageHeader,
  setAdminTheme,
  Skeleton,
} from '../ui';

interface ConfigMeta {
  label: string;
  hint: string;
  unit?: string;
  group: 'general' | 'payment';
  min: number;
  max: number;
}

const CONFIG_META: Record<string, ConfigMeta> = {
  default_commission_rate: {
    label: 'Tỷ lệ chiết khấu nền tảng mặc định',
    hint: 'Áp dụng cho làng nghề mới khi chưa cấu hình mức phí riêng.',
    unit: '%',
    group: 'general',
    min: 0,
    max: 50,
  },
  hold_minutes: {
    label: 'Thời gian giữ chỗ nguyên tử',
    hint: 'Số phút khóa chỗ cho đơn pending trước khi tự động nhả suất.',
    unit: 'phút',
    group: 'general',
    min: 1,
    max: 1440,
  },
  booking_hold_minutes: {
    label: 'Thời gian giữ chỗ đơn đặt',
    hint: 'Số phút giữ chỗ tạm cho đơn chờ thanh toán trước khi hết hạn.',
    unit: 'phút',
    group: 'general',
    min: 1,
    max: 1440,
  },
  booking_max_pending_holds_per_user: {
    label: 'Giới hạn giữ chỗ tối đa / người dùng',
    hint: 'Số đơn chờ thanh toán tối đa cùng lúc của một tài khoản.',
    unit: 'đơn',
    group: 'general',
    min: 1,
    max: 50,
  },
  checkin_grace_minutes: {
    label: 'Thời gian gia hạn check-in',
    hint: 'Số phút cho phép quét QR check-in trễ sau giờ bắt đầu ca.',
    unit: 'phút',
    group: 'general',
    min: 0,
    max: 1440,
  },
  unpaid_booking_cleanup_hours: {
    label: 'Tự động dọn đơn hết hạn / hủy chưa thanh toán',
    hint: 'Số giờ lưu giữ đơn hết hạn hoặc đã hủy chưa thanh toán trước khi hệ thống tự động dọn dẹp (0 = dọn ngay mỗi chu kỳ quét).',
    unit: 'giờ',
    group: 'general',
    min: 0,
    max: 720,
  },
  refund_large_threshold_vnd: {
    label: 'Ngưỡng hoàn tiền lớn cần Dry-run HMAC',
    hint: 'Khoản hoàn từ mức này trở lên bắt buộc chạy thử trước khi duyệt.',
    unit: 'VND',
    group: 'payment',
    min: 0,
    max: 10_000_000_000,
  },
  refund_preview_ttl_minutes: {
    label: 'Hiệu lực token Dry-run hoàn tiền',
    hint: 'Thời gian sống (phút) của mã xác thực xem trước trước khi hết hạn.',
    unit: 'phút',
    group: 'payment',
    min: 1,
    max: 1440,
  },
};

interface PolicyRow {
  localId: string;
  hours_before: string;
  refund_percent: string;
  description: string;
}

function serializePoliciesForDiff(rows: PolicyRow[]): string {
  return JSON.stringify(
    rows.map((r) => ({
      hours_before: Number(r.hours_before),
      refund_percent: Number(r.refund_percent),
      description: r.description.trim(),
    }))
  );
}

export function SystemConfigTab() {
  const { confirmAction } = useAdminAuth();
  const [configs, setConfigs] = useState<any[]>([]);
  const [draftValues, setDraftValues] = useState<Record<string, string>>({});
  const [policies, setPolicies] = useState<PolicyRow[]>([]);
  const [initialPoliciesJson, setInitialPoliciesJson] = useState('');
  const [auditReason, setAuditReason] = useState('Cập nhật cấu hình hệ thống qua Admin');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document === 'undefined') return 'light';
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
  });

  useEffect(() => {
    const syncTheme = () => {
      if (typeof document !== 'undefined') {
        setTheme(document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light');
      }
    };
    syncTheme();
    window.addEventListener(ADMIN_THEME_EVENT, syncTheme);
    window.addEventListener('storage', syncTheme);
    return () => {
      window.removeEventListener(ADMIN_THEME_EVENT, syncTheme);
      window.removeEventListener('storage', syncTheme);
    };
  }, []);

  const applyAdminTheme = (next: 'light' | 'dark') => {
    setAdminTheme(next);
    setTheme(next);
  };

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cfgRes, polRes] = await Promise.all([
        adminFetch('/api/v1/admin/config'),
        adminFetch('/api/v1/admin/refund-policies'),
      ]);
      const list = cfgRes.configs || [];
      setConfigs(list);
      const map: Record<string, string> = {};
      for (const c of list) map[c.key] = String(c.value);
      setDraftValues(map);

      const polRows: PolicyRow[] = (polRes.policies || []).map((p: any, idx: number) => ({
        localId: String(p.id ?? `pol-${idx}`),
        hours_before: String(p.hours_before ?? 0),
        refund_percent: String(p.refund_percent ?? 0),
        description: String(p.description ?? ''),
      }));
      setPolicies(polRows);
      setInitialPoliciesJson(serializePoliciesForDiff(polRows));
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Không tải được cấu hình hệ thống.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const generalConfigs = useMemo(
    () => configs.filter((c) => (CONFIG_META[c.key]?.group ?? 'general') === 'general'),
    [configs]
  );

  const paymentConfigs = useMemo(
    () => configs.filter((c) => CONFIG_META[c.key]?.group === 'payment'),
    [configs]
  );

  const dirtyConfigKeys = useMemo(
    () =>
      configs
        .filter((c) => String(draftValues[c.key] ?? '') !== String(c.value))
        .map((c) => c.key),
    [configs, draftValues]
  );

  const policiesDirty = useMemo(
    () => serializePoliciesForDiff(policies) !== initialPoliciesJson,
    [policies, initialPoliciesJson]
  );

  const modifiedCount = dirtyConfigKeys.length + (policiesDirty ? 1 : 0);
  const hasUnsavedChanges = modifiedCount > 0;

  const handleResetDrafts = () => {
    const map: Record<string, string> = {};
    for (const c of configs) map[c.key] = String(c.value);
    setDraftValues(map);
    try {
      const parsed = JSON.parse(initialPoliciesJson || '[]');
      setPolicies(
        parsed.map((p: any, idx: number) => ({
          localId: `reset-${idx}-${p.hours_before}`,
          hours_before: String(p.hours_before),
          refund_percent: String(p.refund_percent),
          description: p.description || '',
        }))
      );
    } catch {
      void load();
    }
    setMsg(null);
  };

  const handleAddPolicyRow = () => {
    setPolicies((prev) => [
      ...prev,
      {
        localId: `new-${Date.now()}`,
        hours_before: '12',
        refund_percent: '50',
        description: '',
      },
    ]);
  };

  const handleRemovePolicyRow = (localId: string) => {
    setPolicies((prev) => (prev.length > 1 ? prev.filter((r) => r.localId !== localId) : prev));
  };

  const handleSaveAll = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (busyRef.current || saving || !hasUnsavedChanges) return;

    const reason = auditReason.trim();
    if (reason.length < 2) {
      setMsg({ ok: false, text: 'Vui lòng nhập lý do cập nhật (tối thiểu 2 ký tự) để ghi Audit Log.' });
      return;
    }

    // Validate dirty config values (integer + per-key bounds matching backend)
    for (const key of dirtyConfigKeys) {
      const raw = String(draftValues[key] ?? '').trim();
      if (!raw) {
        setMsg({ ok: false, text: 'Giá trị cấu hình không được để trống.' });
        return;
      }
      const numVal = Number(raw);
      if (!Number.isFinite(numVal) || !Number.isInteger(numVal)) {
        setMsg({ ok: false, text: 'Giá trị cấu hình phải là một số nguyên hợp lệ.' });
        return;
      }
      const meta = CONFIG_META[key];
      if (meta && (numVal < meta.min || numVal > meta.max)) {
        setMsg({
          ok: false,
          text: `Giá trị của "${meta.label}" phải nằm trong khoảng từ ${meta.min} đến ${meta.max}${meta.unit ? ` ${meta.unit}` : ''}.`,
        });
        return;
      }
    }

    // Validate policies if dirty (integer bounds + monotonicity)
    const normalizedPolicies: Array<{
      hours_before: number;
      refund_percent: number;
      description?: string;
    }> = [];
    if (policiesDirty) {
      if (policies.length === 0) {
        setMsg({ ok: false, text: 'Bảng chính sách hoàn tiền phải có ít nhất 1 bậc.' });
        return;
      }
      for (const row of policies) {
        const rawHrs = String(row.hours_before ?? '').trim();
        const rawPct = String(row.refund_percent ?? '').trim();
        const hrs = Number(rawHrs);
        const pct = Number(rawPct);
        if (!rawHrs || !Number.isInteger(hrs) || hrs < 0) {
          setMsg({ ok: false, text: 'Số giờ trước khởi hành phải là số nguyên >= 0.' });
          return;
        }
        if (!rawPct || !Number.isInteger(pct) || pct < 0 || pct > 100) {
          setMsg({
            ok: false,
            text: `Tỷ lệ hoàn tiền cho mốc ≥ ${hrs} giờ phải là số nguyên từ 0% đến 100%.`,
          });
          return;
        }
        normalizedPolicies.push({
          hours_before: hrs,
          refund_percent: pct,
          description: row.description.trim() || undefined,
        });
      }
      const orderedAsc = [...normalizedPolicies].sort((a, b) => a.hours_before - b.hours_before);
      for (let i = 1; i < orderedAsc.length; i += 1) {
        if (orderedAsc[i].refund_percent < orderedAsc[i - 1].refund_percent) {
          setMsg({
            ok: false,
            text: 'Tỷ lệ hoàn tiền phải tăng dần hoặc giữ nguyên khi số giờ hủy trước suất tăng lên.',
          });
          return;
        }
      }
    }

    const summaryParts: string[] = [];
    if (dirtyConfigKeys.length > 0) summaryParts.push(`${dirtyConfigKeys.length} tham số cấu hình`);
    if (policiesDirty) summaryParts.push('bảng bậc hoàn tiền');
    if (!(await confirmAction(`Lưu thay đổi cho ${summaryParts.join(' và ')}?`))) return;

    busyRef.current = true;
    setSaving(true);
    setMsg(null);
    const savedParts: string[] = [];
    try {
      for (const key of dirtyConfigKeys) {
        const numVal = Number(String(draftValues[key] ?? '').trim());
        await adminFetch('/api/v1/admin/config', {
          method: 'PATCH',
          body: JSON.stringify({ key, value: numVal, reason }),
        });
        savedParts.push(key);
      }

      if (policiesDirty) {
        await adminFetch('/api/v1/admin/refund-policies', {
          method: 'PUT',
          body: JSON.stringify({
            policies: normalizedPolicies,
          }),
        });
        savedParts.push('refund_policies');
      }

      setMsg({
        ok: true,
        text: `Đã lưu thành công (${savedParts.join(', ')}) và ghi nhận vào Audit Log.`,
      });
      await load();
    } catch (err) {
      setMsg({
        ok: false,
        text: `${
          savedParts.length > 0 ? `Đã lưu một phần (${savedParts.join(', ')}), lỗi tiếp theo: ` : ''
        }${err instanceof Error ? err.message : 'Lưu cấu hình thất bại.'}`,
      });
      await load();
    } finally {
      busyRef.current = false;
      setSaving(false);
    }
  };

  const renderConfigRow = (c: any) => {
    const meta = CONFIG_META[c.key];
    const isDirty = String(c.value) !== String(draftValues[c.key] ?? '');
    const isVnd = meta?.unit === 'VND';

    return (
      <div
        key={c.key}
        className={`py-3.5 first:pt-0 last:pb-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
          isDirty ? 'bg-moss-soft/35 -mx-2 px-2 rounded-xl' : ''
        }`}
      >
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={`cfg-${c.key}`} className="text-xs sm:text-sm font-semibold text-ink">
              {meta?.label || c.key}
            </label>
            <span className="px-1.5 py-0.5 rounded bg-surface-muted font-mono text-[10px] text-ink-muted tabular-nums">
              v{c.version}
            </span>
            {isDirty && (
              <span className="px-1.5 py-0.5 rounded-full bg-moss-soft border border-moss-border text-moss text-[10px] font-bold">
                Đã sửa
              </span>
            )}
          </div>
          <p className="text-[11px] text-ink-muted leading-snug">{meta?.hint || c.key}</p>
          {isVnd && Number.isFinite(Number(draftValues[c.key])) && (
            <p className="text-[11px] font-mono text-accent tabular-nums">
              ≈ {formatVND(Number(draftValues[c.key]))}
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative">
            <input
              id={`cfg-${c.key}`}
              type="number"
              min={meta?.min ?? 0}
              max={meta?.max}
              step={1}
              value={draftValues[c.key] ?? ''}
              onChange={(e) =>
                setDraftValues((prev) => ({ ...prev, [c.key]: e.target.value }))
              }
              className="w-36 sm:w-40 h-10 pl-3 pr-12 rounded-xl bg-canvas border border-border font-mono text-xs font-bold text-ink text-right tabular-nums"
            />
            {meta?.unit && (
              <span className="absolute right-3 top-1/2 -translate-y-1/2 font-mono text-[10px] text-ink-muted pointer-events-none">
                {meta.unit}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  return (
    <form noValidate onSubmit={handleSaveAll} className="space-y-5 tab-enter">
      <PageHeader
        eyebrow="Tham số vận hành"
        title="Cấu hình hệ thống"
        description="Quản lý tham số động có đánh phiên bản (system_config), bậc chính sách hoàn tiền (refund_policies) và giao diện Quản trị viên."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading || saving}
            leftIcon={<RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} aria-hidden="true" />}
          >
            Làm mới
          </Button>
        }
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {loading && configs.length === 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-52 w-full rounded-2xl" />
          ))}
        </div>
      ) : error ? (
        <ErrorState
          title="Không tải được cấu hình hệ thống"
          message={error}
          onRetry={() => void load()}
        />
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            {/* 1. Thông tin chung & Vận hành */}
            <Card padding="md" className="space-y-4">
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-border-warm">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-moss-soft text-moss border border-moss-border/70 inline-flex items-center justify-center shrink-0">
                    <Sliders className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-display font-bold text-lg text-ink leading-tight">
                      Thông tin chung &amp; Vận hành
                    </h3>
                    <p className="text-[11px] text-ink-muted">
                      Lưu trực tiếp vào <code className="font-mono">system_config</code>
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-success-soft text-success-strong border border-success-border/80 text-[10px] font-bold whitespace-nowrap">
                  Khả dụng
                </span>
              </div>

              <div className="divide-y divide-border-warm/70 max-h-[420px] overflow-y-auto heritage-scroll pr-1">
                {generalConfigs.length === 0 ? (
                  <p className="text-xs text-ink-muted py-2">Không có tham số vận hành nào.</p>
                ) : (
                  generalConfigs.map(renderConfigRow)
                )}
              </div>
            </Card>

            {/* 2. Email thông báo & Tích điểm (G-10 informational only) */}
            <Card padding="md" className="space-y-4">
              <div className="flex items-start justify-between gap-2 pb-3 border-b border-border-warm">
                <div className="flex items-center gap-2.5">
                  <span className="w-9 h-9 rounded-xl bg-gold-soft text-gold border border-gold-border/70 inline-flex items-center justify-center shrink-0">
                    <Mail className="w-4 h-4" aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className="font-display font-bold text-lg text-ink leading-tight">
                      Email thông báo &amp; Tích điểm
                    </h3>
                    <p className="text-[11px] text-ink-muted">
                      Chỉ đọc — tuân thủ giới hạn Backend (G-10)
                    </p>
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-neutral-soft text-neutral border border-border-warm text-[10px] font-bold whitespace-nowrap">
                  Chỉ xem
                </span>
              </div>

              <div className="rounded-xl bg-cream/65 border border-border-warm p-3.5 flex items-start gap-2.5 text-xs text-ink-body">
                <Info className="w-4 h-4 text-gold shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">
                  Cấu hình SMTP email, mẫu thông báo và công thức điểm/huy hiệu Hộ chiếu di sản
                  hiện được <strong>quản lý qua biến môi trường &amp; mã nguồn Backend</strong>.
                  Không có API ghi trực tiếp từ trang Admin.
                </p>
              </div>

              <div className="divide-y divide-border-warm/70 text-xs">
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ink">Máy chủ gửi Email (SMTP / Outbox)</p>
                    <p className="text-[11px] text-ink-muted">Kích hoạt qua biến môi trường server</p>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-surface-muted font-mono text-[10px] text-ink-muted shrink-0">
                    Backend env
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ink">Cột mốc Huy hiệu Hộ chiếu</p>
                    <p className="text-[11px] text-ink-muted">1 ấn triện · 3 làng nghề · 5 ấn triện</p>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-surface-muted font-mono text-[10px] text-ink-muted shrink-0">
                    Backend code
                  </span>
                </div>
                <div className="py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <p className="font-semibold text-ink">Trọng số xếp hạng hàng tuần</p>
                    <p className="text-[11px] text-ink-muted">Tính toán qua tác vụ scheduler định kỳ</p>
                  </div>
                  <span className="px-2 py-0.5 rounded-md bg-surface-muted font-mono text-[10px] text-ink-muted shrink-0">
                    Backend code
                  </span>
                </div>
              </div>
            </Card>
          </div>

          {/* 3. Tích hợp thanh toán & Chính sách hoàn tiền (full width for readable table) */}
          <Card padding="md" className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-3 border-b border-border-warm">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-accent-soft text-accent border border-accent-border/70 inline-flex items-center justify-center shrink-0">
                  <CreditCard className="w-4 h-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="font-display font-bold text-lg text-ink leading-tight">
                    Tích hợp thanh toán &amp; Chính sách hoàn tiền
                  </h3>
                  <p className="text-[11px] text-ink-muted">
                    Ngưỡng Dry-run HMAC và bảng bậc hoàn tiền theo giờ hủy (
                    <code className="font-mono">refund_policies</code>)
                  </p>
                </div>
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={handleAddPolicyRow}
                leftIcon={<Plus className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                Thêm bậc hoàn tiền
              </Button>
            </div>

            {paymentConfigs.length > 0 && (
              <div className="divide-y divide-border-warm/70 pb-3 border-b border-border-warm">
                {paymentConfigs.map(renderConfigRow)}
              </div>
            )}

            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-xs font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
                  <RotateCcw className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                  Bảng bậc hoàn tiền khi khách hủy đơn
                </h4>
                {policiesDirty && (
                  <span className="px-2 py-0.5 rounded-full bg-moss-soft border border-moss-border text-moss text-[10px] font-bold">
                    Bảng đã thay đổi
                  </span>
                )}
              </div>

              <div className="max-h-[360px] overflow-auto heritage-scroll heritage-scroll-x rounded-2xl border border-border-warm bg-canvas/60">
                <table className="w-full border-collapse text-xs">
                  <thead className="sticky top-0 z-10 bg-cream border-b border-border-warm text-ink-muted shadow-[0_1px_0_var(--color-border-warm)]">
                    <tr>
                      <th className="py-2.5 px-3 text-left">Hủy trước ≥ (giờ)</th>
                      <th className="py-2.5 px-3 text-left">Hoàn tiền (%)</th>
                      <th className="py-2.5 px-3 text-left">Mô tả chính sách</th>
                      <th className="py-2.5 px-3 text-right w-14">Xóa</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border-warm/70">
                    {policies.map((p) => (
                      <tr key={p.localId}>
                        <td className="py-2.5 px-3">
                          <input
                            type="number"
                            min={0}
                            step={1}
                            aria-label="Số giờ trước khởi hành"
                            value={p.hours_before}
                            onChange={(e) =>
                              setPolicies((prev) =>
                                prev.map((x) =>
                                  x.localId === p.localId
                                    ? { ...x, hours_before: e.target.value }
                                    : x
                                )
                              )
                            }
                            className="w-24 h-9 px-2.5 rounded-xl bg-surface border border-border font-mono font-bold text-ink text-right tabular-nums"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="inline-flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={100}
                              step={1}
                              aria-label={`Tỷ lệ hoàn khi hủy trước ${p.hours_before} giờ`}
                              value={p.refund_percent}
                              onChange={(e) =>
                                setPolicies((prev) =>
                                  prev.map((x) =>
                                    x.localId === p.localId
                                      ? { ...x, refund_percent: e.target.value }
                                      : x
                                  )
                                )
                              }
                              className="w-20 h-9 px-2.5 rounded-xl bg-surface border border-border font-mono font-bold text-accent text-right tabular-nums"
                            />
                            <span className="font-mono text-ink-muted">%</span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3 min-w-[200px]">
                          <input
                            type="text"
                            aria-label="Mô tả bậc hoàn tiền"
                            value={p.description}
                            onChange={(e) =>
                              setPolicies((prev) =>
                                prev.map((x) =>
                                  x.localId === p.localId
                                    ? { ...x, description: e.target.value }
                                    : x
                                )
                              )
                            }
                            placeholder="VD: Hoàn 100% khi hủy trước 48 giờ"
                            className="w-full h-9 px-3 rounded-xl bg-surface border border-border text-ink placeholder:text-ink-muted"
                          />
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <button
                            type="button"
                            disabled={policies.length <= 1}
                            onClick={() => handleRemovePolicyRow(p.localId)}
                            aria-label="Xóa bậc hoàn tiền"
                            className="w-8 h-8 rounded-lg hover:bg-danger-soft text-ink-muted hover:text-danger disabled:opacity-35 inline-flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </Card>

          {/* 4. Giao diện & Theme */}
          <Card padding="md" className="space-y-4">
            <div className="flex items-start justify-between gap-2 pb-3 border-b border-border-warm">
              <div className="flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-moss-soft text-moss border border-moss-border/70 inline-flex items-center justify-center shrink-0">
                  <Palette className="w-4 h-4" aria-hidden="true" />
                </span>
                <div>
                  <h3 className="font-display font-bold text-lg text-ink leading-tight">
                    Giao diện &amp; Theme quản trị
                  </h3>
                  <p className="text-[11px] text-ink-muted">
                    Lưu cục bộ trên trình duyệt này (<code className="font-mono">dss_admin_theme</code>)
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => applyAdminTheme('light')}
                aria-pressed={theme === 'light'}
                className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                  theme === 'light'
                    ? 'border-moss bg-moss-soft/50 shadow-[var(--shadow-soft)]'
                    : 'border-border-warm bg-canvas hover:border-border-strong'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-xl bg-[#F7F1E5] border border-[#D7C7B0] inline-flex items-center justify-center text-[#9E2A2B] shrink-0">
                    <Sun className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-semibold text-sm text-ink">Lụa Kem (Sáng)</p>
                    <p className="text-[11px] text-ink-muted">Mặc định theo bản thiết kế ref-2</p>
                  </div>
                </div>
                {theme === 'light' && (
                  <span className="px-2 py-0.5 rounded-full bg-moss text-white text-[10px] font-bold shrink-0">
                    Đang dùng
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => applyAdminTheme('dark')}
                aria-pressed={theme === 'dark'}
                className={`p-4 rounded-2xl border text-left transition-all cursor-pointer flex items-center justify-between gap-3 ${
                  theme === 'dark'
                    ? 'border-moss bg-moss-soft/50 shadow-[var(--shadow-soft)]'
                    : 'border-border-warm bg-canvas hover:border-border-strong'
                }`}
              >
                <div className="flex items-center gap-3">
                  <span className="w-10 h-10 rounded-xl bg-[#231A15] border border-[#4D3F34] inline-flex items-center justify-center text-[#E8BC66] shrink-0">
                    <Moon className="w-5 h-5" aria-hidden="true" />
                  </span>
                  <div>
                    <p className="font-semibold text-sm text-ink">Sơn Mài Đêm (Tối)</p>
                    <p className="text-[11px] text-ink-muted">Dịu mắt khi làm việc ban đêm</p>
                  </div>
                </div>
                {theme === 'dark' && (
                  <span className="px-2 py-0.5 rounded-full bg-moss text-white text-[10px] font-bold shrink-0">
                    Đang dùng
                  </span>
                )}
              </button>
            </div>
          </Card>

          {/* Sticky Save Bar with Audit Reason & Moss-Green CTA */}
          <Card
            padding="md"
            className={`border-moss-border/80 bg-cream/95 backdrop-blur-xs ${
              hasUnsavedChanges ? 'sticky bottom-4 z-20 shadow-[var(--shadow-card)]' : ''
            }`}
          >
            <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
              <FormField
                label="Lý do cập nhật (bắt buộc ghi vào Audit Log)"
                htmlFor="config-audit-reason"
                required
                className="flex-1"
              >
                <input
                  id="config-audit-reason"
                  type="text"
                  minLength={2}
                  value={auditReason}
                  onChange={(e) => setAuditReason(e.target.value)}
                  placeholder="VD: Điều chỉnh thời gian giữ chỗ mùa cao điểm..."
                  className="w-full h-11 px-3.5 rounded-xl bg-surface border border-border text-xs sm:text-sm text-ink placeholder:text-ink-muted"
                />
              </FormField>

              <div className="flex flex-wrap items-center gap-2.5 shrink-0">
                {hasUnsavedChanges && (
                  <span
                    role="status"
                    className="inline-flex items-center gap-1.5 h-10 px-3.5 rounded-xl bg-warning-soft border border-warning-border text-warning-strong text-xs font-bold whitespace-nowrap"
                  >
                    <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                    {modifiedCount} thay đổi chưa lưu
                  </span>
                )}
                {hasUnsavedChanges && (
                  <Button
                    variant="outline"
                    size="md"
                    disabled={saving}
                    onClick={handleResetDrafts}
                    leftIcon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                  >
                    Hoàn tác
                  </Button>
                )}
                <Button
                  type="submit"
                  variant="moss"
                  size="lg"
                  disabled={!hasUnsavedChanges || saving}
                  loading={saving}
                  leftIcon={<Save className="w-4 h-4" aria-hidden="true" />}
                >
                  {saving
                    ? 'Đang lưu...'
                    : hasUnsavedChanges
                      ? `Lưu thay đổi (${modifiedCount})`
                      : 'Lưu thay đổi'}
                </Button>
              </div>
            </div>
          </Card>
        </>
      )}
    </form>
  );
}
