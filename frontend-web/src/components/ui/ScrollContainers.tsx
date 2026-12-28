import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronLeft, ChevronRight } from 'lucide-react';

export type ScrollFadeTone = 'canvas' | 'surface' | 'cream' | 'dark' | 'none';

const FADE_LEFT: Record<ScrollFadeTone, string> = {
  canvas: 'from-canvas via-canvas/85 to-transparent',
  surface: 'from-surface via-surface/85 to-transparent',
  cream: 'from-cream via-cream/85 to-transparent',
  dark: 'from-sidebar via-sidebar/85 to-transparent',
  none: '',
};

const FADE_RIGHT: Record<ScrollFadeTone, string> = {
  canvas: 'from-canvas via-canvas/85 to-transparent',
  surface: 'from-surface via-surface/85 to-transparent',
  cream: 'from-cream via-cream/85 to-transparent',
  dark: 'from-sidebar via-sidebar/85 to-transparent',
  none: '',
};

const FADE_TOP: Record<Exclude<ScrollFadeTone, 'dark'>, string> = {
  canvas: 'from-canvas via-canvas/80 to-transparent',
  surface: 'from-surface via-surface/80 to-transparent',
  cream: 'from-cream via-cream/80 to-transparent',
  none: '',
};

const FADE_BOTTOM: Record<Exclude<ScrollFadeTone, 'dark'>, string> = {
  canvas: 'from-canvas via-canvas/80 to-transparent',
  surface: 'from-surface via-surface/80 to-transparent',
  cream: 'from-cream via-cream/80 to-transparent',
  none: '',
};

export interface HorizontalScrollAreaProps {
  children: React.ReactNode;
  ariaLabel?: string;
  role?: React.AriaRole;
  className?: string;
  contentClassName?: string;
  tone?: ScrollFadeTone;
  /** Compact buttons for pill/tab strips; card buttons for horizontal card carousels. */
  variant?: 'strip' | 'carousel';
  /** Convert vertical mouse wheel to horizontal scroll (with boundary pass-through). */
  wheelToHorizontal?: boolean;
  /** Allow desktop click-and-drag horizontal scrolling. */
  enableDrag?: boolean;
  /** Show thin themed horizontal scrollbar (default: true for carousel, false for strip). */
  showScrollbar?: boolean;
  /** Show left/right scroll arrow buttons when overflow exists. */
  showArrows?: boolean;
}

