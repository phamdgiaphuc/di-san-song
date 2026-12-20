import React, { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Moon, Sun, X } from 'lucide-react';

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE: Record<Tone, { pill: string; dot: string }> = {
  success: {
    pill: 'bg-success-soft text-success border border-success-border/70',
    dot: 'bg-success',
  },
  warning: {
    pill: 'bg-warning-soft text-warning-strong border border-warning-border/70',
    dot: 'bg-warning-strong',
  },
  danger: {
    pill: 'bg-danger-soft text-danger border border-danger-border/70',
    dot: 'bg-danger-strong',
  },
  info: {
    pill: 'bg-info-soft text-info border border-info-border/70',
    dot: 'bg-info',
  },
  neutral: {
    pill: 'bg-neutral-soft text-neutral border border-border-warm',
    dot: 'bg-neutral',
  },
};

const STATUS: Record<string, [Tone, string]> = {
  // bookings
  pending: ['warning', 'Chờ xử lý'],
  confirmed: ['success', 'Đã xác nhận'],
  checked_in: ['info', 'Đã check-in'],
  completed: ['success', 'Hoàn tất'],
  cancelled: ['neutral', 'Đã hủy'],
  expired: ['neutral', 'Hết hạn'],
  no_show: ['danger', 'Vắng mặt'],
  refunded: ['neutral', 'Đã hoàn tiền'],
  // payments
  paid: ['success', 'Đã thanh toán'],
  unpaid: ['neutral', 'Chưa thanh toán'],
  non_refundable: ['warning', 'Không hoàn tiền (0%)'],
  refund_pending: ['warning', 'Chờ hoàn tiền'],
  partially_refunded: ['info', 'Hoàn một phần'],
  refund_failed: ['danger', 'Hoàn tiền thất bại'],
  refund_rejected: ['danger', 'Từ chối hoàn tiền'],
  // refunds / moderation
  approved: ['success', 'Đã duyệt'],
  rejected: ['danger', 'Từ chối'],
  processing: ['info', 'Đang xử lý cổng TT'],
  processed: ['success', 'Đã xử lý'],
  done: ['success', 'Đã hoàn tất'],
  failed: ['danger', 'Thất bại'],
  // tours
  published: ['success', 'Đang phát hành'],
  draft: ['neutral', 'Bản nháp'],
  pending_review: ['warning', 'Chờ duyệt'],
  archived: ['neutral', 'Lưu trữ'],
  // users / providers
  active: ['success', 'Hoạt động'],
  locked: ['danger', 'Đã khóa'],
  deleted: ['danger', 'Đã xóa'],
  suspended: ['danger', 'Tạm đình chỉ'],
};

export function StatusPill({ status, label }: { status: string; label?: string }) {
  const [tone, text] = STATUS[status] ?? (['neutral', status] as [Tone, string]);
  const t = TONE[tone];
  return (
    <span
      title={status}
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${t.pill}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${t.dot}`} aria-hidden="true" />
      {label ?? text}
    </span>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-border-warm bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)] flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-[11px] font-bold tracking-[0.14em] text-accent uppercase">
            {eyebrow}
          </p>
        )}
        <h2 className="mt-1 font-display font-bold text-2xl text-ink">{title}</h2>
        {description && (
          <p className="mt-1 text-xs sm:text-sm text-ink-muted max-w-2xl leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>}
    </div>
  );
}

export function AlertNotice({
  ok,
  text,
  onClose,
}: {
  ok: boolean;
  text: string;
  onClose?: () => void;
}) {
  return (
    <div
      role="status"
      className={`px-4 py-3 rounded-xl text-xs font-medium border flex items-center justify-between gap-3 ${
        ok
          ? 'bg-success-soft border-success-border text-success-strong'
          : 'bg-danger-soft border-danger-border text-danger'
      }`}
    >
      <span className="inline-flex items-center gap-2">
        {ok ? (
          <CheckCircle2 className="w-4 h-4 shrink-0" />
        ) : (
          <AlertCircle className="w-4 h-4 shrink-0" />
        )}
        <span>{text}</span>
      </span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thông báo"
          className="p-1 opacity-70 hover:opacity-100 cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}

export function AdminThemeToggle() {
  const [dark, setDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.dataset.theme === 'dark';
  });

  useEffect(() => {
    setDark(document.documentElement.dataset.theme === 'dark');
  }, []);

  const toggle = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('dss_admin_theme', next);
    } catch {
      // ignore
    }
    setDark(!dark);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
      title={dark ? 'Giao diện Sáng (Giấy Dó)' : 'Giao diện Tối (Sơn Mài)'}
      className="w-10 h-10 rounded-xl border border-border bg-surface hover:border-accent text-ink-muted hover:text-ink inline-flex items-center justify-center transition-colors cursor-pointer"
    >
      {dark ? (
        <Sun className="w-4 h-4 text-gold" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4 text-accent" aria-hidden="true" />
      )}
    </button>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center">
      <p className="font-display font-semibold text-lg text-ink">{title}</p>
      {hint && <p className="mt-1 text-xs sm:text-sm text-ink-muted">{hint}</p>}
    </div>
  );
}
