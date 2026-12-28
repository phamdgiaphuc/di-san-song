import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  Eye,
  Landmark,
  Loader2,
  MapPin,
  Percent,
  Phone,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  User,
  X,
  XCircle,
} from 'lucide-react';
import { adminFetch } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import {
  PROVIDER_REJECT_LOCKED_REASON,
  canRejectProviderVerification,
  getProviderApproveLabel,
} from '../../utils/moderation';
import {
  AlertNotice,
  Button,
  Card,
  EmptyState,
  ErrorState,
  FilterTabs,
  FormField,
  LoadMoreFooter,
  Modal,
  PageHeader,
  Skeleton,
  StatusPill,
} from '../ui';

const QUEUE_UPDATED_EVENT = 'dss-admin-queue-updated';

function notifyQueueUpdated() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(QUEUE_UPDATED_EVENT));
  }
}

type ProviderStatusFilter = 'all' | 'pending' | 'approved' | 'rejected';

const CRAFT_ACCENT: Record<string, string> = {
  Gốm: 'bg-accent-soft text-accent-hover border-accent-border',
  Dệt: 'bg-gold-soft text-ink border-gold-border',
  'Nón lá': 'bg-moss-soft text-moss-hover border-moss-border',
  'Tò he': 'bg-info-soft text-info border-info-border',
  'Tranh dân gian': 'bg-warning-soft text-ink border-warning-border',
  'Sơn mài': 'bg-accent-soft text-accent-hover border-accent-border',
  'Đúc đồng': 'bg-gold-soft text-ink border-gold-border',
};

function getCraftBadgeStyle(craft?: string): string {
  if (!craft) return 'bg-cream text-ink border-border';
  return CRAFT_ACCENT[craft] ?? 'bg-cream text-ink border-border';
}

function formatLocation(address?: string, province?: string): string {
  const addr = (address || '').trim();
  const prov = (province || '').trim();
  if (!addr) return prov || '—';
  if (!prov) return addr;
  if (addr.toLowerCase().includes(prov.toLowerCase())) return addr;
  return `${addr}, ${prov}`;
}

