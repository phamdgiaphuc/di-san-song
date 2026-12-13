import React from 'react';

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

// Fixed semantic mapping: green = good, amber = in-between/waiting, red = failed, blue = in progress, grey = neutral.
const TONE: Record<Tone, { pill: string; dot: string }> = {
  success: { pill: 'bg-[#E6F1E7] text-[#25613A]', dot: 'bg-[#2F8A4F]' },
  warning: { pill: 'bg-[#FBEFD5] text-[#8A5A0B]', dot: 'bg-[#D98E1B]' },
  danger: { pill: 'bg-[#FBE4E1] text-[#9B2C20]', dot: 'bg-[#D64B3C]' },
  info: { pill: 'bg-[#E3EDF7] text-[#1F4E79]', dot: 'bg-[#3B82C4]' },
  neutral: { pill: 'bg-[#EFE9DF] text-[#5F5247]', dot: 'bg-[#9A8B7B]' },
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
  refund_pending: ['warning', 'Chờ hoàn tiền'],
  // refunds / moderation
  approved: ['success', 'Đã duyệt'],
  rejected: ['danger', 'Từ chối'],
  processed: ['success', 'Đã xử lý'],
  failed: ['danger', 'Thất bại'],
  // tours
  published: ['success', 'Đang mở'],
  draft: ['neutral', 'Bản nháp'],
  pending_review: ['warning', 'Chờ duyệt'],
  archived: ['neutral', 'Lưu trữ'],
  // users / providers
  active: ['success', 'Hoạt động'],
  locked: ['danger', 'Đã khóa'],
  suspended: ['danger', 'Tạm khóa'],
};

/** Soft status pill: always dot + text (never colour alone). Raw code stays in the tooltip. */
export function StatusPill({ status, label }: { status: string; label?: string }) {
  const [tone, text] = STATUS[status] ?? (['neutral', status] as [Tone, string]);
  const t = TONE[tone];
  return (
    <span
      title={status}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold whitespace-nowrap ${t.pill}`}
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
    <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0">
        {eyebrow && (
          <p className="text-[11px] font-semibold tracking-[0.14em] text-[#AD421E] uppercase">
            {eyebrow}
          </p>
        )}
        <h2 className="mt-1 font-display font-bold text-2xl text-[#2C221A]">{title}</h2>
        {description && (
          <p className="mt-1 text-sm text-[#6C5E52] max-w-2xl">{description}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}

export function EmptyState({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-dashed border-[#DDD1BE] bg-[#FFFDF8] px-6 py-12 text-center">
      <p className="font-display font-semibold text-lg text-[#2C221A]">{title}</p>
      {hint && <p className="mt-1 text-sm text-[#6C5E52]">{hint}</p>}
    </div>
  );
}
