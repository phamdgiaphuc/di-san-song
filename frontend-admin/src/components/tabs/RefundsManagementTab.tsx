import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Play, RotateCcw, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { AlertNotice, EmptyState, PageHeader, StatusPill } from '../ui';

export function RefundsManagementTab() {
  const { confirmAction } = useAdminAuth();
  const [refunds, setRefunds] = useState<any[]>([]);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [dryRuns, setDryRuns] = useState<Record<string, any>>({});
  const [reconcilingId, setReconcilingId] = useState<string | null>(null);
  const [gatewayRefInput, setGatewayRefInput] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminFetch('/api/v1/admin/refunds');
      setRefunds(res.data || []);
      setThreshold(res.large_threshold_vnd ?? null);
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Không tải được danh sách hoàn tiền.' });
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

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
        text: `Dry-run HMAC thành công: số tiền hoàn ${formatVND(res.amount)}, đã cấp Preview Token để phê duyệt.`,
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Dry-run thất bại.' });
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
        text: 'Hoàn tiền vượt ngưỡng bắt buộc bấm "1. Chạy thử (Dry-run)" để sinh token trước khi phê duyệt.',
      });
      return;
    }
    if (
      !(await confirmAction(
        `${action === 'approve' ? 'Ký phê duyệt' : 'Từ chối'} hoàn tiền ${formatVND(refund.amount)}`
      ))
    )
      return;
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
      setMsg({
        ok: true,
        text: res.skipped
          ? 'Tiến trình giải ngân đang chạy ở phiên khác, vui lòng thử lại sau.'
          : `Đã xử lý ${res.processed} yêu cầu hoàn tiền qua cổng thanh toán.`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thực thi giải ngân thất bại.' });
    } finally {
      setBusyKey(null);
    }
  };

  const submitReconcile = async (refundId: string, outcome: 'done' | 'failed') => {
    if (busyKey) return;
    const gatewayId = outcome === 'done' ? gatewayRefInput.trim() : undefined;
    if (outcome === 'done' && !gatewayId) {
      setMsg({ ok: false, text: 'Vui lòng nhập mã giao dịch hoàn tiền từ cổng thanh toán.' });
      return;
    }
    if (!(await confirmAction(`Đối soát hoàn tiền (${outcome})`))) return;
    setBusyKey(refundId);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/refunds/${refundId}/reconcile`, {
        method: 'POST',
        body: JSON.stringify({
          outcome,
          gateway_refund_id: gatewayId,
          reason: 'Đối soát thủ công với cổng thanh toán',
        }),
      });
      setReconcilingId(null);
      setGatewayRefInput('');
      setMsg({ ok: true, text: `Đã đối soát lệnh hoàn tiền: ${outcome}.` });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Đối soát thất bại.' });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRetry = async (refundId: string) => {
    if (busyKey) return;
    if (!(await confirmAction('Đưa lệnh hoàn tiền thất bại về pending để duyệt lại'))) return;
    setBusyKey(refundId);
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/refunds/${refundId}/retry`, {
        method: 'POST',
        body: JSON.stringify({ reason: 'Thử lại sau lỗi cổng thanh toán' }),
      });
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
        eyebrow="Kiểm soát ngân quỹ · Dry-run HMAC"
        title="Phê duyệt & Thực thi Hoàn tiền"
        description={
          threshold !== null
            ? `Ngưỡng hoàn tiền lớn hiện tại: ${formatVND(threshold)} — vượt ngưỡng bắt buộc chạy Dry-run HMAC trước khi Super Admin phê duyệt.`
            : 'Chế độ Fail-Closed: Mọi khoản hoàn tiền đều bắt buộc chạy Dry-run HMAC trước khi Super Admin phê duyệt.'
        }
        actions={
          <button
            type="button"
            disabled={busyKey === 'process-approved'}
            onClick={handleProcessApproved}
            className="px-4 min-h-10 py-2 rounded-xl bg-night hover:bg-night-elevated disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 text-[#F0C66F]" />
            <span>Chạy giải ngân lệnh Approved</span>
          </button>
        }
      />

      {msg && <AlertNotice ok={msg.ok} text={msg.text} onClose={() => setMsg(null)} />}

      {refunds.length === 0 ? (
        <EmptyState
          title="Chưa có yêu cầu hoàn tiền nào"
          hint="Đơn khách hủy dưới 24 giờ (0% hoàn tiền) không tạo yêu cầu hoàn tiền. Các đơn hủy trước ≥24 giờ, hủy do xóa/lưu trữ tour hoặc thanh toán trễ (>15 phút) sẽ xuất hiện tại đây."
        />
      ) : (
        <div className="space-y-4">
          {refunds.map((r) => {
            const dry = dryRuns[r.id];
            const needsDryRun = Boolean(r.requires_dry_run ?? r.requires_dual_approval);
            return (
              <div
                key={r.id}
                className="rounded-2xl border border-border-warm bg-surface p-5 space-y-3.5 shadow-[var(--shadow-soft)]"
              >
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2.5 py-0.5 rounded-md bg-surface-muted font-mono text-xs font-bold text-ink">
                        {r.booking_code || r.booking_id}
                      </span>
                      <StatusPill status={r.status} />
                      <span className="px-2.5 py-0.5 rounded-full bg-accent-soft text-accent text-[11px] font-semibold">
                        Lý do: {r.reason}
                      </span>
                      {needsDryRun && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-warning-soft border border-warning-border text-warning-strong text-[11px] font-bold">
                          <ShieldAlert className="w-3 h-3" />
                          Cần Dry-run HMAC
                        </span>
                      )}
                    </div>

                    <p className="text-sm text-ink">
                      Khách hàng: <strong>{r.visitor_name}</strong> · Số tiền hoàn:{' '}
                      <strong className="font-mono text-base text-accent tabular-nums">
                        {formatVND(r.amount)}
                      </strong>
                    </p>
                    {r.notes && <p className="text-xs text-ink-muted">{r.notes}</p>}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {r.status === 'pending' && (
                      <>
                        <button
                          type="button"
                          disabled={busyKey === r.id}
                          onClick={() => handleDryRun(r.id)}
                          className={`px-3 min-h-10 py-1.5 rounded-xl border text-xs font-semibold disabled:opacity-50 cursor-pointer ${
                            dry
                              ? 'border-success-border bg-success-soft text-success-strong'
                              : 'border-border bg-canvas text-ink hover:border-accent'
                          }`}
                        >
                          {dry ? '✓ Đã Dry-run' : '1. Chạy thử (Dry-run)'}
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === r.id}
                          onClick={() => handleDecide(r, 'approve')}
                          className="px-3.5 min-h-10 py-1.5 rounded-xl bg-success-strong hover:bg-success-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>
                            {needsDryRun ? '2. Phê duyệt' : 'Phê duyệt'}
                          </span>
                        </button>
                        <button
                          type="button"
                          disabled={busyKey === r.id}
                          onClick={() => handleDecide(r, 'reject')}
                          className="px-3 min-h-10 py-1.5 rounded-xl border border-danger-border bg-danger-soft disabled:opacity-50 text-danger text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Từ chối</span>
                        </button>
                      </>
                    )}

                    {r.status === 'processing' && (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setReconcilingId(reconcilingId === r.id ? null : r.id);
                            setGatewayRefInput('');
                          }}
                          className="px-3.5 min-h-10 py-1.5 rounded-xl bg-success-strong text-white text-xs font-semibold cursor-pointer"
                        >
                          Đối soát: Thành công
                        </button>
                        <button
                          type="button"
                          onClick={() => submitReconcile(r.id, 'failed')}
                          className="px-3 min-h-10 py-1.5 rounded-xl border border-danger-border bg-danger-soft text-danger text-xs font-semibold cursor-pointer"
                        >
                          Đối soát: Thất bại
                        </button>
                      </>
                    )}

                    {r.status === 'failed' && (
                      <button
                        type="button"
                        onClick={() => handleRetry(r.id)}
                        className="px-3.5 min-h-10 py-1.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Đưa lại về Pending</span>
                      </button>
                    )}
                  </div>
                </div>

                {dry && (
                  <div className="rounded-xl bg-cream border border-border-warm p-3 text-xs font-mono text-ink flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-success shrink-0" />
                    <span>
                      Dry-run HMAC: Đã thu {formatVND(dry.captured_amount)} · Còn khả hoàn{' '}
                      {formatVND(dry.refundable_remaining)} · Preview Token hợp lệ.
                    </span>
                  </div>
                )}

                {/* Accessible Inline Gateway Reconcile Input (Replaces browser window.prompt) */}
                {reconcilingId === r.id && (
                  <div className="rounded-xl bg-canvas border border-border-warm p-3.5 flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                    <input
                      type="text"
                      value={gatewayRefInput}
                      onChange={(e) => setGatewayRefInput(e.target.value)}
                      placeholder="Nhập mã giao dịch hoàn tiền từ cổng thanh toán (VD: GW-REF-001)..."
                      className="flex-1 h-10 px-3 rounded-xl bg-surface border border-border font-mono text-xs text-ink"
                    />
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => submitReconcile(r.id, 'done')}
                        className="px-3.5 h-10 rounded-xl bg-success-strong text-white text-xs font-semibold cursor-pointer"
                      >
                        Xác nhận hoàn tất
                      </button>
                      <button
                        type="button"
                        onClick={() => setReconcilingId(null)}
                        className="px-3 h-10 rounded-xl border border-border text-xs text-ink-muted cursor-pointer"
                      >
                        Đóng
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
