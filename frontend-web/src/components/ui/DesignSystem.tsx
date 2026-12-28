import React, { useEffect, useId, useRef } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Info,
  Loader2,
  Star,
  X,
} from 'lucide-react';
import {
  HorizontalScrollArea,
  ScrollableArea,
  type ScrollFadeTone,
} from './ScrollContainers';

export { HorizontalScrollArea, ScrollableArea, type ScrollFadeTone };

export type ButtonVariant =
  | 'primary'
  | 'moss'
  | 'secondary'
  | 'outline'
  | 'ghost'
  | 'danger';
export type ButtonSize = 'sm' | 'md' | 'lg';

const BUTTON_VARIANTS: Record<ButtonVariant, string> = {
  primary:
    'bg-accent hover:bg-accent-hover text-white shadow-[var(--shadow-soft)] hover:shadow-[var(--shadow-card)] border border-transparent',
  moss:
    'bg-moss hover:bg-moss-hover text-white shadow-[var(--shadow-soft)] hover:shadow-[var(--shadow-card)] border border-transparent',
  secondary:
    'bg-accent-soft hover:bg-accent-border/50 text-accent border border-accent-border/80',
  outline:
    'bg-surface hover:bg-surface-muted hover:border-border-strong text-ink border border-border',
  ghost:
    'bg-transparent hover:bg-surface-muted/80 text-ink-body hover:text-ink border border-transparent',
  danger:
    'bg-danger-soft hover:bg-danger/15 text-danger border border-danger-border',
};

const BUTTON_SIZES: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-xs rounded-xl min-h-[36px] gap-1.5',
  md: 'px-4 py-2.5 text-sm rounded-xl min-h-[42px] gap-2',
  lg: 'px-6 py-3 text-sm sm:text-base rounded-2xl min-h-[48px] gap-2.5',
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  leftIcon?: React.ReactNode;
  rightIcon?: React.ReactNode;
}

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  leftIcon,
  rightIcon,
  disabled,
  className = '',
  children,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      className={`inline-flex items-center justify-center font-semibold transition-all duration-200 cursor-pointer active:scale-[0.985] disabled:active:scale-100 disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap ${BUTTON_VARIANTS[variant]} ${BUTTON_SIZES[size]} ${className}`}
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

export type CardTone = 'default' | 'elevated' | 'cream' | 'outlined' | 'burgundy';

const CARD_TONES: Record<CardTone, string> = {
  default: 'bg-surface border border-border-warm shadow-[var(--shadow-soft)]',
  elevated: 'bg-surface-elevated border border-border-warm shadow-[var(--shadow-card)]',
  cream: 'bg-cream border border-border-warm',
  outlined: 'bg-surface border border-border',
  burgundy:
    'bg-gradient-to-br from-burgundy via-accent to-[#631415] text-white border border-white/10 shadow-[var(--shadow-float)]',
};

export function Card({
  tone = 'default',
  padding = 'md',
  className = '',
  children,
  ...rest
}: React.HTMLAttributes<HTMLDivElement> & {
  tone?: CardTone;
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
    <div className={`rounded-2xl ${CARD_TONES[tone]} ${pad} ${className}`} {...rest}>
      {children}
    </div>
  );
}

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'crimson',
  progress,
  className = '',
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: 'crimson' | 'moss' | 'gold' | 'info' | 'neutral';
  progress?: number;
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

  return (
    <div
      className={`relative overflow-hidden rounded-2xl border border-border-warm bg-surface p-4 sm:p-5 shadow-[var(--shadow-soft)] hover:border-border-strong/90 transition-colors flex flex-col justify-between gap-2.5 min-w-0 ${className}`}
    >
      <span className={`absolute inset-x-0 top-0 h-[2.5px] ${accentBar} opacity-80`} aria-hidden="true" />
      <div className="flex items-start justify-between gap-2.5 min-w-0">
        <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-ink-muted leading-snug">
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
      <div className="font-mono font-bold text-xl sm:text-2xl text-ink tabular-nums leading-tight">
        {value}
      </div>
      {typeof progress === 'number' && (
        <div className="h-1.5 rounded-full bg-surface-muted overflow-hidden" aria-hidden="true">
          <div
            className={`h-full rounded-full ${accentBar} transition-all duration-500`}
            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
          />
        </div>
      )}
      {hint && <p className="text-xs text-ink-muted leading-snug">{hint}</p>}
    </div>
  );
}

export type BadgeTone =
  | 'crimson'
  | 'moss'
  | 'success'
  | 'warning'
  | 'danger'
  | 'info'
  | 'gold'
  | 'neutral';

