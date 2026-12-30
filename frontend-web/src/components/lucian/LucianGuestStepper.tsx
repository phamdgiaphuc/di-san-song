// Lucian UX/UI Prompt #018 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#018
import React, { useEffect, useRef, useState } from 'react';
import './lucian-018.css';

export interface LucianGuestStepperProps {
  value: number;
  min?: number;
  max: number;
  onChange: (next: number) => void;
  ariaLabel?: string;
  className?: string;
}

const DIGITS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];

export function LucianGuestStepper({
  value,
  min = 1,
  max,
  onChange,
  ariaLabel = 'Số lượng khách',
  className = '',
}: LucianGuestStepperProps) {
  const safeMax = Math.max(min, max);
  const clamped = Math.max(min, Math.min(safeMax, value));
  const [shaking, setShaking] = useState(false);
  const shakeTimerRef = useRef<number | null>(null);
  const stepRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return () => {
      if (shakeTimerRef.current !== null) {
        window.clearTimeout(shakeTimerRef.current);
      }
    };
  }, []);

  const triggerShake = () => {
    setShaking(false);
    if (stepRef.current) {
      void stepRef.current.offsetWidth;
    }
    setShaking(true);
    if (shakeTimerRef.current !== null) {
      window.clearTimeout(shakeTimerRef.current);
    }
    shakeTimerRef.current = window.setTimeout(() => {
      shakeTimerRef.current = null;
      setShaking(false);
    }, 450);
  };

  const bump = (delta: number) => {
    const next = clamped + delta;
    if (next < min || next > safeMax) {
      triggerShake();
      return;
    }
    onChange(next);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      bump(1);
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      bump(-1);
    }
  };

  const showHundreds = safeMax >= 100 || clamped >= 100;
  const hundreds = Math.floor(clamped / 100) % 10;
  const tens = Math.floor((clamped % 100) / 10);
  const ones = clamped % 10;

  return (
    <div className={`ux u018 ${className}`}>
      <div
        ref={stepRef}
        className={`u018-step ${shaking ? 'is-shake' : ''}`}
        role="group"
        aria-label={ariaLabel}
        onKeyDown={handleKeyDown}
      >
        <button
          className="u018-b mi"
          type="button"
          aria-label="Giảm số khách"
          aria-disabled={clamped <= min}
          onClick={() => bump(-1)}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M5 10h10" />
          </svg>
        </button>

        <span className="u018-num" aria-live="polite" aria-atomic="true">
          <span className="u018-sr">{clamped} khách</span>
          {showHundreds && (
            <span
              className={`u018-col ${clamped < 100 ? 'is-hide' : ''}`}
              aria-hidden="true"
              style={{ transform: `translateY(${-hundreds * 28}px)` }}
            >
              {DIGITS.map((d) => (
                <span key={d}>{d}</span>
              ))}
            </span>
          )}
          <span
            className={`u018-col ${clamped < 10 ? 'is-hide' : ''}`}
            aria-hidden="true"
            style={{ transform: `translateY(${-tens * 28}px)` }}
          >
            {DIGITS.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </span>
          <span
            className="u018-col"
            aria-hidden="true"
            style={{ transform: `translateY(${-ones * 28}px)` }}
          >
            {DIGITS.map((d) => (
              <span key={d}>{d}</span>
            ))}
          </span>
        </span>

        <button
          className="u018-b pl"
          type="button"
          aria-label="Tăng số khách"
          aria-disabled={clamped >= safeMax}
          onClick={() => bump(1)}
        >
          <svg viewBox="0 0 20 20" aria-hidden="true">
            <path d="M10 5v10M5 10h10" />
          </svg>
        </button>
      </div>
    </div>
  );
}