export function HorizontalScrollArea({
  children,
  ariaLabel,
  role,
  className = '',
  contentClassName = '',
  tone = 'canvas',
  variant = 'strip',
  wheelToHorizontal = variant === 'strip',
  enableDrag = true,
  showScrollbar = variant === 'carousel',
  showArrows = true,
}: HorizontalScrollAreaProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canLeft, setCanLeft] = useState(false);
  const [canRight, setCanRight] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const dragStateRef = useRef<{
    active: boolean;
    moved: boolean;
    startX: number;
    startScrollLeft: number;
  }>({ active: false, moved: false, startX: 0, startScrollLeft: 0 });
  const suppressClickRef = useRef(false);
  const suppressTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  const updateEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    const nextLeft = el.scrollLeft > 2;
    const nextRight = maxScroll > 2 && el.scrollLeft < maxScroll - 2;
    setCanLeft((prev) => (prev === nextLeft ? prev : nextLeft));
    setCanRight((prev) => (prev === nextRight ? prev : nextRight));
  }, []);

  const scheduleUpdateEdges = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      updateEdges();
    });
  }, [updateEdges]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateEdges();

    el.addEventListener('scroll', scheduleUpdateEdges, { passive: true });

    let ro: ResizeObserver | null = null;
    let observedChild: Element | null = null;
    const syncChildObserver = () => {
      if (!ro) return;
      const nextChild = el.firstElementChild;
      if (nextChild !== observedChild) {
        if (observedChild) ro.unobserve(observedChild);
        if (nextChild) ro.observe(nextChild);
        observedChild = nextChild;
      }
    };
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => scheduleUpdateEdges());
      ro.observe(el);
      syncChildObserver();
    }

    const mo =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            syncChildObserver();
            scheduleUpdateEdges();
          })
        : null;
    mo?.observe(el, { childList: true, subtree: false });

    window.addEventListener('resize', scheduleUpdateEdges, { passive: true });
    return () => {
      el.removeEventListener('scroll', scheduleUpdateEdges);
      window.removeEventListener('resize', scheduleUpdateEdges);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
        suppressTimerRef.current = null;
      }
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [updateEdges, scheduleUpdateEdges]);

  // Non-passive wheel listener for smooth horizontal scrolling with boundary pass-through
  useEffect(() => {
    if (!wheelToHorizontal) return;
    const el = scrollRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (el.scrollWidth <= el.clientWidth + 2) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const goingRight = e.deltaY > 0;
      const atStart = el.scrollLeft <= 1;
      const atEnd = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
      if ((goingRight && !atEnd) || (!goingRight && !atStart)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [wheelToHorizontal]);

  const scrollByStep = (direction: -1 | 1) => {
    const el = scrollRef.current;
    if (!el) return;
    const step =
      variant === 'carousel'
        ? Math.max(280, Math.round(el.clientWidth * 0.78))
        : Math.max(200, Math.round(el.clientWidth * 0.65));
    el.scrollBy({ left: direction * step, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!enableDrag || e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('input, textarea, select, option')) return;
    const el = scrollRef.current;
    if (!el || el.scrollWidth <= el.clientWidth + 2) return;

    dragStateRef.current = {
      active: true,
      moved: false,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const state = dragStateRef.current;
    if (!state.active) return;
    const el = scrollRef.current;
    if (!el) return;
    const dx = e.clientX - state.startX;
    if (!state.moved && Math.abs(dx) > 6) {
      state.moved = true;
      setIsDragging(true);
    }
    if (state.moved) {
      e.preventDefault();
      el.scrollLeft = state.startScrollLeft - dx;
    }
  };

  const finishDrag = useCallback(() => {
    const state = dragStateRef.current;
    if (!state.active) return;
    if (state.moved) {
      suppressClickRef.current = true;
      if (suppressTimerRef.current !== null) {
        window.clearTimeout(suppressTimerRef.current);
      }
      suppressTimerRef.current = window.setTimeout(() => {
        suppressClickRef.current = false;
        suppressTimerRef.current = null;
      }, 60);
    }
    state.active = false;
    state.moved = false;
    setIsDragging(false);
  }, []);

  useEffect(() => {
    if (!isDragging) return;
    window.addEventListener('mouseup', finishDrag);
    return () => window.removeEventListener('mouseup', finishDrag);
  }, [isDragging, finishDrag]);

  const handleClickCapture = (e: React.MouseEvent<HTMLDivElement>) => {
    if (suppressClickRef.current) {
      e.preventDefault();
      e.stopPropagation();
      suppressClickRef.current = false;
    }
  };

  const isDark = tone === 'dark';
  const scrollbarClass = showScrollbar
    ? isDark
      ? 'heritage-scroll-dark'
      : 'heritage-scroll'
    : 'no-scrollbar';

  const arrowBtnClass =
    variant === 'carousel'
      ? isDark
        ? 'w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-sidebar/95 hover:bg-accent-solid text-white border border-white/20 shadow-[var(--shadow-card)]'
        : 'w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-surface-elevated/95 hover:bg-accent-solid text-ink hover:text-white border border-border shadow-[var(--shadow-card)]'
      : isDark
        ? 'w-7 h-7 rounded-full bg-sidebar/95 hover:bg-accent-solid text-white border border-white/20 shadow-sm'
        : 'w-7 h-7 rounded-full bg-surface-elevated/95 hover:bg-accent-solid text-ink hover:text-white border border-border shadow-sm';

  const hasOverflow = canLeft || canRight;
  const useExternalStripArrows = variant === 'strip' && showArrows && hasOverflow;

  const scrollTrack = (
    <div className={useExternalStripArrows ? 'relative flex-1 min-w-0 group/hscroll' : `relative group/hscroll min-w-0 ${className}`}>
      <div
        ref={scrollRef}
        role={role}
        aria-label={ariaLabel}
        tabIndex={hasOverflow && role !== 'tablist' ? 0 : undefined}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={finishDrag}
        onMouseLeave={finishDrag}
        onClickCapture={handleClickCapture}
        onDragStart={(e) => {
          if (enableDrag && hasOverflow) e.preventDefault();
        }}
        className={`overflow-x-auto heritage-scroll-x ${scrollbarClass} ${
          enableDrag && hasOverflow
            ? isDragging
              ? 'cursor-grabbing select-none'
              : 'cursor-grab'
            : ''
        } ${contentClassName}`}
      >
        {children}
      </div>

      {/* Left Edge Fade */}
      {tone !== 'none' && canLeft && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 left-0 ${
            variant === 'carousel' ? 'w-10 sm:w-12' : 'w-5'
          } bg-gradient-to-r ${FADE_LEFT[tone]} z-10`}
        />
      )}

      {/* Right Edge Fade */}
      {tone !== 'none' && canRight && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-0 right-0 ${
            variant === 'carousel' ? 'w-10 sm:w-12' : 'w-5'
          } bg-gradient-to-l ${FADE_RIGHT[tone]} z-10`}
        />
      )}

      {/* Overlay Arrows strictly for carousel */}
      {variant === 'carousel' && showArrows && canLeft && (
        <button
          type="button"
          onClick={() => scrollByStep(-1)}
          aria-label="Cuộn sang trái"
          className={`hidden sm:inline-flex items-center justify-center absolute left-1 top-1/2 -translate-y-1/2 z-20 transition-colors duration-150 cursor-pointer ${arrowBtnClass}`}
        >
          <ChevronLeft className="w-5 h-5" aria-hidden="true" />
        </button>
      )}

      {variant === 'carousel' && showArrows && canRight && (
        <button
          type="button"
          onClick={() => scrollByStep(1)}
          aria-label="Cuộn sang phải"
          className={`hidden sm:inline-flex items-center justify-center absolute right-1 top-1/2 -translate-y-1/2 z-20 transition-colors duration-150 cursor-pointer ${arrowBtnClass}`}
        >
          <ChevronRight className="w-5 h-5" aria-hidden="true" />
        </button>
      )}
    </div>
  );

  if (useExternalStripArrows) {
    return (
      <div className={`min-w-0 sm:flex sm:items-center sm:gap-1.5 ${className}`}>
        <button
          type="button"
          disabled={!canLeft}
          onClick={() => scrollByStep(-1)}
          aria-label="Cuộn sang trái"
          className={`hidden sm:inline-flex shrink-0 items-center justify-center transition-colors duration-150 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${arrowBtnClass}`}
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
        </button>
        {scrollTrack}
        <button
          type="button"
          disabled={!canRight}
          onClick={() => scrollByStep(1)}
          aria-label="Cuộn sang phải"
          className={`hidden sm:inline-flex shrink-0 items-center justify-center transition-colors duration-150 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${arrowBtnClass}`}
        >
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      </div>
    );
  }

  return scrollTrack;
}

export interface ScrollableAreaProps {
  children: React.ReactNode;
  maxHeightClass?: string;
  tone?: Exclude<ScrollFadeTone, 'dark'>;
  framed?: boolean;
  showScrollTop?: boolean;
  ariaLabel?: string;
  className?: string;
  contentClassName?: string;
}

export function ScrollableArea({
  children,
  maxHeightClass = 'max-h-[68vh]',
  tone = 'canvas',
  framed = false,
  showScrollTop = true,
  ariaLabel = 'Vùng nội dung có thể cuộn',
  className = '',
  contentClassName = '',
}: ScrollableAreaProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [canUp, setCanUp] = useState(false);
  const [canDown, setCanDown] = useState(false);
  const [showTopBtn, setShowTopBtn] = useState(false);
  const rafRef = useRef<number | null>(null);

  const updateEdges = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollHeight - el.clientHeight;
    const nextUp = el.scrollTop > 4;
    const nextDown = maxScroll > 4 && el.scrollTop < maxScroll - 4;
    const nextTopBtn = el.scrollTop > 220;
    setCanUp((prev) => (prev === nextUp ? prev : nextUp));
    setCanDown((prev) => (prev === nextDown ? prev : nextDown));
    setShowTopBtn((prev) => (prev === nextTopBtn ? prev : nextTopBtn));
  }, []);

  const scheduleUpdateEdges = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      updateEdges();
    });
  }, [updateEdges]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    updateEdges();

    el.addEventListener('scroll', scheduleUpdateEdges, { passive: true });

    let ro: ResizeObserver | null = null;
    let observedChild: Element | null = null;
    const syncChildObserver = () => {
      if (!ro) return;
      const nextChild = el.firstElementChild;
      if (nextChild !== observedChild) {
        if (observedChild) ro.unobserve(observedChild);
        if (nextChild) ro.observe(nextChild);
        observedChild = nextChild;
      }
    };
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => scheduleUpdateEdges());
      ro.observe(el);
      syncChildObserver();
    }

    const mo =
      typeof MutationObserver !== 'undefined'
        ? new MutationObserver(() => {
            syncChildObserver();
            scheduleUpdateEdges();
          })
        : null;
    mo?.observe(el, { childList: true, subtree: false });

    return () => {
      el.removeEventListener('scroll', scheduleUpdateEdges);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      ro?.disconnect();
      mo?.disconnect();
    };
  }, [updateEdges, scheduleUpdateEdges]);

  const scrollToTop = () => {
    scrollRef.current?.scrollTo({ top: 0, behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };

  const frameClass = framed
    ? 'rounded-3xl border border-border-warm/90 bg-cream/35 p-3 sm:p-4 shadow-[inset_0_1px_2px_rgb(36_27_21_/_0.04)]'
    : '';

  return (
    <div className={`relative min-w-0 ${frameClass} ${className}`}>
      <div
        ref={scrollRef}
        role="region"
        aria-label={ariaLabel}
        tabIndex={canUp || canDown ? 0 : undefined}
        className={`overflow-y-auto heritage-scroll pr-1.5 ${maxHeightClass} ${contentClassName}`}
      >
        {children}
      </div>

      {/* Top Fade */}
      {tone !== 'none' && canUp && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 ${
            framed ? 'top-3 sm:top-4 mx-3 sm:mx-4 rounded-t-2xl' : 'top-0'
          } h-6 bg-gradient-to-b ${FADE_TOP[tone]} z-10`}
        />
      )}

      {/* Bottom Fade */}
      {tone !== 'none' && canDown && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-x-0 ${
            framed ? 'bottom-3 sm:bottom-4 mx-3 sm:mx-4 rounded-b-2xl' : 'bottom-0'
          } h-8 bg-gradient-to-t ${FADE_BOTTOM[tone]} z-10`}
        />
      )}

      {/* Floating Scroll-to-Top Pill */}
      {showScrollTop && showTopBtn && (
        <button
          type="button"
          onClick={scrollToTop}
          aria-label="Cuộn về đầu danh sách"
          title="Lên đầu danh sách"
          className="absolute bottom-3 right-4 z-20 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-surface-elevated/95 hover:bg-accent-solid text-ink hover:text-white border border-border shadow-[var(--shadow-card)] text-[11px] font-semibold transition-colors duration-150 cursor-pointer"
        >
          <ArrowUp className="w-3.5 h-3.5" aria-hidden="true" />
          <span className="hidden sm:inline">Đầu danh sách</span>
        </button>
      )}
    </div>
  );
}