function getCraftMonogram(name?: string, craft?: string): string {
  const src = (name || craft || 'LN').trim();
  const words = src.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0].charAt(0)}${words[words.length - 1].charAt(0)}`.toUpperCase();
  }
  return src.slice(0, 2).toUpperCase();
}

const PROVIDERS_PAGE_SIZE = 100;

export function ProvidersModerationTab() {
  const { confirmAction } = useAdminAuth();
  const [providers, setProviders] = useState<any[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<ProviderStatusFilter>('all');
  const [search, setSearch] = useState('');
  const [commissionInputs, setCommissionInputs] = useState<Record<string, string>>({});
  const [notesInputs, setNotesInputs] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Detail modal (triggers GET /api/v1/admin/providers/{id} PII audit read)
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailProvider, setDetailProvider] = useState<any | null>(null);

  const loadPage = useCallback(async (offset: number, append: boolean) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setError(null);
    }
    try {
      const qs = new URLSearchParams({
        limit: String(PROVIDERS_PAGE_SIZE),
        offset: String(offset),
      });
      const res = await adminFetch(`/api/v1/admin/providers?${qs.toString()}`);
      const rows: any[] = res.data || [];
      if (append) {
        setProviders((prev) => {
          const seen = new Set(prev.map((p) => p.id));
          return [...prev, ...rows.filter((p) => !seen.has(p.id))];
        });
      } else {
        setProviders(rows);
      }
      setTotal(typeof res.total === 'number' ? res.total : rows.length);
    } catch (err) {
      const text =
        err instanceof Error ? err.message : 'Không tải được danh sách hồ sơ làng nghề.';
      if (!append) setError(text);
      else setMsg({ ok: false, text });
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  const load = useCallback(() => loadPage(0, false), [loadPage]);
  const loadMore = useCallback(
    () => loadPage(providers.length, true),
    [loadPage, providers.length]
  );

  useEffect(() => {
    void load();
  }, [load]);

  const openDetailModal = async (p: any) => {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetailError(null);
    setDetailProvider(p);
    try {
      const res = await adminFetch(`/api/v1/admin/providers/${p.id}`);
      if (res?.provider) {
        setDetailProvider(res.provider);
      }
    } catch (err) {
      setDetailError(
        err instanceof Error ? err.message : 'Không thể truy xuất chi tiết hồ sơ làng nghề.'
      );
    } finally {
      setDetailLoading(false);
    }
  };

  const closeDetailModal = () => {
    setDetailOpen(false);
    setDetailError(null);
  };

  const counts = useMemo(
    () => ({
      all: providers.length,
      pending: providers.filter((x) => x.verification_status === 'pending').length,
      approved: providers.filter((x) => x.verification_status === 'approved').length,
      rejected: providers.filter((x) => x.verification_status === 'rejected').length,
    }),
    [providers]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return providers.filter((p) => {
      if (filter !== 'all' && p.verification_status !== filter) return false;
      if (!q) return true;
      return (
        (p.business_name || '').toLowerCase().includes(q) ||
        (p.artisan_name || '').toLowerCase().includes(q) ||
        (p.craft || '').toLowerCase().includes(q) ||
        (p.address || '').toLowerCase().includes(q) ||
        (p.province || '').toLowerCase().includes(q)
      );
    });
  }, [providers, filter, search]);

  const handleVerify = async (p: any, action: 'approve' | 'reject') => {
    if (busyRef.current || busyId) return;
    if (action === 'reject' && !canRejectProviderVerification(p.verification_status)) {
      setMsg({ ok: false, text: PROVIDER_REJECT_LOCKED_REASON });
      return;
    }
    const notes = (notesInputs[p.id] || '').trim();
    if (action === 'reject' && !notes) {
      setMsg({
        ok: false,
        text: `Vui lòng nhập lý do từ chối cho hồ sơ "${p.business_name}" trước khi xác nhận.`,
      });
      return;
    }
    const rawRate = commissionInputs[p.id];
    let parsedRate = Number(p.commission_rate ?? 0);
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
    ) {
      return;
    }
    busyRef.current = true;
    setBusyId(p.id);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/providers/${p.id}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({
          action,
          notes: notes || undefined,
          commission_rate: parsedRate,
        }),
      });
      notifyQueueUpdated();
      setMsg({
        ok: true,
        text:
          action === 'approve' && p.verification_status === 'approved'
            ? `Đã cập nhật chiết khấu (${parsedRate}%) cho "${p.business_name}".`
            : `Đã ${action === 'approve' ? 'phê duyệt' : 'từ chối'} hồ sơ "${p.business_name}".`,
      });
      if (detailOpen && detailProvider?.id === p.id) {
        setDetailOpen(false);
      }
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    } finally {
      busyRef.current = false;
      setBusyId(null);
    }
  };

  const tabItems: Array<{ id: ProviderStatusFilter; label: string; count: number }> = [
    { id: 'all', label: 'Tất cả', count: counts.all },
    { id: 'pending', label: 'Chờ duyệt', count: counts.pending },
    { id: 'approved', label: 'Đã duyệt', count: counts.approved },
    { id: 'rejected', label: 'Từ chối', count: counts.rejected },
  ];

  return (
    <div className="space-y-5 tab-enter">
      <PageHeader
        eyebrow="Kiểm duyệt đối tác"
        title="Duyệt hồ sơ làng nghề"
        description="Thẩm định thông tin nghệ nhân, tỷ lệ chiết khấu nền tảng và ghi chú kiểm duyệt. Nhấn “Xem” để đọc hồ sơ chi tiết có ghi nhận nhật ký truy cập PII."
        actions={
          <Button
            variant="outline"
            size="sm"
            onClick={() => void load()}
            disabled={loading}
            leftIcon={
              <RefreshCw
                className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
            }
          >
            Làm mới
          </Button>
        }
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {/* Filter & Search Bar */}
      <Card padding="sm" className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <FilterTabs
          items={tabItems}
          value={filter}
          onChange={setFilter}
          variant="moss"
          ariaLabel="Lọc trạng thái hồ sơ làng nghề"
        />

        <div className="relative w-full lg:w-72 shrink-0">
          <Search
            className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Tìm làng nghề, nghệ nhân, tỉnh thành..."
            aria-label="Tìm kiếm hồ sơ làng nghề"
            className="w-full h-10 pl-9 pr-9 rounded-xl bg-canvas border border-border text-xs text-ink placeholder:text-ink-muted focus:bg-surface"
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 rounded-lg text-ink-muted hover:text-ink hover:bg-surface-muted cursor-pointer"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </Card>

      {/* Main Content */}
      {loading && providers.length === 0 ? (
        <div className="space-y-3.5">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-32 w-full rounded-2xl" />
          ))}
        </div>
      ) : error ? (
        <ErrorState
          title="Không tải được hồ sơ làng nghề"
          message={error}
          onRetry={() => void load()}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="Không có hồ sơ làng nghề nào khớp bộ lọc"
          hint="Chọn trạng thái khác hoặc xóa từ khóa tìm kiếm."
        />
      ) : (
        <div className="space-y-3.5">
          {filtered.map((p) => {
            const isBusy = busyId === p.id;
            const craftCls = getCraftBadgeStyle(p.craft);
            const monogram = getCraftMonogram(p.business_name, p.craft);

            return (
              <Card
                key={p.id}
                padding="md"
                className="hover:border-border-strong transition-colors"
              >
                <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
                  {/* Left: Craft Monogram + Village Info */}
                  <div className="flex items-start gap-3.5 min-w-0 flex-1">
                    <div
                      className={`w-14 h-14 sm:w-16 sm:h-16 rounded-2xl border flex flex-col items-center justify-center shrink-0 select-none ${craftCls}`}
                      aria-hidden="true"
                    >
                      <span className="font-display font-bold text-lg sm:text-xl leading-none">
                        {monogram}
                      </span>
                      <span className="mt-1 text-[9px] font-bold uppercase tracking-wider truncate max-w-[52px]">
                        {(p.craft || 'Nghề').split(' ')[0]}
                      </span>
                    </div>

                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display font-bold text-lg sm:text-[19px] text-ink leading-snug">
                          {p.business_name}
                        </h3>
                        <StatusPill status={p.verification_status} />
                        <span
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${craftCls}`}
                        >
                          {p.craft}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-body">
                        <span className="inline-flex items-center gap-1.5 font-medium">
                          <User className="w-3.5 h-3.5 text-moss shrink-0" aria-hidden="true" />
                          <span className="truncate">{p.artisan_name || 'Chưa cập nhật'}</span>
                        </span>
                        {p.phone && (
                          <span className="inline-flex items-center gap-1 font-mono tabular-nums text-ink-muted">
                            <Phone className="w-3.5 h-3.5 text-accent shrink-0" aria-hidden="true" />
                            <span>{p.phone}</span>
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                        <span className="inline-flex items-start gap-1.5 min-w-0">
                          <MapPin
                            className="w-3.5 h-3.5 text-accent shrink-0 mt-0.5"
                            aria-hidden="true"
                          />
                          <span className="break-words">
                            {formatLocation(p.address, p.province)}
                          </span>
                        </span>
                      </div>

                      {p.verification_notes && (
                        <p className="text-[11px] text-ink-muted italic">
                          Ghi chú gần nhất: {p.verification_notes}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right: Commission, Notes & Actions */}
                  <div className="flex flex-col sm:flex-row xl:flex-col 2xl:flex-row items-stretch sm:items-center xl:items-stretch 2xl:items-center gap-2.5 shrink-0 xl:w-auto">
                    <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                      <label className="inline-flex items-center gap-1.5 h-10 px-2.5 rounded-xl bg-canvas border border-border-warm text-xs text-ink-muted shrink-0">
                        <Percent className="w-3.5 h-3.5 text-gold" aria-hidden="true" />
                        <span className="whitespace-nowrap">Chiết khấu</span>
                        <input
                          type="number"
                          min={0}
                          max={50}
                          step={1}
                          aria-label={`Tỷ lệ chiết khấu cho ${p.business_name}`}
                          value={commissionInputs[p.id] ?? String(p.commission_rate ?? 0)}
                          onChange={(e) =>
                            setCommissionInputs((prev) => ({
                              ...prev,
                              [p.id]: e.target.value,
                            }))
                          }
                          className="w-12 bg-transparent font-mono font-bold text-ink text-right tabular-nums border-0 focus:shadow-none focus:outline-none"
                        />
                        <span className="font-mono text-[11px]">%</span>
                      </label>

                      <input
                        type="text"
                        value={notesInputs[p.id] || ''}
                        onChange={(e) =>
                          setNotesInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                        }
                        placeholder="Ghi chú / lý do từ chối..."
                        aria-label={`Ghi chú thẩm định cho ${p.business_name}`}
                        className="flex-1 min-w-[160px] sm:w-52 h-10 px-3 rounded-xl border border-border bg-canvas text-xs text-ink placeholder:text-ink-muted"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 justify-end">
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-10"
                        onClick={() => void openDetailModal(p)}
                        leftIcon={<Eye className="w-3.5 h-3.5" aria-hidden="true" />}
                      >
                        Xem
                      </Button>

                      <Button
                        variant="danger"
                        size="sm"
                        className="h-10"
                        disabled={isBusy || !canRejectProviderVerification(p.verification_status)}
                        loading={isBusy}
                        title={
                          canRejectProviderVerification(p.verification_status)
                            ? 'Từ chối hồ sơ làng nghề'
                            : PROVIDER_REJECT_LOCKED_REASON
                        }
                        onClick={() => void handleVerify(p, 'reject')}
                        leftIcon={<XCircle className="w-3.5 h-3.5" aria-hidden="true" />}
                      >
                        Từ chối
                      </Button>

                      <Button
                        variant="moss"
                        size="sm"
                        className="h-10"
                        disabled={isBusy}
                        loading={isBusy}
                        onClick={() => void handleVerify(p, 'approve')}
                        leftIcon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                      >
                        {getProviderApproveLabel(p.verification_status, false)}
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
      {!loading && !error && (
        <LoadMoreFooter
          loaded={providers.length}
          total={total}
          loadingMore={loadingMore}
          onLoadMore={() => void loadMore()}
          itemLabel="làng nghề"
        />
      )}

      {/* Detail Modal — triggers real GET /api/v1/admin/providers/{id} (READ_PII audit) */}
      <Modal
        open={detailOpen}
        onClose={closeDetailModal}
        title={detailProvider?.business_name || 'Chi tiết hồ sơ làng nghề'}
        description="Thông tin nhạy cảm được truy xuất trực tiếp từ máy chủ và ghi nhận vào Nhật ký kiểm toán (READ_PII)."
        size="lg"
        footer={
          detailProvider && (
            <>
              <Button variant="outline" size="sm" onClick={closeDetailModal}>
                Đóng
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={
                  busyId === detailProvider.id ||
                  !canRejectProviderVerification(detailProvider.verification_status)
                }
                title={
                  canRejectProviderVerification(detailProvider.verification_status)
                    ? 'Từ chối hồ sơ làng nghề'
                    : PROVIDER_REJECT_LOCKED_REASON
                }
                onClick={() => void handleVerify(detailProvider, 'reject')}
                leftIcon={<XCircle className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                Từ chối
              </Button>
              <Button
                variant="moss"
                size="sm"
                disabled={busyId === detailProvider.id}
                onClick={() => void handleVerify(detailProvider, 'approve')}
                leftIcon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
              >
                {getProviderApproveLabel(detailProvider.verification_status, true)}
              </Button>
            </>
          )
        }
      >
        {detailLoading ? (
          <div className="py-8 flex flex-col items-center justify-center gap-2 text-xs text-ink-muted">
            <Loader2 className="w-6 h-6 animate-spin text-moss" aria-hidden="true" />
            <span>Đang tải hồ sơ và ghi nhận Audit READ_PII...</span>
          </div>
        ) : detailError ? (
          <ErrorState
            title="Không tải được chi tiết hồ sơ"
            message={detailError}
          />
        ) : detailProvider ? (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-warm">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill status={detailProvider.verification_status} />
                <span
                  className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold border ${getCraftBadgeStyle(
                    detailProvider.craft
                  )}`}
                >
                  Nghề {detailProvider.craft}
                </span>
                {detailProvider.user_status && (
                  <StatusPill
                    status={detailProvider.user_status}
                    label={`Tài khoản: ${
                      detailProvider.user_status === 'active'
                        ? 'Hoạt động'
                        : detailProvider.user_status === 'locked'
                          ? 'Đã khóa'
                          : detailProvider.user_status
                    }`}
                  />
                )}
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-moss-soft text-moss border border-moss-border/80 text-[10px] font-bold">
                <ShieldCheck className="w-3 h-3" aria-hidden="true" />
                Đã ghi nhận READ_PII
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <div className="rounded-xl bg-canvas border border-border-warm p-3.5 space-y-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
                  <Building2 className="w-3.5 h-3.5 text-moss" aria-hidden="true" />
                  Thông tin làng nghề
                </p>
                <p className="text-ink-body">
                  <span className="text-ink-muted">Nghệ nhân:</span>{' '}
                  <strong className="text-ink">{detailProvider.artisan_name || '—'}</strong>
                </p>
                <p className="text-ink-body">
                  <span className="text-ink-muted">Điện thoại:</span>{' '}
                  <strong className="font-mono tabular-nums text-ink">
                    {detailProvider.phone || '—'}
                  </strong>
                </p>
                <p className="text-ink-body">
                  <span className="text-ink-muted">Địa chỉ:</span>{' '}
                  <strong className="text-ink">
                    {formatLocation(detailProvider.address, detailProvider.province)}
                  </strong>
                </p>
                <p className="text-ink-body">
                  <span className="text-ink-muted">Ngày đăng ký:</span>{' '}
                  <strong className="font-mono tabular-nums text-ink">
                    {detailProvider.created_at
                      ? new Date(detailProvider.created_at).toLocaleString('vi-VN')
                      : '—'}
                  </strong>
                </p>
              </div>

              <div className="rounded-xl bg-canvas border border-border-warm p-3.5 space-y-2">
                <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
                  <Landmark className="w-3.5 h-3.5 text-gold" aria-hidden="true" />
                  Thanh toán & Chiết khấu (PII)
                </p>
                <p className="text-ink-body">
                  <span className="text-ink-muted">Chiết khấu:</span>{' '}
                  <strong className="font-mono tabular-nums text-accent">
                    {detailProvider.commission_rate ?? 0}%
                  </strong>
                </p>
                <p className="text-ink-body">
                  <span className="text-ink-muted">Ngân hàng:</span>{' '}
                  <strong className="text-ink">{detailProvider.bank_name || '—'}</strong>
                </p>
                <p className="text-ink-body">
                  <span className="text-ink-muted">Số tài khoản:</span>{' '}
                  <strong className="font-mono tabular-nums text-ink">
                    {detailProvider.bank_account || '—'}
                  </strong>
                </p>
                <p className="text-ink-body">
                  <span className="text-ink-muted">Chủ tài khoản:</span>{' '}
                  <strong className="text-ink">{detailProvider.bank_owner || '—'}</strong>
                </p>
              </div>
            </div>

            <div className="rounded-xl bg-canvas border border-border-warm p-3.5 space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-ink-muted inline-flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                Giới thiệu & Ấn triện Hộ chiếu
              </p>
              <p className="text-ink-body leading-relaxed">
                {detailProvider.bio || 'Chưa có đoạn giới thiệu làng nghề.'}
              </p>
              <div className="flex flex-wrap gap-x-5 gap-y-1 pt-2 border-t border-border-warm/70 text-[11px] text-ink-muted">
                <span>
                  Ấn triện:{' '}
                  <strong className="text-ink">{detailProvider.stamp_title || '—'}</strong>
                </span>
                <span>
                  Điểm cộng đồng:{' '}
                  <strong className="font-mono tabular-nums text-ink">
                    {detailProvider.community_score ?? 0}
                  </strong>
                </span>
                <span>
                  Điểm trải nghiệm:{' '}
                  <strong className="font-mono tabular-nums text-ink">
                    {detailProvider.experience_score ?? 0}
                  </strong>
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
              <FormField label="Chiết khấu áp dụng (%)" htmlFor="modal-provider-commission">
                <input
                  id="modal-provider-commission"
                  type="number"
                  min={0}
                  max={50}
                  step={1}
                  value={commissionInputs[detailProvider.id] ?? String(detailProvider.commission_rate ?? 0)}
                  onChange={(e) =>
                    setCommissionInputs((prev) => ({
                      ...prev,
                      [detailProvider.id]: e.target.value,
                    }))
                  }
                  className="w-full h-10 px-3 rounded-xl bg-canvas border border-border font-mono font-bold text-ink tabular-nums"
                />
              </FormField>

              <FormField
                label="Ghi chú thẩm định / lý do từ chối"
                htmlFor="modal-provider-notes"
                className="sm:col-span-2"
              >
                <input
                  id="modal-provider-notes"
                  type="text"
                  value={notesInputs[detailProvider.id] || ''}
                  onChange={(e) =>
                    setNotesInputs((prev) => ({
                      ...prev,
                      [detailProvider.id]: e.target.value,
                    }))
                  }
                  placeholder="Bắt buộc nhập khi từ chối hồ sơ..."
                  className="w-full h-10 px-3 rounded-xl bg-canvas border border-border text-ink placeholder:text-ink-muted"
                />
              </FormField>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
