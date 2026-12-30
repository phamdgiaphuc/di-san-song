// Lucian UX/UI Prompt #435 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#435
import React, { useEffect, useRef, useState } from 'react';
import './lucian-435.css';

export interface LucianToastProps {
  tone?: 'success' | 'error' | 'info' | 'warning';
  message: string;
  onClose?: () => void;
  durationMs?: number;
  className?: string;
}

export function LucianToast({
  tone = 'info',
  message,
  onClose,
  durationMs = 4500,
  className = '',
}: LucianToastProps) {
  const elRef = useRef<HTMLDivElement | null>(null);
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef<number>(durationMs);
  const startedAtRef = useRef<number>(Date.now());
  const timerRef = useRef<number | null>(null);
  const dragRef = useRef<{ active: boolean; startX: number; dx: number; last: Array<[number, number]> }>({
    active: false,
    startX: 0,
    dx: 0,
    last: [],
  });
  const [dragging, setDragging] = useState(false);

  const hasTimer = Boolean(onClose) && durationMs > 0;

  useEffect(() => {
    remainingRef.current = durationMs;
  }, [durationMs, message, tone]);

  useEffect(() => {
    if (!hasTimer || paused || !onClose) return;
    startedAtRef.current = Date.now();
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      onClose();
    }, Math.max(0, remainingRef.current));
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
        remainingRef.current = Math.max(
          300,
          remainingRef.current - (Date.now() - startedAtRef.current)
        );
      }
    };
  }, [hasTimer, paused, onClose, message, tone]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onClose || e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      dx: 0,
      last: [[e.clientX, e.timeStamp]],
    };
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore pointer capture failure
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d.active || !elRef.current) return;
    d.dx = e.clientX - d.startX;
    d.last.push([e.clientX, e.timeStamp]);
    if (d.last.length > 5) d.last.shift();
    elRef.current.style.setProperty('--x', `${d.dx.toFixed(1)}px`);
    elRef.current.style.setProperty('--o', String(Math.max(0.35, 1 - Math.abs(d.dx) / 320)));
  };

  const finishDrag = () => {
    const d = dragRef.current;
    if (!d.active) return;
    d.active = false;
    setDragging(false);
    const first = d.last[0];
    const last = d.last[d.last.length - 1];
    const velocity =
      first && last && last[1] > first[1] ? (last[0] - first[0]) / (last[1] - first[1]) : 0;
    if (onClose && (Math.abs(d.dx) > 80 || Math.abs(velocity) > 0.6)) {
      onClose();
      return;
    }
    if (elRef.current) {
      elRef.current.style.setProperty('--x', '0px');
      elRef.current.style.setProperty('--o', '1');
    }
    d.dx = 0;
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape' && onClose) {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };

  const toneClass =
    tone === 'error'
      ? 'tone-error'
      : tone === 'warning'
        ? 'tone-warning'
        : tone === 'info'
          ? 'tone-info'
          : '';

  return (
    <div className={`ux u435 ${className}`}>
      <div
        ref={elRef}
        role={tone === 'error' ? 'alert' : 'status'}
        aria-live={tone === 'error' ? 'assertive' : 'polite'}
        className={`u435-t ${toneClass} ${paused ? 'is-paused' : ''} ${dragging ? 'is-drag' : ''}`}
        onPointerEnter={() => setPaused(true)}
        onPointerLeave={() => setPaused(false)}
        onFocusCapture={() => setPaused(true)}
        onBlurCapture={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
            setPaused(false);
          }
        }}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={finishDrag}
        onKeyDown={handleKeyDown}
      >
        <span className="u435-ic" aria-hidden="true">
          <svg viewBox="0 0 24 24">
            {tone === 'success' ? (
              <path className="u435-draw" d="m6 12.5 4 4 8-9" />
            ) : tone === 'error' || tone === 'warning' ? (
              <>
                <path d="M12 7v6" />
                <circle cx="12" cy="17" r="1" fill="currentColor" stroke="none" />
              </>
            ) : (
              <>
                <circle cx="12" cy="7.5" r="1" fill="currentColor" stroke="none" />
                <path d="M12 11v6" />
              </>
            )}
          </svg>
        </span>
        <span className="u435-tx">{message}</span>
        {onClose && (
          <button
            type="button"
            className="u435-x"
            onClick={onClose}
            aria-label="Đóng thông báo"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        )}
        {hasTimer && (
          <span className="u435-pb" aria-hidden="true">
            <i key={`${tone}-${message}-${durationMs}`} style={{ animationDuration: `${durationMs}ms` }} />
          </span>
        )}
      </div>
    </div>
  );
}
