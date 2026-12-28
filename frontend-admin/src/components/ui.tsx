import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
  Info,
  Loader2,
  Moon,
  Sun,
  X,
} from 'lucide-react';
import {
  HorizontalScrollArea,
  ScrollableArea,
  type ScrollFadeTone,
} from './ScrollContainers';

export { HorizontalScrollArea, ScrollableArea, type ScrollFadeTone };

export const ADMIN_THEME_EVENT = 'dss-admin-theme-change';

export function setAdminTheme(next: 'light' | 'dark') {
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    root.dataset.theme = next;
    void window.getComputedStyle(root).opacity;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    });
  }
  try {
    localStorage.setItem('dss_admin_theme', next);
  } catch {
    // ignore storage errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(ADMIN_THEME_EVENT, { detail: next }));
  }
}

type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral';

const TONE: Record<Tone, { pill: string; dot: string }> = {
  success: {
    pill: 'bg-success-soft text-success-strong border border-success-border/80',
    dot: 'bg-success',
  },
  warning: {
    pill: 'bg-warning-soft text-warning-strong border border-warning-border/80',
    dot: 'bg-warning-strong',
  },
  danger: {
    pill: 'bg-danger-soft text-danger border border-danger-border/80',
    dot: 'bg-danger-strong',
  },
  info: {
    pill: 'bg-info-soft text-info border border-info-border/80',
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

/** Signature Vietnamese Lotus line-art logo mark */
export function LotusLogoIcon({ className = 'w-9 h-7' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 36"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M24 5C19.5 11.5 18.8 19.5 24 27C29.2 19.5 28.5 11.5 24 5Z" />
      <path d="M22.5 26.8C16.2 22.8 13.2 15.8 14.5 9.8C18.4 11.4 21.4 16 22.5 26.8Z" />
      <path d="M25.5 26.8C31.8 22.8 34.8 15.8 33.5 9.8C29.6 11.4 26.6 16 25.5 26.8Z" />
      <path d="M20.8 27.4C12.8 26.2 6.8 21.2 5.5 15.6C10.5 15.4 15.8 18.8 20.8 27.4Z" />
      <path d="M27.2 27.4C35.2 26.2 41.2 21.2 42.5 15.6C37.5 15.4 32.2 18.8 27.2 27.4Z" />
      <path d="M10.5 29.8C15 32.2 19.5 32.8 24 32.8C28.5 32.8 33 32.2 37.5 29.8" />
    </svg>
  );
}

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
          <p className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-moss-soft text-moss border border-moss-border/80 text-[10px] font-bold tracking-[0.14em] uppercase">
            {eyebrow}
          </p>
        )}
        <h2 className="mt-2 font-display font-bold text-2xl sm:text-[26px] text-ink leading-tight">
          {title}
        </h2>
        {description && (
          <p className="mt-1 text-xs sm:text-sm text-ink-muted max-w-2xl leading-relaxed">
            {description}
          </p>
        )}
      </div>
      {actions && (
        <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto min-w-0">
          {actions}
        </div>
      )}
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
      role={ok ? 'status' : 'alert'}
      aria-live={ok ? 'polite' : 'assertive'}
      className={`px-4 py-3 rounded-xl text-xs font-medium border flex items-center justify-between gap-3 ${
        ok
          ? 'bg-success-soft border-success-border text-success-strong'
          : 'bg-danger-soft border-danger-border text-danger'
      }`}
    >
      <span className="inline-flex items-center gap-2">
        {ok ? (
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
        ) : (
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
        )}
        <span>{text}</span>
      </span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thông báo"
          className="p-1 opacity-70 hover:opacity-100 cursor-pointer rounded-lg"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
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
    const sync = () => setDark(document.documentElement.dataset.theme === 'dark');
    sync();
    window.addEventListener(ADMIN_THEME_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(ADMIN_THEME_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const toggle = () => {
    setAdminTheme(dark ? 'light' : 'dark');
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={dark}
      aria-label={dark ? 'Chuyển sang giao diện Sáng' : 'Chuyển sang giao diện Tối'}
      title={dark ? 'Giao diện Sáng (Lụa Kem)' : 'Giao diện Tối (Sơn Mài)'}
      className="w-10 h-10 rounded-xl border border-border bg-surface hover:border-accent text-ink-muted hover:text-ink inline-flex items-center justify-center transition-colors cursor-pointer shrink-0"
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

export function EmptyState({
  icon,
  title,
  hint,
  action,
}: {
  icon?: React.ReactNode;
  title: string;
  hint?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="rounded-2xl border border-dashed border-border bg-surface px-6 py-12 text-center flex flex-col items-center">
      {icon && (
        <div
          className="w-11 h-11 rounded-2xl bg-moss-soft text-moss border border-moss-border/60 inline-flex items-center justify-center mb-3"
          aria-hidden="true"
        >
          {icon}
        </div>
      )}
      <p className="font-display font-semibold text-lg text-ink">{title}</p>
      {hint && <p className="mt-1 text-xs sm:text-sm text-ink-muted max-w-md">{hint}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* Extended Design System Primitives                                          */
/* -------------------------------------------------------------------------- */

export type ButtonVariant = 'moss' | 'crimson' | 'outline' | 'ghost' | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const ADMIN_BTN_VARIANTS: Record<ButtonVariant, string> = {
  moss: 'bg-moss-solid hover:bg-moss-solid-hover text-white border border-transparent shadow-[var(--shadow-soft)]',
  crimson:
    'bg-accent-solid hover:bg-accent-solid-hover text-white border border-transparent shadow-[var(--shadow-soft)]',
  outline:
    'bg-surface hover:bg-surface-muted hover:border-border-strong text-ink border border-border',
  ghost:
    'bg-transparent hover:bg-surface-muted text-ink-body hover:text-ink border border-transparent',
  danger:
    'bg-danger-soft hover:bg-danger/15 text-danger border border-danger-border',
};

const ADMIN_BTN_SIZES: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-xs rounded-xl min-h-[34px] gap-1.5',
  md: 'px-4 py-2 text-xs sm:text-sm rounded-xl min-h-[40px] gap-2',
  lg: 'px-5 py-2.5 text-sm rounded-xl min-h-[46px] gap-2',
};

export function Button({
  variant = 'moss',
  size = 'md',
  loading = false,
  leftIcon,
  rightIcon,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-semibold transition-colors duration-150 cursor-pointer active:scale-[0.99] disabled:active:scale-100 disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap ${ADMIN_BTN_VARIANTS[variant]} ${ADMIN_BTN_SIZES[size]} ${className}`}
      {...rest}
    >
      {loading ? (
        <Loader2 className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
      ) : (
        leftIcon
      )}
      <span>{children}</span>
      {!loading && rightIcon}
    </button>
  );
}

export function Card({
  padding = 'md',
  className = '',
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & {
  padding?: 'none' | 'sm' | 'md' | 'lg';
}) {
  const pad =
    padding === 'none'
      ? ''
      : padding === 'sm'
        ? 'p-4'
        : padding === 'lg'
          ? 'p-6 sm:p-8'
          : 'p-5 sm:p-6';
  return (
    <div
      className={`rounded-2xl border border-border-warm bg-surface shadow-[var(--shadow-soft)] ${pad} ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  hint,
  icon,
  tone = 'crimson',
  onClick,
  className = '',
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: 'crimson' | 'moss' | 'gold' | 'info' | 'neutral';
  onClick?: () => void;
  className?: string;
}) {
  const accentBar =
    tone === 'moss'
      ? 'bg-moss'
      : tone === 'gold'
        ? 'bg-gold-bright'
        : tone === 'info'
          ? 'bg-info'
          : tone === 'neutral'
            ? 'bg-border-strong'
            : 'bg-accent';

  const iconWrap =
    tone === 'moss'
      ? 'bg-moss-soft text-moss border border-moss-border/70'
      : tone === 'gold'
        ? 'bg-gold-soft text-gold border border-gold-border/70'
        : tone === 'info'
          ? 'bg-info-soft text-info border border-info-border/70'
          : tone === 'neutral'
            ? 'bg-neutral-soft text-neutral border border-border-warm'
            : 'bg-accent-soft text-accent border border-accent-border/70';

  const content = (
    <>
      <span
        className={`absolute inset-x-0 top-0 h-[2.5px] ${accentBar} opacity-80`}
        aria-hidden="true"
      />
      <div className="flex items-start justify-between gap-2 min-w-0 w-full">
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-muted leading-snug text-left">
          {label}
        </p>
        {icon && (
          <span
            className={`w-9 h-9 rounded-xl inline-flex items-center justify-center shrink-0 ${iconWrap}`}
            aria-hidden="true"
          >
            {icon}
          </span>
        )}
      </div>
      <p className="font-sans font-bold text-xl xl:text-[26px] tracking-tight text-ink tabular-nums whitespace-nowrap leading-none text-left">
        {value}
      </p>
      {hint && (
        <div className="text-xs text-ink-muted leading-snug flex items-center justify-between gap-2 w-full text-left">
          <span>{hint}</span>
          {onClick && (
            <ChevronRight
              className="w-3.5 h-3.5 text-ink-muted group-hover:text-ink group-hover:translate-x-0.5 transition-transform shrink-0"
              aria-hidden="true"
            />
          )}
        </div>
      )}
    </>
  );

  const baseClass = `relative overflow-hidden rounded-2xl border border-border-warm bg-surface p-4 xl:p-5 shadow-[var(--shadow-soft)] flex flex-col justify-between gap-2 min-w-0 ${className}`;

  if (onClick) {
    return (
      <button
        type="button"
        onClick={onClick}
        className={`${baseClass} group w-full text-left cursor-pointer hover:border-border-strong hover:bg-surface-elevated transition-colors`}
      >
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
}

export function DataTable({
  headers,
  children,
  footer,
  empty,
  ariaLabel = 'Bảng dữ liệu',
  compact = false,
  maxHeightClass = 'max-h-[540px]',
  className = '',
}: {
  headers: Array<{ key: string; label: string; align?: 'left' | 'right' | 'center' }>;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  empty?: React.ReactNode;
  ariaLabel?: string;
  compact?: boolean;
  maxHeightClass?: string;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-soft)] min-w-0 ${className}`}
    >
      <div
        className={`overflow-auto heritage-scroll heritage-scroll-x ${maxHeightClass}`}
        tabIndex={0}
        role="region"
        aria-label={ariaLabel}
      >
        <table className={`w-full border-collapse ${compact ? 'text-xs' : 'text-xs sm:text-sm'}`}>
          <caption className="sr-only">{ariaLabel}</caption>
          <thead className="sticky top-0 z-10 bg-cream border-b border-border-warm shadow-[0_1px_0_var(--color-border-warm)]">
            <tr>
              {headers.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={`${compact ? 'px-2.5 py-2' : 'px-4 py-3'} text-ink-muted ${
                    col.align === 'right'
                      ? 'text-right'
                      : col.align === 'center'
                        ? 'text-center'
                        : 'text-left'
                  }`}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-border-warm/70">{children}</tbody>
          {footer && (
            <tfoot className="bg-cream/80 border-t border-border-warm font-semibold">
              {footer}
            </tfoot>
          )}
        </table>
      </div>
      {empty}
    </div>
  );
}

export function FilterTabs<T extends string>({
  items,
  value,
  onChange,
  variant = 'moss',
  tone = 'surface',
  ariaLabel = 'Bộ lọc',
  className = '',
}: {
  items: Array<{ id: T; label: string; count?: number }>;
  value: T;
  onChange: (next: T) => void;
  variant?: 'moss' | 'crimson';
  tone?: ScrollFadeTone;
  ariaLabel?: string;
  className?: string;
}) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeCls =
    variant === 'crimson'
      ? 'bg-accent-solid text-white border-accent-solid shadow-xs ring-2 ring-accent/20'
      : 'bg-moss-solid text-white border-moss-solid shadow-xs ring-2 ring-moss/20';

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % items.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + items.length) % items.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = items.length - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const target = items[nextIdx];
    onChange(target.id);
    const btn = tabRefs.current[nextIdx];
    btn?.focus();
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  return (
    <HorizontalScrollArea
      role="tablist"
      ariaLabel={ariaLabel}
      tone={tone}
      variant="strip"
      wheelToHorizontal
      className={className}
      contentClassName="flex items-center gap-2 py-1 px-1"
    >
      {items.map((item, idx) => {
        const active = item.id === value;
        return (
          <button
            key={item.id}
            ref={(el) => {
              tabRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={active}
            tabIndex={active ? 0 : -1}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            onClick={(e) => {
              onChange(item.id);
              e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
            }}
            className={`inline-flex items-center gap-1.5 scroll-mx-3 px-3.5 py-2 rounded-full text-xs font-semibold border whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
              active
                ? activeCls
                : 'bg-surface border-border-warm text-ink-body hover:border-border-strong hover:text-ink'
            }`}
          >
            <span>{item.label}</span>
            {typeof item.count === 'number' && (
              <span
                className={`px-1.5 py-0.2 rounded-full font-mono text-[10px] tabular-nums ${
                  active ? 'bg-white/20 text-white' : 'bg-surface-muted text-ink-muted'
                }`}
              >
                {item.count}
              </span>
            )}
          </button>
        );
      })}
    </HorizontalScrollArea>
  );
}

export function Modal({
  open,
  onClose,
  title,
  description,
  footer,
  size = 'md',
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  footer?: React.ReactNode;
  size?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const pressedOutsideRef = useRef(false);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) {
        try {
          dialog.showModal();
        } catch {
          dialog.setAttribute('open', '');
        }
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open]);

  if (!open) return null;
  const widthCls =
    size === 'sm' ? 'max-w-md' : size === 'lg' ? 'max-w-2xl' : 'max-w-lg';

  const isPointerOutside = (e: React.PointerEvent<HTMLDialogElement>) => {
    const dialog = dialogRef.current;
    if (!dialog) return false;
    const rect = dialog.getBoundingClientRect();
    return (
      e.clientX < rect.left ||
      e.clientX > rect.right ||
      e.clientY < rect.top ||
      e.clientY > rect.bottom
    );
  };

  return (
    <dialog
      ref={dialogRef}
      {...({ closedby: 'any' } as Record<string, unknown>)}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClose={() => {
        if (open) onClose();
      }}
      onPointerDown={(e) => {
        pressedOutsideRef.current = isPointerOutside(e);
      }}
      onPointerUp={(e) => {
        if (pressedOutsideRef.current && isPointerOutside(e)) {
          onClose();
        }
        pressedOutsideRef.current = false;
      }}
      className={`dss-dialog ${widthCls}`}
    >
      <div className="w-full max-h-[88dvh] overflow-hidden rounded-3xl border border-border-warm bg-surface shadow-[var(--shadow-lift)] flex flex-col">
        <div className="px-6 py-4 border-b border-border-warm flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2 id={titleId} className="font-display font-bold text-xl text-ink leading-snug">
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-xs text-ink-muted">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="w-8 h-8 rounded-lg hover:bg-surface-muted text-ink-muted hover:text-ink inline-flex items-center justify-center cursor-pointer shrink-0 transition-colors"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="px-6 py-5 flex-1 min-h-0 overflow-y-auto heritage-scroll">{children}</div>
        {footer && (
          <div className="px-6 py-4 border-t border-border-warm bg-cream/60 flex flex-wrap items-center justify-end gap-2 shrink-0">
            {footer}
          </div>
        )}
      </div>
    </dialog>
  );
}

export function FormField({
  label,
  htmlFor,
  required = false,
  hint,
  error,
  className = '',
  children,
}: {
  label: string;
  htmlFor?: string;
  required?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={`space-y-1.5 ${className}`}>
      <label htmlFor={htmlFor} className="block text-xs font-semibold text-ink-body">
        {label}
        {required && (
          <>
            <span className="ml-1 text-accent" aria-hidden="true">*</span>
            <span className="sr-only"> (bắt buộc)</span>
          </>
        )}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-xs font-medium text-danger flex items-center gap-1">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>{error}</span>
        </p>
      ) : (
        hint && <p className="text-[11px] text-ink-muted">{hint}</p>
      )}
    </div>
  );
}

export function Toast({
  tone = 'info',
  message,
  onClose,
  durationMs = 4500,
}: {
  tone?: 'success' | 'error' | 'info' | 'warning';
  message: string;
  onClose?: () => void;
  durationMs?: number;
}) {
  useEffect(() => {
    if (!onClose || durationMs <= 0) return;
    const id = window.setTimeout(onClose, durationMs);
    return () => window.clearTimeout(id);
  }, [onClose, durationMs]);

  const cls =
    tone === 'success'
      ? 'bg-success-soft border-success-border text-success-strong'
      : tone === 'error'
        ? 'bg-danger-soft border-danger-border text-danger'
        : tone === 'warning'
          ? 'bg-warning-soft border-warning-border text-warning-strong'
          : 'bg-info-soft border-info-border text-info';
  const Icon =
    tone === 'success'
      ? CheckCircle2
      : tone === 'error' || tone === 'warning'
        ? AlertCircle
        : Info;

  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      aria-live={tone === 'error' ? 'assertive' : 'polite'}
      className={`rounded-2xl border px-4 py-3 text-xs font-medium shadow-[var(--shadow-card)] flex items-center justify-between gap-3 ${cls}`}
    >
      <span className="inline-flex items-center gap-2 min-w-0">
        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span>{message}</span>
      </span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thông báo"
          className="p-1 opacity-70 hover:opacity-100 cursor-pointer shrink-0 rounded-lg"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function ErrorState({
  title = 'Đã xảy ra lỗi',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-danger-border bg-danger-soft/60 px-6 py-8 text-center flex flex-col items-center"
    >
      <AlertCircle className="w-6 h-6 text-danger mb-2" aria-hidden="true" />
      <h3 className="font-display font-bold text-lg text-ink">{title}</h3>
      <p className="mt-1 text-xs sm:text-sm text-ink-body max-w-md">{message}</p>
      {onRetry && (
        <Button variant="crimson" size="sm" onClick={onRetry} className="mt-4">
          Thử lại
        </Button>
      )}
    </div>
  );
}

export function LoadMoreFooter({
  loaded,
  total,
  loadingMore,
  onLoadMore,
  itemLabel = 'bản ghi',
}: {
  loaded: number;
  total: number;
  loadingMore: boolean;
  onLoadMore: () => void;
  itemLabel?: string;
}) {
  if (total <= 0) return null;
  const remaining = Math.max(0, total - loaded);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 text-xs text-ink-muted">
      <span className="font-mono tabular-nums">
        Đã tải <strong className="text-ink">{loaded}</strong> / <strong className="text-ink">{total}</strong>{' '}
        {itemLabel}
      </span>
      {remaining > 0 && (
        <Button
          variant="outline"
          size="sm"
          loading={loadingMore}
          disabled={loadingMore}
          onClick={onLoadMore}
        >
          Tải thêm ({remaining} còn lại)
        </Button>
      )}
    </div>
  );
}