// Lucian UX/UI Prompt #450 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#450
import React, { useEffect, useRef, useState } from 'react';
import './lucian-450.css';

export interface LucianBackToTopProps {
  bottomOffsetClass?: string;
  className?: string;
}

export function LucianBackToTop({
  bottomOffsetClass = 'bottom-20 right-4 lg:bottom-6 lg:right-6',
  className = '',
}: LucianBackToTopProps) {
  const [visible, setVisible] = useState(false);
  const [progress, setProgress] = useState(0);
  const [flying, setFlying] = useState(false);
  const flyTimerRef = useRef<number | null>(null);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    const update = () => {
      rafRef.current = null;
      const scrollY = window.scrollY || window.pageYOffset || 0;
      const maxScroll =
        document.documentElement.scrollHeight - window.innerHeight;
      const ratio = maxScroll > 0 ? Math.max(0, Math.min(1, scrollY / maxScroll)) : 0;
      setProgress(ratio);
      setVisible(scrollY >= 260);
    };

    const schedule = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(update);
    };

    update();
    window.addEventListener('scroll', schedule, { passive: true });
    window.addEventListener('resize', schedule, { passive: true });

    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
      if (flyTimerRef.current !== null) {
        window.clearTimeout(flyTimerRef.current);
      }
    };
  }, []);

  const handleClick = () => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!reduced) {
      setFlying(true);
      if (flyTimerRef.current !== null) window.clearTimeout(flyTimerRef.current);
      flyTimerRef.current = window.setTimeout(() => {
        flyTimerRef.current = null;
        setFlying(false);
      }, 720);
    }
    window.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <div className={`ux u450-wrap ${bottomOffsetClass} ${className}`}>
      <button
        type="button"
        onClick={handleClick}
        aria-label="Cuộn lên đầu trang"
        title="Lên đầu trang"
        tabIndex={visible ? 0 : -1}
        aria-hidden={!visible}
        className={`u450-top ${!visible ? 'is-hide' : ''} ${flying ? 'is-fly' : ''}`}
        style={{
          ['--p' as string]: progress.toFixed(3),
          ['--pd' as string]: '140ms',
        }}
      >
        <svg className="rg" viewBox="0 0 44 44" aria-hidden="true">
          <circle className="tr" cx="22" cy="22" r="19.5" />
          <circle className="pr" cx="22" cy="22" r="19.5" />
        </svg>
        <svg className="ar" viewBox="0 0 18 18" aria-hidden="true">
          <path d="M9 14.5V4M4.5 8 9 3.5 13.5 8" />
        </svg>
      </button>
    </div>
  );
}