const BADGE_TONES: Record<BadgeTone, { wrap: string; dot: string }> = {
  crimson: {
    wrap: 'bg-accent-soft text-accent border border-accent-border/80',
    dot: 'bg-accent',
  },
  moss: {
    wrap: 'bg-moss-soft text-moss border border-moss-border/80',
    dot: 'bg-moss',
  },
  success: {
    wrap: 'bg-success-soft text-success-strong border border-success-border/80',
    dot: 'bg-success',
  },
  warning: {
    wrap: 'bg-warning-soft text-warning-strong border border-warning-border/80',
    dot: 'bg-warning-strong',
  },
  danger: {
    wrap: 'bg-danger-soft text-danger border border-danger-border/80',
    dot: 'bg-danger-strong',
  },
  info: {
    wrap: 'bg-info-soft text-info border border-info-border/80',
    dot: 'bg-info',
  },
  gold: {
    wrap: 'bg-gold-soft text-gold border border-gold-border/80',
    dot: 'bg-gold-bright',
  },
  neutral: {
    wrap: 'bg-neutral-soft text-neutral border border-border-warm',
    dot: 'bg-neutral',
  },
};

export function StatusBadge({
  tone = 'neutral',
  dot = false,
  className = '',
  children,
}: {
  tone?: BadgeTone;
  dot?: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const styles = BADGE_TONES[tone];
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-semibold whitespace-nowrap ${styles.wrap} ${className}`}
    >
      {dot && <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${styles.dot}`} aria-hidden="true" />}
      <span>{children}</span>
    </span>
  );
}

