import React, { useEffect, useRef, useState } from 'react';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return true;
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
}

/**
 * Observes an element once and flips `shown` to true when it enters the viewport.
 * Respects `prefers-reduced-motion` and falls back to visible when IntersectionObserver is unavailable.
 */
export function useInViewOnce<T extends HTMLElement>(
  threshold = 0.05,
  rootMargin = '0px 0px -16px 0px'
) {
  const ref = useRef<T | null>(null);
  const [shown, setShown] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return prefersReducedMotion() || typeof IntersectionObserver === 'undefined';
  });

  useEffect(() => {
    if (shown) return;
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight) {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold, rootMargin }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown, threshold, rootMargin]);

  return { ref, shown };
}

export type RevealVariant = 'fade-up' | 'clip' | 'scale';

const VARIANT_CLASS: Record<RevealVariant, string> = {
  'fade-up': 'ra-reveal',
  clip: 'ra-reveal-clip',
  scale: 'ra-reveal-scale',
};

export interface RevealBlockProps {
  variant?: RevealVariant;
  delayMs?: number;
  threshold?: number;
  as?: 'div' | 'section' | 'article';
  className?: string;
  children: React.ReactNode;
}

export function RevealBlock({
  variant = 'fade-up',
  delayMs = 0,
  threshold = 0.05,
  as = 'div',
  className = '',
  children,
}: RevealBlockProps) {
  const { ref, shown } = useInViewOnce<HTMLElement>(threshold);
  const cls = `${VARIANT_CLASS[variant]} ${shown ? 'is-visible' : ''} ${className}`.trim();
  const style = delayMs > 0 ? ({ '--ra-delay': `${delayMs}ms` } as React.CSSProperties) : undefined;

  if (as === 'section') {
    return (
      <section ref={ref} className={cls} style={style}>
        {children}
      </section>
    );
  }
  if (as === 'article') {
    return (
      <article ref={ref} className={cls} style={style}>
        {children}
      </article>
    );
  }
  return (
    <div ref={ref as React.RefObject<HTMLDivElement>} className={cls} style={style}>
      {children}
    </div>
  );
}

export interface RevealLine {
  text: string;
  className?: string;
  maskClassName?: string;
}

export interface RevealTextProps {
  lines: RevealLine[];
  as?: 'h1' | 'h2' | 'h3';
  layout?: 'inline' | 'stack';
  ariaLabel?: string;
  className?: string;
  delayMs?: number;
}

/**
 * Masked line/phrase reveal keeping the full accessible text on the heading via `aria-label`
 * while animating each clipped phrase upward on mount.
 */
export function RevealText({
  lines,
  as = 'h1',
  layout = 'inline',
  ariaLabel,
  className = '',
  delayMs = 60,
}: RevealTextProps) {
  const fullText = ariaLabel ?? lines.map((l) => l.text).join(' ');
  const isStack = layout === 'stack';
  const content = lines.map((line, idx) => (
    <React.Fragment key={`${line.text}-${idx}`}>
      {!isStack && idx > 0 && ' '}
      <span
        className={`${isStack ? 'ra-line-mask-block' : 'ra-line-mask'} ${line.maskClassName ?? ''}`.trim()}
        aria-hidden="true"
      >
        <span
          className={`ra-line-inner ${line.className ?? ''}`.trim()}
          style={{ animationDelay: `${delayMs + idx * 95}ms` }}
        >
          {line.text}
        </span>
      </span>
    </React.Fragment>
  ));

  if (as === 'h2') {
    return (
      <h2 aria-label={fullText} className={className}>
        {content}
      </h2>
    );
  }
  if (as === 'h3') {
    return (
      <h3 aria-label={fullText} className={className}>
        {content}
      </h3>
    );
  }
  return (
    <h1 aria-label={fullText} className={className}>
      {content}
    </h1>
  );
}
