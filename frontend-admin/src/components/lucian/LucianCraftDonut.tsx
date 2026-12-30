// Lucian UX/UI Prompt #097 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#097
import React, { useEffect, useMemo, useRef, useState } from 'react';
import './lucian-097.css';

export interface CraftDonutDatum {
  craft: string;
  bookings: number;
  guests: number;
  gross: number;
}

export interface LucianCraftDonutProps {
  crafts: CraftDonutDatum[];
  totalGross: number;
  formatVND: (amount: number) => string;
  formatCompactVND: (amount: number) => string;
  className?: string;
}

const CHART_PALETTE = [
  '#52664B', // moss
  '#8F292D', // lacquer crimson
  '#B58A45', // antique gold highlight
  '#1B4D7A', // info blue
  '#9A7230', // deep gold
  '#777166', // warm stone
];

const R = 80;
const C = 2 * Math.PI * R;
const GAP = 3;

export function LucianCraftDonut({
  crafts,
  totalGross,
  formatVND,
  formatCompactVND,
  className = '',
}: LucianCraftDonutProps) {
  const [enabled, setEnabled] = useState<boolean[]>(() => crafts.map(() => true));
  const [fractions, setFractions] = useState<number[]>(() => crafts.map(() => 0));
  const [activeIdx, setActiveIdx] = useState<number>(-1);
  const [shownTotal, setShownTotal] = useState<number>(totalGross);
  const [swapTick, setSwapTick] = useState(0);
  const [shakeIdx, setShakeIdx] = useState<number | null>(null);

  const frRef = useRef<number[]>(crafts.map(() => 0));
  const shownTotalRef = useRef<number>(totalGross);
  const morphRafRef = useRef<number | null>(null);
  const totalRafRef = useRef<number | null>(null);
  const shakeTimerRef = useRef<number | null>(null);
  const mountedOnceRef = useRef(false);

  const craftsKey = useMemo(
    () => crafts.map((c) => `${c.craft}:${c.gross}`).join('|'),
    [crafts]
  );

  // Reset enabled array whenever the dataset shape changes
  useEffect(() => {
    const nextEnabled = crafts.map(() => true);
    setEnabled(nextEnabled);
    setActiveIdx(-1);
    const nextZero = crafts.map(() => 0);
    frRef.current = nextZero;
    setFractions(nextZero);
    mountedOnceRef.current = false;
  }, [craftsKey, crafts.length]);

  useEffect(() => {
    return () => {
      if (morphRafRef.current !== null) window.cancelAnimationFrame(morphRafRef.current);
      if (totalRafRef.current !== null) window.cancelAnimationFrame(totalRafRef.current);
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
    };
  }, []);

  const enabledTotal = useMemo(
    () =>
      crafts.reduce(
        (sum, d, i) => sum + (enabled[i] !== false ? Math.max(0, d.gross) : 0),
        0
      ),
    [crafts, enabled]
  );

  const allTotal = useMemo(
    () => Math.max(totalGross, crafts.reduce((s, d) => s + Math.max(0, d.gross), 0)),
    [crafts, totalGross]
  );

  // Morph slice fractions smoothly whenever enabled set or data changes
  useEffect(() => {
    if (crafts.length === 0) return;
    if (morphRafRef.current !== null) window.cancelAnimationFrame(morphRafRef.current);

    const safeTotal = Math.max(1, enabledTotal);
    const to = crafts.map((d, i) =>
      enabled[i] !== false && enabledTotal > 0 ? Math.max(0, d.gross) / safeTotal : 0
    );
    const from = frRef.current.length === crafts.length
      ? frRef.current.slice()
      : crafts.map(() => 0);

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const stagger = !mountedOnceRef.current;
    mountedOnceRef.current = true;

    if (reduced) {
      frRef.current = to;
      setFractions(to);
      return;
    }

    const t0 = performance.now();
    const dur = stagger ? 950 : 520;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      const next = from.map((v, i) => {
        const kk = stagger
          ? Math.max(0, Math.min(1, (k - i * 0.08) / 0.62))
          : k;
        const e = kk < 0.5 ? 4 * kk * kk * kk : 1 - Math.pow(-2 * kk + 2, 3) / 2;
        return v + (to[i] - v) * e;
      });
      frRef.current = next;
      setFractions(next);
      if (k < 1) {
        morphRafRef.current = window.requestAnimationFrame(step);
      } else {
        morphRafRef.current = null;
      }
    };
    morphRafRef.current = window.requestAnimationFrame(step);
  }, [crafts, enabled, enabledTotal]);

  // Roll center total smoothly
  useEffect(() => {
    if (activeIdx >= 0) return;
    if (totalRafRef.current !== null) window.cancelAnimationFrame(totalRafRef.current);

    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) {
      shownTotalRef.current = enabledTotal;
      setShownTotal(enabledTotal);
      return;
    }

    const from = shownTotalRef.current;
    const to = enabledTotal;
    const t0 = performance.now();
    const dur = 540;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = 1 - Math.pow(1 - k, 3);
      const val = from + (to - from) * e;
      shownTotalRef.current = val;
      setShownTotal(val);
      if (k < 1) {
        totalRafRef.current = window.requestAnimationFrame(step);
      } else {
        totalRafRef.current = null;
      }
    };
    totalRafRef.current = window.requestAnimationFrame(step);
  }, [enabledTotal, activeIdx]);

  const handleFocus = (idx: number) => {
    if (idx === activeIdx) return;
    setActiveIdx(idx);
    setSwapTick((t) => t + 1);
  };

  const handleToggle = (idx: number) => {
    const activeCount = enabled.filter(Boolean).length;
    if (enabled[idx] && activeCount <= 1) {
      setShakeIdx(idx);
      if (shakeTimerRef.current !== null) window.clearTimeout(shakeTimerRef.current);
      shakeTimerRef.current = window.setTimeout(() => {
        shakeTimerRef.current = null;
        setShakeIdx(null);
      }, 320);
      return;
    }
    const nextEnabled = enabled.map((v, i) => (i === idx ? !v : v));
    setEnabled(nextEnabled);
    setActiveIdx(nextEnabled[idx] ? idx : -1);
    setSwapTick((t) => t + 1);
  };

  const activeCount = enabled.filter(Boolean).length;
  const focusedItem =
    activeIdx >= 0 && enabled[activeIdx] && crafts[activeIdx]
      ? crafts[activeIdx]
      : null;

  const segments = useMemo(() => {
    let acc = 0;
    return crafts.map((d, i) => {
      const len = (fractions[i] || 0) * C;
      const vis = len > 0.5 ? Math.max(0, len - GAP) : 0;
      const dashOffset = -acc - GAP / 2;
      const midAngle = ((acc + len / 2) / C) * Math.PI * 2;
      const isFocused = i === activeIdx && enabled[i];
      const tx = isFocused ? Math.cos(midAngle) * 7 : 0;
      const ty = isFocused ? Math.sin(midAngle) * 7 : 0;
      acc += len;
      return {
        datum: d,
        color: CHART_PALETTE[i % CHART_PALETTE.length],
        vis,
        dashOffset,
        tx,
        ty,
        isFocused,
        isEnabled: enabled[i] !== false,
      };
    });
  }, [crafts, fractions, activeIdx, enabled]);

  const centerTitle = focusedItem
    ? focusedItem.craft
    : activeCount === crafts.length
      ? 'Tổng GMV'
      : `Đã chọn ${activeCount} nghề`;
  const centerValue = focusedItem
    ? formatCompactVND(focusedItem.gross)
    : formatCompactVND(shownTotal);
  const centerSub = focusedItem
    ? `${enabledTotal > 0 ? Math.round((focusedItem.gross / enabledTotal) * 100) : 0}% tổng GMV`
    : activeCount === crafts.length
      ? `${crafts.length} nhóm nghề`
      : `trên ${formatCompactVND(allTotal)}`;

  return (
    <div className={`ux u097 ${focusedItem ? 'has' : ''} ${className}`}>
      <div className="u097-dn" onPointerLeave={() => handleFocus(-1)}>
        <svg viewBox="0 0 216 216" aria-hidden="true">
          <circle className="u097-trk" cx={108} cy={108} r={R} />
          {segments.map((seg, i) => (
            <circle
              key={seg.datum.craft}
              className={`u097-sg ${seg.isFocused ? 'on' : ''}`}
              cx={108}
              cy={108}
              r={R}
              style={{
                stroke: seg.color,
                transform: seg.isFocused
                  ? `translate(${seg.tx.toFixed(2)}px, ${seg.ty.toFixed(2)}px)`
                  : undefined,
              }}
              strokeDasharray={`${seg.vis.toFixed(2)} ${C.toFixed(2)}`}
              strokeDashoffset={seg.dashOffset.toFixed(2)}
              onPointerEnter={() => handleFocus(i)}
              onClick={() => handleToggle(i)}
            >
              <title>{`${seg.datum.craft}: ${formatVND(seg.datum.gross)}`}</title>
            </circle>
          ))}
        </svg>

        <div key={swapTick} className="u097-c sw" aria-live="polite">
          <small>{centerTitle}</small>
          <b title={focusedItem ? formatVND(focusedItem.gross) : formatVND(shownTotal)}>
            {centerValue}
          </b>
          <span>{centerSub}</span>
        </div>
      </div>

      <div
        className="u097-lg heritage-scroll"
        role="group"
        aria-label="Chọn nhóm nghề để lọc biểu đồ"
        onPointerLeave={() => handleFocus(-1)}
      >
        {segments.map((seg, i) => (
          <button
            key={seg.datum.craft}
            type="button"
            className={`u097-it ${seg.isFocused ? 'on' : ''} ${shakeIdx === i ? 'is-shake' : ''}`}
            style={{ ['--c' as string]: seg.color }}
            aria-pressed={seg.isEnabled}
            aria-label={`${seg.datum.craft} ${formatVND(seg.datum.gross)}, ${
              seg.isEnabled ? 'đang hiển thị' : 'đang ẩn'
            }`}
            onPointerEnter={() => handleFocus(i)}
            onFocus={() => handleFocus(i)}
            onBlur={() => handleFocus(-1)}
            onClick={() => handleToggle(i)}
          >
            <i aria-hidden="true" />
            <span>{seg.datum.craft}</span>
            <small>{formatCompactVND(seg.datum.gross)}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