export interface FilterTabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export function FilterTabs<T extends string>({
  items,
  value,
  onChange,
  variant = 'crimson',
  tone = 'canvas',
  ariaLabel = 'Bộ lọc',
  className = '',
}: {
  items: Array<FilterTabItem<T>>;
  value: T;
  onChange: (next: T) => void;
  variant?: 'crimson' | 'moss';
  tone?: ScrollFadeTone;
  ariaLabel?: string;
  className?: string;
}) {
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const activeClass =
    variant === 'moss'
      ? 'bg-moss text-white border-moss shadow-xs ring-2 ring-moss/20'
      : 'bg-accent text-white border-accent shadow-xs ring-2 ring-accent/20';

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
      contentClassName="flex items-center gap-2 pb-1 px-0.5"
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
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs sm:text-sm font-semibold border transition-all whitespace-nowrap shrink-0 cursor-pointer ${
              active
                ? activeClass
                : 'bg-surface border-border-warm text-ink-body hover:border-border-strong hover:text-ink'
            }`}
          >
            {item.icon}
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
  size = 'md',
  footer,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  size?: 'sm' | 'md' | 'lg';
  footer?: React.ReactNode;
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

  const widthClass =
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
      className={`dss-dialog ${widthClass}`}
    >
      <div className="w-full rounded-3xl bg-surface border border-border-warm shadow-[var(--shadow-lift)] overflow-hidden flex flex-col max-h-[88dvh]">
        <div className="px-6 py-4 border-b border-border-warm flex items-start justify-between gap-4 shrink-0">
          <div className="min-w-0">
            <h2
              id={titleId}
              className="font-display font-bold text-xl text-ink leading-snug"
            >
              {title}
            </h2>
            {description && (
              <p id={descId} className="mt-1 text-xs sm:text-sm text-ink-muted">
                {description}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại"
            className="w-9 h-9 rounded-xl hover:bg-surface-muted text-ink-muted hover:text-ink inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
        <div className="px-6 py-5 flex-1 min-h-0 overflow-y-auto heritage-scroll">
          {children}
        </div>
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
      <label
        htmlFor={htmlFor}
        className="block text-xs font-semibold text-ink-body"
      >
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

  const styleMap = {
    success: 'bg-success-soft border-success-border text-success-strong',
    error: 'bg-danger-soft border-danger-border text-danger',
    warning: 'bg-warning-soft border-warning-border text-warning-strong',
    info: 'bg-info-soft border-info-border text-info',
  };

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
      className={`rounded-2xl border px-4 py-3 text-xs sm:text-sm font-medium shadow-[var(--shadow-card)] flex items-center justify-between gap-3 ${styleMap[tone]}`}
    >
      <span className="inline-flex items-center gap-2 min-w-0">
        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
        <span className="leading-snug">{message}</span>
      </span>
      {onClose && (
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng thông báo"
          className="p-1 rounded-lg opacity-70 hover:opacity-100 cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

export function SkeletonState({
  variant = 'cards',
  count = 3,
  className = '',
}: {
  variant?: 'cards' | 'list' | 'page';
  count?: number;
  className?: string;
}) {
  if (variant === 'list') {
    return (
      <div className={`space-y-3 ${className}`} aria-hidden="true">
        {Array.from({ length: count }).map((_, idx) => (
          <div key={idx} className="skeleton h-16 w-full rounded-2xl" />
        ))}
      </div>
    );
  }

  if (variant === 'page') {
    return (
      <div className={`max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-5 ${className}`} aria-hidden="true">
        <div className="skeleton h-9 w-64 rounded-xl" />
        <div className="skeleton h-44 w-full rounded-3xl" />
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {Array.from({ length: count }).map((_, idx) => (
            <div key={idx} className="skeleton h-36 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div
      className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5 ${className}`}
      aria-hidden="true"
    >
      {Array.from({ length: count }).map((_, idx) => (
        <div
          key={idx}
          className="rounded-2xl border border-border-warm bg-surface overflow-hidden p-3 space-y-3"
        >
          <div className="skeleton aspect-[4/3] w-full rounded-xl" />
          <div className="skeleton h-4 w-28 rounded-md" />
          <div className="skeleton h-6 w-4/5 rounded-md" />
          <div className="skeleton h-4 w-1/2 rounded-md" />
        </div>
      ))}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className = '',
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-3xl border border-dashed border-border bg-surface/90 px-6 py-12 text-center flex flex-col items-center ${className}`}
    >
      {icon && (
        <div className="w-12 h-12 rounded-2xl bg-moss-soft text-moss border border-moss-border/60 flex items-center justify-center mb-4">
          {icon}
        </div>
      )}
      <h3 className="font-display font-bold text-xl text-ink">{title}</h3>
      {description && (
        <p className="mt-1.5 text-sm text-ink-muted max-w-md leading-relaxed">
          {description}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({
  title = 'Không thể tải dữ liệu',
  message,
  onRetry,
  className = '',
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
  className?: string;
}) {
  return (
    <div
      role="alert"
      className={`rounded-2xl border border-danger-border bg-danger-soft/60 px-6 py-8 text-center flex flex-col items-center ${className}`}
    >
      <div className="w-11 h-11 rounded-2xl bg-danger-soft text-danger flex items-center justify-center border border-danger-border mb-3">
        <AlertCircle className="w-5 h-5" aria-hidden="true" />
      </div>
      <h3 className="font-display font-bold text-lg text-ink">{title}</h3>
      <p className="mt-1 text-sm text-ink-body max-w-md">{message}</p>
      {onRetry && (
        <Button variant="primary" size="sm" onClick={onRetry} className="mt-4">
          Thử lại
        </Button>
      )}
    </div>
  );
}

export function DataTable({
  headers,
  children,
  footer,
  empty,
  ariaLabel = 'Bảng dữ liệu',
  maxHeightClass = 'max-h-[520px]',
  className = '',
}: {
  headers: Array<{ key: string; label: string; align?: 'left' | 'right' | 'center' }>;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  empty?: React.ReactNode;
  ariaLabel?: string;
  maxHeightClass?: string;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-soft)] ${className}`}
    >
      <div
        className={`overflow-auto heritage-scroll heritage-scroll-x ${maxHeightClass}`}
        tabIndex={0}
        role="region"
        aria-label={ariaLabel}
      >
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{ariaLabel}</caption>
          <thead className="sticky top-0 z-10 bg-cream border-b border-border-warm shadow-[0_1px_0_var(--color-border-warm)]">
            <tr>
              {headers.map((col) => (
                <th
                  key={col.key}
                  scope="col"
                  className={`px-4 py-3 text-[11px] font-bold uppercase tracking-wider text-ink-muted whitespace-nowrap ${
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

export function SectionHeading({
  eyebrow,
  title,
  description,
  action,
  tone = 'crimson',
  align = 'left',
  className = '',
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  action?: React.ReactNode;
  tone?: 'crimson' | 'moss';
  align?: 'left' | 'center';
  className?: string;
}) {
  const isCenter = align === 'center';
  return (
    <div
      className={`flex flex-col ${
        isCenter ? 'items-center text-center' : 'sm:flex-row sm:items-end sm:justify-between'
      } gap-4 ${className}`}
    >
      <div className={isCenter ? 'max-w-2xl' : 'min-w-0'}>
        {eyebrow && (
          <p className={tone === 'moss' ? 'eyebrow-pill-moss mb-2.5' : 'eyebrow-pill mb-2.5'}>
            {eyebrow}
          </p>
        )}
        <h2 className="font-display font-bold text-2xl sm:text-3xl text-ink tracking-tight leading-tight">
          {title}
        </h2>
        {description && (
          <p className="mt-1.5 text-sm text-ink-muted leading-relaxed max-w-2xl">
            {description}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function StarRating({
  rating,
  count,
  size = 'sm',
  showValue = true,
  className = '',
}: {
  rating: number | null;
  count?: number;
  size?: 'sm' | 'md';
  showValue?: boolean;
  className?: string;
}) {
  const starSize = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  const rounded = rating !== null ? Math.round(rating) : 0;

  return (
    <span className={`inline-flex items-center gap-1 tabular-nums ${className}`}>
      <span className="inline-flex items-center gap-0.5" aria-hidden="true">
        {[1, 2, 3, 4, 5].map((i) => (
          <Star
            key={i}
            className={`${starSize} ${
              rating !== null && i <= rounded
                ? 'fill-gold-bright text-gold-bright'
                : 'text-border-strong'
            }`}
          />
        ))}
      </span>
      {showValue && (
        <span className={`${size === 'md' ? 'text-sm' : 'text-xs'} font-semibold text-ink`}>
          {rating !== null ? rating.toFixed(1) : 'Mới'}
        </span>
      )}
      {typeof count === 'number' && rating !== null && (
        <span className={`${size === 'md' ? 'text-xs' : 'text-[11px]'} text-ink-muted`}>
          ({count})
        </span>
      )}
    </span>
  );
}