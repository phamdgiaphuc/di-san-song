import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Play, RotateCcw, ShieldAlert, XCircle } from 'lucide-react';
import { adminFetch, formatVND } from '../../api/adminApi';
import { useAdminAuth } from '../../context/AdminAuthContext';
import { StatusPill } from '../ui';

export function RefundsManagementTab() {
  const { adminUser, requestMfaCode } = useAdminAuth();
  const [refunds, setRefunds] = useState<any[]>([]);
  const [threshold, setThreshold] = useState<number | null>(null);
  const [dryRuns, setDryRuns] = useState<Record<string, any>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await adminFetch('/api/v1/admin/refunds');
    setRefunds(res.data || []);
    setThreshold(res.large_threshold_vnd ?? null);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleDryRun = async (refundId: string) => {
    setMsg(null);
    try {
      const res = await adminFetch(`/api/v1/admin/refunds/${refundId}/dry-run`, {
        method: 'POST',
      });
      setDryRuns((prev) => ({ ...prev, [refundId]: res }));
      setMsg({
        ok: true,
        text: `Dry-run thành công: số tiền hoàn ${formatVND(res.amount)}, yêu cầu ${res.required_approvals} chữ ký Super Admin.`,
      });
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Dry-run thất bại.' });
    }
  };

  const handleDecide = async (refund: any, action: 'approve' | 'reject') => {
    const dry = dryRuns[refund.id];
    if (action === 'approve' && refund.requires_dual_approval && !dry?.preview_token) {
      setMsg({
        ok: false,
        text: 'Hoàn tiền lớn yêu cầu bấm "Chạy thử (Dry-run)" trước khi phê duyệt.',
      });
      return;
    }
    const mfa = await requestMfaCode(
      `${action === 'approve' ? 'Phê duyệt' : 'Từ chối'} hoàn tiền ${formatVND(refund.amount)}`
    );
    if (!mfa) return;
    setMsg(null);
    try {
      const res = await adminFetch(`/api/v1/admin/refunds/${refund.id}`, {
        method: 'PATCH',
        mfaToken: mfa,
        body: JSON.stringify({
          action,
          preview_token: dry?.preview_token || null,
          notes: action === 'reject' ? 'Từ chối bởi Super Admin' : 'Phê duyệt hoàn tiền',
        }),
      });
      const updated = res.refund;
      setMsg({
        ok: true,
        text:
          updated.status === 'pending' && updated.approvals_recorded === 1
            ? 'Đã ghi nhận chữ ký duyệt 1/2. Vui lòng đăng nhập Super Admin 2 (superadmin2@disansong.vn) để duyệt bước 2/2.'
            : `Đã cập nhật hoàn tiền sang trạng thái: ${updated.status}.`,
      });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Thao tác thất bại.' });
    }
  };

  const handleProcessApproved = async () => {
    const mfa = await requestMfaCode('Thực thi các hoàn tiền đã duyệt (approved -> done)');
    if (!mfa) return;
    const res = await adminFetch('/api/v1/admin/refunds/process-approved', {
      method: 'POST',
      mfaToken: mfa,
    });
    setMsg({ ok: true, text: `Đã xử lý ${res.processed} yêu cầu hoàn tiền qua cổng thanh toán.` });
    await load();
  };

  const handleReconcile = async (refundId: string, outcome: 'done' | 'failed') => {
    const gatewayId = outcome === 'done' ? window.prompt('Mã giao dịch hoàn tiền từ cổng thanh toán:')?.trim() : undefined;
    if (outcome === 'done' && !gatewayId) return;
    const mfa = await requestMfaCode(`Đối soát hoàn tiền (${outcome})`);
    if (!mfa) return;
    setMsg(null);
    try {
      await adminFetch(`/api/v1/admin/refunds/${refundId}/reconcile`, {
        method: 'POST',
        mfaToken: mfa,
        body: JSON.stringify({ outcome, gateway_refund_id: gatewayId, reason: 'Đối soát thủ công với cổng thanh toán' }),
      });
      setMsg({ ok: true, text: `Đã đối soát: ${outcome}.` });
      await load();
    } catch (err) {
      setMsg({ ok: false, text: err instanceof Error ? err.message : 'Đối soát thất bại.' });
    }
  };

  const handleRetry = async (refundId: string) => {
    const mfa = await requestMfaCode('Thử lại hoàn tiền thất bại (failed -> pending)');
    if (!mfa) return;
    await adminFetch(`/api/v1/admin/refunds/${refundId}/retry`, {
      method: 'POST',
      mfaToken: mfa,
      body: JSON.stringify({ reason: 'Thử lại sau lỗi cổng thanh toán' }),
    });
    setMsg({ ok: true, text: 'Đã đưa yêu cầu hoàn tiền về trạng thái pending để duyệt lại.' });
    await load();
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-2xl text-[#2C221A]">
            Phê duyệt hoàn tiền
          </h2>
          <p className="text-xs text-[#6C5E52]">
            Ngưỡng hoàn tiền lớn hiện tại:{' '}
            <strong className="font-mono">
              {threshold !== null ? formatVND(threshold) : 'Chưa cấu hình (Fail-closed: mọi đơn cần 2 người)'}
            </strong>
            . Hoàn tiền lớn bắt buộc Dry-run + 2 Super Admin khác nhau duyệt.
          </p>
        </div>
        <button
          type="button"
          onClick={handleProcessApproved}
          className="px-4 py-2 rounded-lg bg-[#2C221A] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Play className="w-3.5 h-3.5" />
          <span>Chạy xử lý lệnh Approved</span>
        </button>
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

      <div className="space-y-4">
        {refunds.map((r) => {
          const dry = dryRuns[r.id];
          const alreadySignedByMe = r.approved_by === adminUser?.id;
          return (
            <div
              key={r.id}
              className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 space-y-3 shadow-[var(--shadow-soft)]"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-[#2C221A]">
                      {r.booking_code || r.booking_id}
                    </span>
                    <StatusPill status={r.status} />
                    <span className="px-2 py-0.5 rounded bg-[#F9EBE4] text-[#AD421E] text-[11px] font-medium">
                      Lý do: {r.reason}
                    </span>
                    {r.requires_dual_approval && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#FEF3C7] text-[#B45309] text-[11px] font-semibold">
                        <ShieldAlert className="w-3 h-3" />
                        Dual-Approval ({r.approvals_recorded}/2)
                      </span>
                    )}
                  </div>
                  <p className="text-sm text-[#2C221A]">
                    Khách: <strong>{r.visitor_name}</strong> · Số tiền hoàn:{' '}
                    <strong className="font-mono text-[#AD421E]">{formatVND(r.amount)}</strong>
                  </p>
                  {r.notes && <p className="text-xs text-[#6C5E52]">{r.notes}</p>}
                </div>

                <div className="flex flex-wrap gap-2">
                  {r.status === 'pending' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleDryRun(r.id)}
                        className="px-3 py-1.5 rounded-lg border border-[#DDD1BE] bg-[#FBF7EE] text-xs font-medium cursor-pointer"
                      >
                        1. Chạy thử (Dry-run)
                      </button>
                      <button
                        type="button"
                        disabled={alreadySignedByMe}
                        onClick={() => handleDecide(r, 'approve')}
                        className="px-3 py-1.5 rounded-lg bg-[#166534] disabled:opacity-50 text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>
                          {alreadySignedByMe ? 'Bạn đã duyệt bước 1/2' : '2. Phê duyệt'}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDecide(r, 'reject')}
                        className="px-3 py-1.5 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        <span>Từ chối</span>
                      </button>
                    </>
                  )}
                  {r.status === 'processing' && (
                    <>
                      <button type="button" onClick={() => handleReconcile(r.id, 'done')} className="px-3 py-1.5 rounded-lg bg-[#166534] text-white text-xs font-medium cursor-pointer">
                        Đối soát: Thành công
                      </button>
                      <button type="button" onClick={() => handleReconcile(r.id, 'failed')} className="px-3 py-1.5 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] text-[#991B1B] text-xs font-medium cursor-pointer">
                        Đối soát: Thất bại
                      </button>
                    </>
                  )}
                  {r.status === 'failed' && (
                    <button
                      type="button"
                      onClick={() => handleRetry(r.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#AD421E] text-white text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Thử lại</span>
                    </button>
                  )}
                </div>
              </div>

              {dry && (
                <div className="rounded-lg bg-[#F7F0E3] p-3 text-xs font-mono text-[#2C221A]">
                  Dry-run Preview: Đã thu {formatVND(dry.captured_amount)} · Còn khả hoàn{' '}
                  {formatVND(dry.refundable_remaining)} · Token đã ký sẵn sàng.
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
