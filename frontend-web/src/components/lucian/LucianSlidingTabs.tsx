// Lucian UX/UI Prompt #039 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#039
import React, { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import './lucian-039.css';

export interface LucianSlidingTabItem<T extends string> {
  id: T;
  label: string;
  count?: number;
  icon?: React.ReactNode;
}

export interface LucianSlidingTabsProps<T extends string> {
  items: Array<LucianSlidingTabItem<T>>;
  value: T;
  onChange: (next: T) => void;
  variant?: 'crimson' | 'moss';
  ariaLabel?: string;
  className?: string;
}

export function LucianSlidingTabs<T extends string>({
  items,
  value,
  onChange,
  variant = 'crimson',
  ariaLabel = 'Bộ lọc',
  className = '',
}: LucianSlidingTabsProps<T>) {
  const tabsWrapRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const hasMeasuredRef = useRef(false);

  const activeIdx = Math.max(
    0,
    items.findIndex((item) => item.id === value)
  );

  const movePill = useCallback((animate: boolean) => {
    const pill = pillRef.current;
    const btn = tabRefs.current[activeIdx];
    if (!pill || !btn) return;
    if (!animate) pill.classList.add('no-anim');
    pill.style.setProperty('--x', `${btn.offsetLeft}px`);
    pill.style.setProperty('--w', `${btn.offsetWidth}px`);
    if (!animate) {
      void pill.offsetWidth;
      pill.classList.remove('no-anim');
    }
  }, [activeIdx]);

  useLayoutEffect(() => {
    const animate = hasMeasuredRef.current;
    movePill(animate);
    hasMeasuredRef.current = true;
  }, [movePill, items.length, value]);

  useEffect(() => {
    const wrap = tabsWrapRef.current;
    if (!wrap) return;
    const sync = () => movePill(false);

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(sync);
      ro.observe(wrap);
    }
    window.addEventListener('resize', sync, { passive: true });
    let alive = true;
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (alive) sync();
      });
    }
    return () => {
      alive = false;
      ro?.disconnect();
      window.removeEventListener('resize', sync);
    };
  }, [movePill]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, idx: number) => {
    const len = items.length;
    if (len === 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % len;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + len) % len;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = len - 1;
    if (nextIdx === null) return;
    e.preventDefault();
    const target = items[nextIdx];
    onChange(target.id);
    const btn = tabRefs.current[nextIdx];
    btn?.focus();
    btn?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };

  return (
    <div className={`ux u039 ${variant === 'moss' ? 'is-moss' : ''} ${className}`}>
      <div
        ref={tabsWrapRef}
        className="u039-tabs"
        role="tablist"
        aria-label={ariaLabel}
      >
        <span ref={pillRef} className="u039-pill" aria-hidden="true" />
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
              className="u039-tab scroll-mx-3"
            >
              {item.icon}
              <span>{item.label}</span>
              {typeof item.count === 'number' && (
                <span className="u039-cnt">{item.count}</span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
