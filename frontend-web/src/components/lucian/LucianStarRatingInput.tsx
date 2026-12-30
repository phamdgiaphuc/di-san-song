// Lucian UX/UI Prompt #016 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#016
import React, { useEffect, useId, useRef, useState } from 'react';
import './lucian-016.css';

export interface LucianStarRatingInputProps {
  value: number;
  onChange: (next: number) => void;
  label?: string;
  className?: string;
}

const WORDS = [
  'Chạm sao để đánh giá',
  'Rất tệ',
  'Chưa hài lòng',
  'Tạm ổn',
  'Rất tốt',
  'Xuất sắc',
];

const COLORS = [
  'var(--ux-ink-3)',
  'var(--color-danger-strong)',
  'var(--color-warning-strong)',
  'var(--color-gold)',
  'var(--color-moss)',
  'var(--color-accent)',
];

const STAR_PATH =
  'M26 4.5l6.4 13.2 14.4 2-10.5 10.1 2.6 14.3L26 37.3l-12.9 6.8 2.6-14.3L5.2 19.7l14.4-2z';

export function LucianStarRatingInput({
  value,
  onChange,
  label = 'Đánh giá chất lượng buổi học:',
  className = '',
}: LucianStarRatingInputProps) {
  const gradId = `u016-g-${useId().replace(/:/g, '')}`;
  const [hoverVal, setHoverVal] = useState(0);
  const [popped, setPopped] = useState<number[]>([]);
  const timersRef = useRef<number[]>([]);
  const prevValRef = useRef<number>(value);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, []);

  const selectRating = (n: number) => {
    const clamped = Math.max(0, Math.min(5, n));
    if (clamped === value) return;
    const prev = prevValRef.current;
    prevValRef.current = clamped;
    onChange(clamped);

    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];

    if (clamped > prev) {
      const reduce =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (!reduce) {
        const added: number[] = [];
        for (let i = prev + 1; i <= clamped; i += 1) {
          added.push(i);
          const starIdx = i;
          const tOn = window.setTimeout(() => {
            setPopped((cur) => (cur.includes(starIdx) ? cur : [...cur, starIdx]));
            const tOff = window.setTimeout(() => {
              setPopped((cur) => cur.filter((x) => x !== starIdx));
            }, 620);
            timersRef.current.push(tOff);
          }, (i - prev - 1) * 70);
          timersRef.current.push(tOn);
        }
        if (added.length === 0) setPopped([]);
      }
    } else {
      setPopped([]);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      selectRating(value + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      selectRating(value - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      selectRating(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      selectRating(5);
    } else if (/^[1-5]$/.test(e.key)) {
      selectRating(Number(e.key));
    }
  };

  const safeVal = Math.max(0, Math.min(5, Math.round(value)));
  const activeColor = COLORS[safeVal];

  return (
    <div className={`ux u016 ${className}`}>
      {label && <p className="u016-q">{label}</p>}
      <div className="u016-row">
        <div
          className="u016-stars"
          role="slider"
          tabIndex={0}
          aria-label="Đánh giá số sao"
          aria-valuemin={0}
          aria-valuemax={5}
          aria-valuenow={safeVal}
          aria-valuetext={safeVal > 0 ? `${safeVal} sao, ${WORDS[safeVal]}` : 'Chưa đánh giá'}
          onPointerLeave={() => setHoverVal(0)}
          onKeyDown={handleKeyDown}
        >
          <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
            <defs>
              <linearGradient id={gradId} x1="0" y1="0" x2="0.6" y2="1">
                <stop offset="0" stopColor="#F5DC98" />
                <stop offset="0.58" stopColor="#D8A242" />
                <stop offset="1" stopColor="#B57E28" />
              </linearGradient>
            </defs>
          </svg>

          {[1, 2, 3, 4, 5].map((star) => {
            const isOn = star <= safeVal;
            const isPre = hoverVal >= star && star > safeVal;
            const isPop = popped.includes(star);
            return (
              <span
                key={star}
                className={`u016-s ${isOn ? 'is-on' : ''} ${isPre ? 'is-pre' : ''} ${isPop ? 'is-pop' : ''}`}
                onPointerEnter={() => setHoverVal(star)}
                onClick={() => selectRating(star)}
              >
                <svg viewBox="0 0 52 52" aria-hidden="true">
                  <path className="bg" d={STAR_PATH} strokeLinejoin="round" />
                  <path className="fg" d={STAR_PATH} style={{ fill: `url(#${gradId})` }} />
                </svg>
                {[0, 72, 144, 216, 288].map((deg) => (
                  <i key={deg} style={{ ['--a' as string]: `${deg}deg` }} aria-hidden="true" />
                ))}
              </span>
            );
          })}
        </div>
        <div className="u016-out" aria-live="polite">
          <span className="u016-score" style={{ color: safeVal > 0 ? activeColor : undefined }}>
            {safeVal.toFixed(1)}
          </span>
          <span className="u016-word" style={{ color: activeColor }}>
            {WORDS[safeVal]}
          </span>
        </div>
      </div>
    </div>
  );
}
