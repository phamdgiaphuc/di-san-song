import React, { useEffect, useState } from 'react';
import { ArrowLeft, CheckCircle2, Clock, Lock, ShieldCheck, XCircle } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { formatVND } from '../utils/business';
import { useTripleClick } from '../utils/useTripleClick';
import { QrCodeSvg } from '../components/QrCodeSvg';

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
          const isNotFound =
            err &&
            typeof err === 'object' &&
            'status' in err &&
            (err as { status: number }).status === 404;
          setError(
            isNotFound
              ? 'Cổng thanh toán giả lập chỉ bật ở môi trường phát triển (APP_ENV=dev). Trên Staging/Production, vui lòng chuyển khoản và chờ hệ thống hoặc Super Admin đối soát.'
              : err instanceof Error
                ? err.message
                : 'Không tải được thông tin giao dịch.'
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
        setResultMsg(
          'Webhook HMAC-SHA256 hợp lệ đã xác nhận thanh toán và phát hành vé QR Check-in ES256.'
        );
      } else if (res.outcome === 'late_payment') {
        setResultMsg(
          'Thanh toán đến sau khi hết hạn giữ chỗ 15 phút: đơn giữ trạng thái expired và hệ thống tự động tạo lệnh hoàn tiền (late_payment) chờ Super Admin phê duyệt.'
        );
      } else {
        setResultMsg(`Cổng thanh toán đã ghi nhận trạng thái: ${res.outcome}.`);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể xử lý callback webhook.');
    } finally {
      setBusy(false);
    }
  };

  const qrTripleClick = useTripleClick(() => {
    if (!busy && !resultMsg) {
      void triggerOutcome('PAID', false);
    }
  });

  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 py-10 sm:py-12">
      <button
        type="button"
        onClick={() => onNavigate('/journey')}
        className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-accent mb-4 cursor-pointer"
      >
        <ArrowLeft className="w-3.5 h-3.5" />
        <span>Quay lại Hành trình</span>
      </button>

      <div className="rounded-3xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-lift)]">
        {/* Lacquer Security Header */}
        <div className="bg-night text-white px-6 py-5 flex items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-bold tracking-[0.14em] uppercase text-night-accent">
              <ShieldCheck className="w-4 h-4" />
              <span>VietQR Payment Sandbox · Dev Only</span>
            </div>
            <h1 className="mt-1 font-display font-bold text-xl sm:text-2xl text-white">
              Cổng xác thực giao dịch
            </h1>
          </div>
          <span className="px-2.5 py-1 rounded-lg bg-white/10 border border-white/15 font-mono text-[11px] text-[#F0C66F] inline-flex items-center gap-1">
            <Lock className="w-3 h-3" />
            HMAC-SHA256
          </span>
        </div>

        <div className="p-6 sm:p-7">
          <p className="text-xs text-ink-muted leading-relaxed">
            Mô phỏng callback webhook ký số từ server thanh toán (`MOCK_GATEWAY_SECRET`), tuyệt đối
            không lộ khóa bí mật xuống trình duyệt khách hàng.
          </p>

          {loading ? (
            <div className="mt-6 space-y-3">
              <div className="h-36 rounded-2xl bg-surface-muted animate-pulse" />
              <div className="h-11 rounded-xl bg-surface-muted animate-pulse" />
            </div>
          ) : error ? (
            <div
              role="alert"
              className="mt-6 text-xs sm:text-sm text-danger bg-danger-soft border border-danger-border p-4 rounded-2xl"
            >
              {error}
            </div>
          ) : info ? (
            <div className="mt-5 space-y-5">
              {/* Receipt & Simulated QR */}
              <div className="rounded-2xl bg-canvas border border-border-warm p-4 flex flex-col sm:flex-row items-center gap-4">
                <div className="select-none" {...qrTripleClick}>
                  <QrCodeSvg
                    value={`VIETQR:${info.order_ref}:${info.amount}`}
                    size={108}
                  />
                </div>
                <div className="flex-1 w-full space-y-2 text-xs">
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-muted">Mã giao dịch</span>
                    <span className="font-mono font-semibold text-ink">{info.order_ref}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-muted">Mã đơn đặt chỗ</span>
                    <span className="font-mono font-bold text-ink">{info.booking_code}</span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-muted">Trạng thái hiện tại</span>
                    <span className="px-2 py-0.5 rounded-full bg-surface-muted font-mono font-semibold text-ink">
                      {info.booking_status}
                    </span>
                  </div>
                  <div className="pt-2 border-t border-dashed border-border flex justify-between items-baseline">
                    <span className="font-semibold text-ink">Số tiền thanh toán</span>
                    <span className="font-mono font-bold text-lg text-accent">
                      {formatVND(info.amount)}
                    </span>
                  </div>
                </div>
              </div>

              {resultMsg ? (
                <div className="rounded-2xl border border-success-border bg-success-soft p-5 text-sm text-success-strong space-y-3.5">
                  <p className="font-medium leading-relaxed">{resultMsg}</p>
                  <button
                    type="button"
                    onClick={() => onNavigate('/journey')}
                    className="w-full h-11 rounded-xl bg-success-strong hover:bg-success-hover text-white text-xs sm:text-sm font-semibold transition-colors cursor-pointer"
                  >
                    Xem vé QR trong Hành trình của tôi →
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => triggerOutcome('PAID', false)}
                    className="w-full h-12 rounded-xl bg-success-strong hover:bg-success-hover disabled:opacity-60 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 shadow-xs cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>Xác nhận Thanh toán thành công (Webhook PAID)</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => triggerOutcome('PAID', true)}
                    className="w-full h-11 rounded-xl border border-warning-border bg-warning-soft hover:brightness-95 disabled:opacity-60 text-warning-strong text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Clock className="w-4 h-4" />
                    <span>Giả lập thanh toán trễ &gt;15 phút (Tự tạo Refund)</span>
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => triggerOutcome('FAILED', false)}
                    className="w-full h-11 rounded-xl border border-danger-border bg-danger-soft hover:brightness-95 disabled:opacity-60 text-danger text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <XCircle className="w-4 h-4" />
                    <span>Giả lập giao dịch thất bại (Webhook FAILED)</span>
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
