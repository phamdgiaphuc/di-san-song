import React, { useEffect, useState } from 'react';
import { CheckCircle2, Clock, ShieldCheck, XCircle } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { formatVND } from '../utils/business';

export function MockPayPage({
  orderRef,
  onNavigate,
}: {
  orderRef: string;
  onNavigate: (to: string) => void;
}) {
  const { refreshAll } = useApp();
  const [info, setInfo] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [resultMsg, setResultMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await apiFetch(`/api/v1/dev/mock-gateway/${encodeURIComponent(orderRef)}`, {
          skipAuth: true,
        });
        if (active) setInfo(res);
      } catch (err) {
        if (active) {
          const isNotFound = err && typeof err === 'object' && 'status' in err && (err as { status: number }).status === 404;
          setError(
            isNotFound
              ? 'Cổng thanh toán giả lập chỉ hoạt động ở môi trường phát triển (APP_ENV=dev). Trên Staging/Production, vui lòng chuyển khoản và chờ Super Admin xác nhận thanh toán.'
              : err instanceof Error
                ? err.message
                : 'Không tải được giao dịch.'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [orderRef]);

  const triggerOutcome = async (status: 'PAID' | 'FAILED', simulateLate = false) => {
    setBusy(true);
    setError(null);
    try {
      const res = await apiFetch(
        `/api/v1/dev/mock-gateway/${encodeURIComponent(orderRef)}/complete?status=${status}&simulate_late=${simulateLate}`,
        { method: 'POST', skipAuth: true }
      );
      await refreshAll();
      if (res.outcome === 'confirmed') {
        setResultMsg('Webhook thanh toán hợp lệ đã xác nhận đơn và cấp mã QR ES256.');
      } else if (res.outcome === 'late_payment') {
        setResultMsg(
          'Thanh toán đến sau khi hết hạn giữ chỗ: đơn giữ trạng thái expired và hệ thống đã tạo yêu cầu hoàn tiền (late_payment) chờ Super Admin duyệt.'
        );
      } else {
        setResultMsg(`Cổng thanh toán trả về kết quả: ${res.outcome}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xử lý webhook.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 py-12">
      <div className="rounded-2xl border border-border-warm bg-surface p-6 sm:p-8">
        <div className="flex items-center gap-2 text-xs font-semibold tracking-wider uppercase text-accent">
          <ShieldCheck className="w-4 h-4" />
          <span>Cổng thanh toán giả lập (Chỉ dành cho môi trường Dev)</span>
        </div>
        <h1 className="mt-2 font-display font-bold text-2xl text-ink">
          Xác nhận giao dịch VietQR / Gateway
        </h1>
        <p className="mt-2 text-sm text-ink-muted">
          Trang này giả lập callback webhook được ký HMAC-SHA256 từ phía server
          (`MOCK_GATEWAY_SECRET`), không để lộ khóa bí mật ra trình duyệt.
        </p>

        {loading ? (
          <p className="mt-6 text-sm text-ink-muted">Đang tải thông tin giao dịch...</p>
        ) : error ? (
          <p className="mt-6 text-sm text-danger-strong bg-danger-soft p-3 rounded-lg">{error}</p>
        ) : info ? (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl bg-canvas border border-border-warm p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-ink-muted">Mã giao dịch (order_ref)</span>
                <span className="font-mono font-semibold text-ink">{info.order_ref}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">Mã đơn đặt suất</span>
                <span className="font-mono font-semibold text-ink">{info.booking_code}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">Số tiền thanh toán</span>
                <span className="font-mono font-bold text-accent text-base">
                  {formatVND(info.amount)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-ink-muted">Trạng thái đơn hiện tại</span>
                <span className="font-mono text-ink">{info.booking_status}</span>
              </div>
            </div>

            {resultMsg ? (
              <div className="rounded-xl border border-success-border bg-success-soft p-4 text-sm text-success-strong space-y-3">
                <p>{resultMsg}</p>
                <button
                  type="button"
                  onClick={() => onNavigate('/journey')}
                  className="px-4 py-2 rounded-lg bg-success-strong text-white text-xs font-medium cursor-pointer"
                >
                  Xem đơn trong Hành trình của tôi
                </button>
              </div>
            ) : (
              <div className="space-y-2.5 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => triggerOutcome('PAID', false)}
                  className="w-full h-11 rounded-lg bg-success-strong hover:bg-success-hover text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Thanh toán thành công (Webhook PAID)</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => triggerOutcome('PAID', true)}
                  className="w-full h-11 rounded-lg border border-warning-strong bg-warning-soft hover:bg-warning/20 text-warning text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Clock className="w-4 h-4" />
                  <span>Giả lập thanh toán trễ sau 15 phút (Tạo Refund)</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => triggerOutcome('FAILED', false)}
                  className="w-full h-11 rounded-lg border border-danger-border bg-danger-soft hover:bg-danger-border text-danger text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
                >
                  <XCircle className="w-4 h-4" />
                  <span>Giả lập giao dịch thất bại (FAILED)</span>
                </button>
              </div>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}
