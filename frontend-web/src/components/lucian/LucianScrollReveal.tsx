// Lucian UX/UI Prompt #251 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#251
import React, { useEffect, useRef, useState } from 'react';
import './lucian-251.css';

function useRevealOnce<T extends HTMLElement>(threshold = 0.2) {
  const ref = useRef<T | null>(null);
  const [shown, setShown] = useState(() => {
    if (typeof window === 'undefined') return true;
    return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  });

  useEffect(() => {
    if (shown) return;
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setShown(true);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown(true);
          io.disconnect();
        }
      },
      { threshold }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown, threshold]);

  return { ref, shown };
}

export interface LucianRevealHeadingProps {
  eyebrow?: string;
  title: string;
  description?: string;
  className?: string;
}

export function LucianRevealHeading({
  eyebrow,
  title,
  description,
  className = '',
}: LucianRevealHeadingProps) {
  const { ref, shown } = useRevealOnce<HTMLDivElement>(0.2);
  return (
    <div ref={ref} className={`ux u251-hd ${shown ? 'is-in' : ''} ${className}`}>
      {eyebrow && <p className="editorial-kicker">{eyebrow}</p>}
      <h2 className="mt-2 font-display font-bold text-3xl sm:text-4xl lg:text-[42px] leading-tight text-ink tracking-tight">
        {title}
      </h2>
      {description && (
        <p className="mt-3 text-sm sm:text-base text-ink-muted leading-relaxed editorial-copy">
          {description}
        </p>
      )}
    </div>
  );
}

export interface LucianRevealCardProps {
  index: number;
  icon: React.ReactNode;
  stepLabel?: string;
  title: string;
  description: string;
  className?: string;
}

export function LucianRevealCard({
  index,
  icon,
  stepLabel,
  title,
  description,
  className = '',
}: LucianRevealCardProps) {
  const { ref, shown } = useRevealOnce<HTMLDivElement>(0.18);
  return (
    <div
      ref={ref}
      className={`ux u251-cd ${shown ? 'is-in' : ''} ${className}`}
      style={{ ['--d' as string]: `${index * 0.09}s` }}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="u251-ic" aria-hidden="true">
          {icon}
        </span>
        {stepLabel && (
          <p className="font-display italic text-3xl text-gold leading-none tabular-nums">
            {stepLabel}
          </p>
        )}
      </div>
      <h3 className="mt-5 font-display font-bold text-lg sm:text-xl text-ink leading-snug">
        {title}
      </h3>
      <p className="mt-2 text-sm text-ink-muted leading-relaxed">{description}</p>
    </div>
  );
}
