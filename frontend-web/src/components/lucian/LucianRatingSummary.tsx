// Lucian UX/UI Prompt #446 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#446
import React, { useEffect, useMemo, useRef, useState } from 'react';
import './lucian-446.css';

export interface LucianRatingSummaryProps {
  ratings: number[];
  className?: string;
}

const STAR_SHAPE =
  'M9 1.3l2.3 4.8 5.2.7-3.8 3.6.9 5.2L9 13.1l-4.6 2.5.9-5.2L1.5 6.8l5.2-.7z';

export function LucianRatingSummary({
  ratings,
  className = '',
}: LucianRatingSummaryProps) {
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [inView, setInView] = useState(false);
  const [displayAvg, setDisplayAvg] = useState(0);
  const [hoveredStar, setHoveredStar] = useState<number | null>(null);

  const { total, avg, dist, maxBucket, cutPx } = useMemo(() => {
    const counts = [0, 0, 0, 0, 0]; // 5, 4, 3, 2, 1
    let sum = 0;
    let valid = 0;
    for (const raw of ratings) {
      const n = Number(raw);
      if (!Number.isFinite(n)) continue;
      const bucket = Math.max(1, Math.min(5, Math.round(n)));
      counts[5 - bucket] += 1;
      sum += n;
      valid += 1;
    }
    const average = valid > 0 ? sum / valid : 0;
    const half = Math.round(average * 2) / 2;
    const whole = Math.floor(half);
    const fillW = whole * 20.75 + (half - whole) * 18;
    return {
      total: valid,
      avg: average,
      dist: counts,
      maxBucket: Math.max(1, ...counts),
      cutPx: Math.max(0, 101 - fillW),
    };
  }, [ratings]);

  useEffect(() => {
    const el = rootRef.current;
    if (!el || total === 0) return;

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let started = false;
    const play = () => {
      if (started) return;
      started = true;
      setInView(true);
      if (reduced) {
        setDisplayAvg(avg);
        return;
      }
      const t0 = performance.now();
      const dur = 1000;
      const step = (t: number) => {
        const k = Math.min(1, (t - t0) / dur);
        const eased = 1 - Math.pow(1 - k, 3);
        setDisplayAvg(avg * eased);
        if (k < 1) {
          rafId = window.requestAnimationFrame(step);
        }
      };
      rafId = window.requestAnimationFrame(step);
    };

    if (typeof IntersectionObserver === 'undefined') {
      play();
      return () => {
        if (rafId) window.cancelAnimationFrame(rafId);
      };
    }

    const io = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          io.disconnect();
          play();
        }
      },
      { threshold: 0.25 }
    );
    io.observe(el);

    return () => {
      io.disconnect();
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [avg, total]);

  if (total === 0) return null;

  const starPaths = [0, 1, 2, 3, 4].map((k) => (
    <path key={k} transform={`translate(${k * 20.75} 0)`} d={STAR_SHAPE} />
  ));

  return (
    <div
      ref={rootRef}
      className={`ux u446 ${inView ? 'is-in' : ''} ${className}`}
    >
      <div className="u446-w">
        <div className="u446-avg">
          <span className="u446-n" aria-hidden="true">
            {displayAvg.toFixed(1)}
          </span>
          <span
            className="u446-st"
            role="img"
            aria-label={`Đánh giá trung bình ${avg.toFixed(1)} trên 5 sao`}
            style={{ ['--cut' as string]: `${cutPx.toFixed(2)}px` }}
          >
            <svg className="bs" viewBox="0 0 101 18" aria-hidden="true">
              {starPaths}
            </svg>
            <svg className="fl" viewBox="0 0 101 18" aria-hidden="true">
              {starPaths}
            </svg>
          </span>
          <span className="u446-dt">
            {total.toLocaleString('vi-VN')} đánh giá
          </span>
        </div>

        <ul
          className={`u446-ls ${hoveredStar !== null ? 'is-hov' : ''}`}
          aria-label="Phân bổ đánh giá theo số sao"
          onPointerLeave={() => setHoveredStar(null)}
        >
          {dist.map((count, k) => {
            const star = 5 - k;
            const pct = Math.round((count / total) * 100);
            const ratio = count / maxBucket;
            const isOn = hoveredStar === star;
            return (
              <li
                key={star}
                className={`u446-row ${isOn ? 'is-on' : ''}`}
                tabIndex={0}
                aria-label={`${star} sao: ${count} đánh giá, ${pct}%`}
                onPointerEnter={() => setHoveredStar(star)}
                onFocus={() => setHoveredStar(star)}
                onBlur={() => setHoveredStar(null)}
              >
                <span aria-hidden="true">
                  {star}
                  <svg viewBox="0 0 18 18">
                    <path d={STAR_SHAPE} />
                  </svg>
                </span>
                <span className="u446-bar" aria-hidden="true">
                  <i
                    style={{
                      ['--k' as string]: k,
                      ['--p' as string]: ratio.toFixed(3),
                    }}
                  />
                </span>
                <span className="u446-v" aria-hidden="true">
                  <b>{pct}%</b>
                  <em>{count.toLocaleString('vi-VN')}</em>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
