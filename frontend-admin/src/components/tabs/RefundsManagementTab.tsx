import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Play,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import {
  AlertNotice,
  Button,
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

type RefundTabId = '' | 'pending' | 'approved' | 'processed' | 'rejected' | 'failed';

const REFUNDS_PAGE_SIZE = 100;

export function RefundsManagementTab() {
  const { confirmAction } = useAdminAuth();
  const [refunds, setRefunds] = useState<any[]>([]);
  const [total, setTotal] = useState<number>(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [tab, setTab] = useState<RefundTabId>('');
  const [search, setSearch] = useState('');
  const [dryRuns, setDryRuns] = useState<Record<string, any>>({});
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Reconcile modal state
  const [reconcileTarget, setReconcileTarget] = useState<any | null>(null);
  const [reconcileOutcome, setReconcileOutcome] = useState<'done' | 'failed'>('done');
  const [gatewayRefInput, setGatewayRefInput] = useState('');
  const [reconcileReason, setReconcileReason] = useState('Đối soát thủ công với cổng thanh toán');

  // Retry modal state
  const [retryTarget, setRetryTarget] = useState<any | null>(null);
  const [retryReason, setRetryReason] = useState('Thử lại sau lỗi cổng thanh toán');

  const loadPage = useCallback(async (offset: number, append: boolean) => {
    if (append) {
      setLoadingMore(true);
    } else {
      setLoadError(null);
    }
    try {
      const qs = new URLSearchParams({
        limit: String(REFUNDS_PAGE_SIZE),
        offset: String(offset),
      });
      const res = await adminFetch(`/api/v1/admin/refunds?${qs.toString()}`);
      const rows: any[] = res.data || [];
      if (append) {
        setRefunds((prev) => {
          const seen = new Set(prev.map((r) => r.id));
          return [...prev, ...rows.filter((r) => !seen.has(r.id))];
        });
      } else {
        setRefunds(rows);
      }
      setTotal(typeof res.total === 'number' ? res.total : rows.length);
      setThreshold(res.large_threshold_vnd ?? null);
    } catch (err) {
      const text = err instanceof Error ? err.message : 'Không tải được danh sách hoàn tiền.';
      if (!append) setLoadError(text);
      else setMsg({ ok: false, text });
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  }, []);

  const load = useCallback(() => loadPage(0, false), [loadPage]);
  const loadMore = useCallback(() => loadPage(refunds.length, true), [loadPage, refunds.length]);

  useEffect(() => {
    load();
  }, [load]);

  const counts = useMemo(() => {
    const c = { all: refunds.length, pending: 0, approved: 0, processed: 0, rejected: 0, failed: 0 };
    for (const r of refunds) {
      if (r.status === 'pending') c.pending++;
      else if (r.status === 'approved') c.approved++;
      else if (r.status === 'done' || r.status === 'processed' || r.status === 'processing') {
        c.processed++;
      } else if (r.status === 'rejected') c.rejected++;
      else if (r.status === 'failed') c.failed++;
    }
    return c;
  }, [refunds]);

  const tabs = useMemo(
    () => [
      { id: '' as RefundTabId, label: 'Tất cả', count: counts.all },
      { id: 'pending' as RefundTabId, label: 'Chờ xác nhận', count: counts.pending },
      { id: 'approved' as RefundTabId, label: 'Đã duyệt', count: counts.approved },
      { id: 'processed' as RefundTabId, label: 'Đã xử lý', count: counts.processed },
      { id: 'rejected' as RefundTabId, label: 'Từ chối', count: counts.rejected },
      ...(counts.failed > 0
        ? [{ id: 'failed' as RefundTabId, label: 'Thất bại', count: counts.failed }]
        : []),
    ],
    [counts]
  );

  const filteredRefunds = useMemo(() => {
    const q = search.trim().toLowerCase();
    return refunds.filter((r) => {
      if (tab === 'processed') {
        if (!(r.status === 'done' || r.status === 'processed' || r.status === 'processing')) {
          return false;
        }
      } else if (tab && r.status !== tab) {
        return false;
      }
      if (!q) return true;
      return (
        String(r.id || '').toLowerCase().includes(q) ||
        String(r.booking_code || '').toLowerCase().includes(q) ||
        String(r.booking_id || '').toLowerCase().includes(q) ||
        String(r.visitor_name || '').toLowerCase().includes(q)
      );
    });
  }, [refunds, tab, search]);

  const handleDryRun = async (refundId: string) => {
    if (busyKey) return;
    setBusyKey(refundId);
    setMsg(null);
    try {
      const res = await adminFetch(`/api/v1/admin/refunds/${refundId}/dry-run`, {
        method: 'POST',
      });
      setDryRuns((prev) => ({ ...prev, [refundId]: res }));
      setMsg({
        ok: true,
        text: `Kiểm tra hoàn tiền hợp lệ: số tiền hoàn ${formatVND(res.amount)}, đã cấp mã xác thực duyệt.`,
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Kiểm tra trước thất bại.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleDecide = async (refund: any, action: 'approve' | 'reject') => {
    if (busyKey) return;
    const dry = dryRuns[refund.id];
    const needsDryRun = Boolean(refund.requires_dry_run ?? refund.requires_dual_approval);
    if (action === 'approve' && needsDryRun && !dry?.preview_token) {
      setMsg({
        ok: false,
        text: 'Hoàn tiền vượt ngưỡng bắt buộc bấm "Kiểm tra trước" để cấp mã xác thực trước khi phê duyệt.',
      });
      return;
    }
    if (
      !(await confirmAction(
        `${action === 'approve' ? 'Ký phê duyệt' : 'Từ chối'} hoàn tiền ${formatVND(refund.amount)}`
      ))
    ) {
      return;
    }
    setBusyKey(refund.id);
    setMsg(null);
    try {
      const res = await adminFetch(`/api/v1/admin/refunds/${refund.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          action,
          preview_token: dry?.preview_token || null,
          notes: action === 'reject' ? 'Từ chối bởi Super Admin' : 'Phê duyệt hoàn tiền',
        }),
      });
      const updated = res.refund;
      notifyQueueUpdated();
      setMsg({
        ok: true,
        text: `Đã cập nhật yêu cầu hoàn tiền sang trạng thái: ${updated.status}.`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleProcessApproved = async () => {
    if (busyKey) return;
    if (!(await confirmAction('Thực thi giải ngân các lệnh hoàn tiền đã duyệt (approved)'))) return;
    setBusyKey('process-approved');
    setMsg(null);
    try {
      const res = await adminFetch('/api/v1/admin/refunds/process-approved', {
        method: 'POST',
      });
      notifyQueueUpdated();
      setMsg({
        ok: true,
        text: res.skipped
          ? 'Tiến trình giải ngân đang chạy ở phiên khác, vui lòng thử lại sau.'
          : `Đã xử lý ${res.processed} yêu cầu hoàn tiền qua cổng thanh toán.`,
      });
      await load();
    } catch (err) {
      setMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Thực thi giải ngân thất bại.',
      });
    } finally {
      setBusyKey(null);
    }
  };

  const openReconcileModal = (refund: any, outcome: 'done' | 'failed') => {
    setReconcileTarget(refund);
    setReconcileOutcome(outcome);
    setGatewayRefInput('');
    setReconcileReason('Đối soát thủ công với cổng thanh toán');
  };

  const handleSubmitReconcile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reconcileTarget || busyKey) return;
    const gatewayId = reconcileOutcome === 'done' ? gatewayRefInput.trim() : undefined;
    if (reconcileOutcome === 'done' && !gatewayId) {
      setMsg({
        ok: false,
        text: 'Vui lòng nhập mã giao dịch hoàn tiền từ cổng thanh toán.',
      });
      return;
    }
    if (!(await confirmAction(`Đối soát hoàn tiền (${reconcileOutcome})`))) return;
    setBusyKey(reconcileTarget.id);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/refunds/${reconcileTarget.id}/reconcile`, {
        method: 'POST',
        body: JSON.stringify({
          outcome: reconcileOutcome,
          gateway_refund_id: gatewayId,
          reason: reconcileReason.trim() || 'Đối soát thủ công với cổng thanh toán',
        }),
      });
      notifyQueueUpdated();
      setReconcileTarget(null);
      setGatewayRefInput('');
      setMsg({ ok: true, text: `Đã đối soát lệnh hoàn tiền: ${reconcileOutcome}.` });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Đối soát thất bại.' });
    } finally {
      setBusyKey(null);
    }
  };

  const openRetryModal = (refund: any) => {
    setRetryTarget(refund);
    setRetryReason('Thử lại sau lỗi cổng thanh toán');
  };

  const handleSubmitRetry = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!retryTarget || busyKey) return;
    if (!(await confirmAction('Đưa lệnh hoàn tiền thất bại về pending để duyệt lại'))) return;
    setBusyKey(retryTarget.id);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/refunds/${retryTarget.id}/retry`, {
        method: 'POST',
        body: JSON.stringify({
          reason: retryReason.trim() || 'Thử lại sau lỗi cổng thanh toán',
        }),
      });
      notifyQueueUpdated();
      setRetryTarget(null);
      setMsg({ ok: true, text: 'Đã đưa yêu cầu hoàn tiền về trạng thái pending.' });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thử lại hoàn tiền thất bại.' });
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Kiểm soát ngân quỹ · Phê duyệt hoàn tiền"
        title="Hoàn tiền"
        description={
          threshold !== null
            ? `Ngưỡng hoàn tiền lớn hiện tại: ${formatVND(threshold)} — vượt ngưỡng bắt buộc kiểm tra đối soát trước khi quản trị viên phê duyệt.`
            : 'Chế độ an toàn nghiêm ngặt: Mọi khoản hoàn tiền đều bắt buộc kiểm tra đối soát trước khi quản trị viên phê duyệt.'
        }
        actions={
          <Button
            variant="moss"
            size="sm"
            loading={busyKey === 'process-approved'}
            disabled={busyKey === 'process-approved'}
            leftIcon={
              busyKey !== 'process-approved' ? <Play className="w-3.5 h-3.5" aria-hidden="true" /> : undefined
            }
            onClick={handleProcessApproved}
          >
            Xử lý lệnh đã duyệt{counts.approved > 0 ? ` (${counts.approved})` : ''}
          </Button>
        }
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {/* Status Filter Tabs + Search Toolbar */}
      <div className="rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-soft)]">
        <div className="flex flex-col xl:flex-row xl:items-center gap-3">
          <div className="min-w-0 flex-1">
            <FilterTabs
              items={tabs}
              value={tab}
              onChange={setTab}
              variant="crimson"
              ariaLabel="Lọc yêu cầu hoàn tiền theo trạng thái"
            />
          </div>
          <div className="relative w-full xl:w-72 shrink-0">
            <Search
              className="w-4 h-4 text-ink-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã đơn, khách hàng, mã hoàn tiền..."
              aria-label="Tìm kiếm yêu cầu hoàn tiền theo mã đơn, khách hàng hoặc mã hoàn tiền"
              className="w-full h-10 pl-9 pr-9 rounded-xl bg-canvas border border-border text-xs sm:text-sm text-ink placeholder:text-ink-muted focus:bg-surface"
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
        </div>
      </div>

      {loading ? (
        <div className="space-y-3" role="status" aria-label="Đang tải danh sách hoàn tiền">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-28" />
          ))}
        </div>
      ) : loadError ? (
        <ErrorState
          title="Không thể tải danh sách hoàn tiền"
          message={loadError}
          onRetry={load}
        />
      ) : filteredRefunds.length === 0 ? (
        <EmptyState
          title={
            refunds.length === 0
              ? 'Chưa có yêu cầu hoàn tiền nào'
              : search.trim()
                ? 'Không có yêu cầu hoàn tiền phù hợp từ khóa'
                : 'Không có yêu cầu hoàn tiền ở trạng thái này'
          }
          hint={
            refunds.length === 0
              ? 'Đơn khách hủy dưới 24 giờ (0% hoàn tiền) không tạo yêu cầu hoàn tiền. Các đơn hủy trước ≥24 giờ, hủy do xóa/lưu trữ tour hoặc thanh toán trễ (>15 phút) sẽ xuất hiện tại đây.'
              : 'Thử chuyển sang tab trạng thái khác hoặc xóa từ khóa tìm kiếm để xem các lệnh hoàn tiền còn lại.'
          }
        />
      ) : (
        <div className="space-y-3.5">
          {filteredRefunds.map((r) => {
            const dry = dryRuns[r.id];
            const needsDryRun = Boolean(r.requires_dry_run ?? r.requires_dual_approval);
            const isLargeByThreshold =
              threshold !== null && Number(r.amount || 0) >= Number(threshold);
            return (
              <div
                key={r.id}
                className="rounded-2xl border border-border bg-surface p-5 space-y-3.5 shadow-[var(--shadow-soft)] transition-colors hover:border-border-strong/80"
              >
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
                  {/* Left: Amount, Booking Code, Customer, Reason, Warning */}
                  <div className="flex flex-col sm:flex-row sm:items-center gap-4 min-w-0">
                    <div className="sm:min-w-[148px] shrink-0">
                      <p className="font-mono font-bold text-xl sm:text-2xl text-ink tabular-nums leading-tight">
                        {formatVND(r.amount)}
                      </p>
                      <span className="mt-1 inline-flex px-2 py-0.5 rounded-md bg-surface-muted font-mono text-[11px] font-bold text-ink-body">
                        {r.booking_code || r.booking_id}
                      </span>
                    </div>

                    <div className="space-y-1.5 min-w-0 sm:border-l sm:border-border sm:pl-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <StatusPill status={r.status} />
                        <span className="px-2.5 py-0.5 rounded-full bg-accent-soft text-accent border border-accent-border/70 text-[11px] font-semibold">
                          Lý do: {r.reason}
                        </span>
                        {(needsDryRun || isLargeByThreshold) && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-warning-soft border border-warning-border text-warning-strong text-[11px] font-bold">
                            <ShieldAlert className="w-3 h-3 shrink-0" aria-hidden="true" />
                            {needsDryRun ? 'Cần kiểm tra trước' : 'Hoàn tiền lớn'}
                          </span>
                        )}
                        {dry && (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-success-soft border border-success-border text-success-strong text-[11px] font-bold">
                            <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                            Đã kiểm tra hợp lệ
                          </span>
                        )}
                      </div>

                      <p className="text-xs sm:text-sm text-ink-body">
                        Khách hàng: <strong className="text-ink">{r.visitor_name}</strong>
                      </p>
                      {r.notes && <p className="text-xs text-ink-muted">{r.notes}</p>}
                    </div>
                  </div>

                  {/* Right: Action Buttons (ref-2.png: Reject crimson/outline + Approve moss) */}
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {r.status === 'pending' && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          disabled={busyKey === r.id}
                          loading={busyKey === r.id}
                          onClick={() => handleDryRun(r.id)}
                          className={
                            dry
                              ? '!border-success-border !bg-success-soft !text-success-strong'
                              : ''
                          }
                          leftIcon={
                            dry ? (
                              <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                            ) : undefined
                          }
                        >
                          {dry ? 'Đã kiểm tra' : 'Kiểm tra trước'}
                        </Button>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busyKey === r.id}
                          leftIcon={<XCircle className="w-3.5 h-3.5" aria-hidden="true" />}
                          onClick={() => handleDecide(r, 'reject')}
                        >
                          Từ chối
                        </Button>
                        <Button
                          variant="moss"
                          size="sm"
                          disabled={busyKey === r.id}
                          leftIcon={<CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />}
                          onClick={() => handleDecide(r, 'approve')}
                        >
                          Duyệt
                        </Button>
                      </>
                    )}

                    {r.status === 'processing' && (
                      <>
                        <Button
                          variant="danger"
                          size="sm"
                          disabled={busyKey === r.id}
                          onClick={() => openReconcileModal(r, 'failed')}
                        >
                          Đối soát: Thất bại
                        </Button>
                        <Button
                          variant="moss"
                          size="sm"
                          disabled={busyKey === r.id}
                          onClick={() => openReconcileModal(r, 'done')}
                        >
                          Đối soát: Thành công
                        </Button>
                      </>
                    )}

                    {r.status === 'failed' && (
                      <Button
                        variant="crimson"
                        size="sm"
                        disabled={busyKey === r.id}
                        leftIcon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
                        onClick={() => openRetryModal(r)}
                      >
                        Đưa lại về Chờ duyệt
                      </Button>
                    )}
                  </div>
                </div>

                {/* Pre-verification Banner */}
                {dry && (
                  <div className="rounded-xl bg-success-soft/75 border border-success-border p-3 space-y-2.5 text-xs text-success-strong">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-surface/85 border border-success-border font-bold">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                        Kiểm tra hoàn tiền hợp lệ
                      </span>
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-surface/85 border border-success-border font-semibold">
                        <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />
                        {dry.preview_token ? 'Đã cấp mã xác thực duyệt' : 'Sẵn sàng xem trước'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <div className="rounded-lg bg-surface/85 border border-success-border/70 px-3 py-2">
                        <span className="block text-[10px] font-sans font-bold uppercase tracking-wider text-success-strong/80">
                          Đã thu
                        </span>
                        <span className="font-mono font-bold tabular-nums">
                          {formatVND(dry.captured_amount)}
                        </span>
                      </div>
                      <div className="rounded-lg bg-surface/85 border border-success-border/70 px-3 py-2">
                        <span className="block text-[10px] font-sans font-bold uppercase tracking-wider text-success-strong/80">
                          Còn khả hoàn
                        </span>
                        <span className="font-mono font-bold tabular-nums">
                          {formatVND(dry.refundable_remaining)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      {!loading && !loadError && (
        <LoadMoreFooter
          loaded={refunds.length}
          total={total}
          loadingMore={loadingMore}
          onLoadMore={() => void loadMore()}
          itemLabel="lệnh hoàn tiền"
        />
      )}

      {/* Reconcile Modal */}
      <Modal
        open={Boolean(reconcileTarget)}
        onClose={() => {
          if (!busyKey) setReconcileTarget(null);
        }}
        title="Đối soát lệnh hoàn tiền"
        description={
          reconcileTarget
            ? `Đơn ${reconcileTarget.booking_code || reconcileTarget.booking_id} · Số tiền ${formatVND(
                reconcileTarget.amount
              )}`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={Boolean(busyKey)}
              onClick={() => setReconcileTarget(null)}
            >
              Đóng
            </Button>
            <Button
              type="submit"
              form="reconcile-refund-form"
              variant={reconcileOutcome === 'done' ? 'moss' : 'danger'}
              size="sm"
              loading={Boolean(reconcileTarget && busyKey === reconcileTarget.id)}
            >
              {reconcileOutcome === 'done' ? 'Xác nhận hoàn tất' : 'Xác nhận thất bại'}
            </Button>
          </>
        }
      >
        {reconcileTarget && (
          <form id="reconcile-refund-form" onSubmit={handleSubmitReconcile} className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setReconcileOutcome('done')}
                className={`px-3 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                  reconcileOutcome === 'done'
                    ? 'bg-moss-soft border-moss text-moss'
                    : 'bg-canvas border-border text-ink-muted hover:text-ink'
                }`}
              >
                Thành công (done)
              </button>
              <button
                type="button"
                onClick={() => setReconcileOutcome('failed')}
                className={`px-3 py-2.5 rounded-xl border text-xs font-semibold cursor-pointer transition-colors ${
                  reconcileOutcome === 'failed'
                    ? 'bg-danger-soft border-danger-border text-danger'
                    : 'bg-canvas border-border text-ink-muted hover:text-ink'
                }`}
              >
                Thất bại (failed)
              </button>
            </div>

            {reconcileOutcome === 'done' && (
              <FormField
                label="Mã giao dịch cổng thanh toán (gateway_refund_id)"
                htmlFor="reconcile-gateway-id"
                required
                hint="Bắt buộc nhập mã đối soát từ cổng thanh toán khi đánh dấu hoàn tất."
              >
                <input
                  id="reconcile-gateway-id"
                  type="text"
                  required
                  value={gatewayRefInput}
                  onChange={(e) => setGatewayRefInput(e.target.value)}
                  placeholder="VD: GW-REF-001"
                  className="w-full h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-xs sm:text-sm text-ink focus:bg-surface"
                />
              </FormField>
            )}

            <FormField label="Lý do / Ghi chú đối soát" htmlFor="reconcile-reason">
              <textarea
                id="reconcile-reason"
                rows={2}
                value={reconcileReason}
                onChange={(e) => setReconcileReason(e.target.value)}
                className="w-full p-3 rounded-xl bg-canvas border border-border text-xs sm:text-sm text-ink focus:bg-surface"
              />
            </FormField>
          </form>
        )}
      </Modal>

      {/* Retry Modal */}
      <Modal
        open={Boolean(retryTarget)}
        onClose={() => {
          if (!busyKey) setRetryTarget(null);
        }}
        title="Thử lại lệnh hoàn tiền thất bại"
        description={
          retryTarget
            ? `Đưa yêu cầu hoàn tiền ${formatVND(retryTarget.amount)} (${
                retryTarget.booking_code || retryTarget.booking_id
              }) về trạng thái chờ duyệt để kiểm tra lại.`
            : undefined
        }
        footer={
          <>
            <Button
              variant="outline"
              size="sm"
              disabled={Boolean(busyKey)}
              onClick={() => setRetryTarget(null)}
            >
              Hủy bỏ
            </Button>
            <Button
              type="submit"
              form="retry-refund-form"
              variant="crimson"
              size="sm"
              loading={Boolean(retryTarget && busyKey === retryTarget.id)}
              leftIcon={<RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />}
            >
              Đưa lại về Pending
            </Button>
          </>
        }
      >
        {retryTarget && (
          <form id="retry-refund-form" onSubmit={handleSubmitRetry} className="space-y-4">
            <FormField
              label="Lý do thử lại"
              htmlFor="retry-reason"
              hint="Nội dung này sẽ được ghi nhận vào nhật ký Audit Log."
            >
              <textarea
                id="retry-reason"
                rows={3}
                value={retryReason}
                onChange={(e) => setRetryReason(e.target.value)}
                className="w-full p-3 rounded-xl bg-canvas border border-border text-xs sm:text-sm text-ink focus:bg-surface"
              />
            </FormField>
          </form>
        )}
      </Modal>
    </div>
  );
}
