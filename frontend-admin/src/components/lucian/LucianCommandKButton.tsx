// Lucian UX/UI Prompt #471 · MIT License (c) 2026 Seokwoooo · https://lucianlabs.dev/uxui-prompt/#471
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import './lucian-471.css';

export interface LucianCommandKButtonProps {
  onTrigger: () => void;
  label?: string;
  className?: string;
}

function detectMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const plat =
    (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform ||
    navigator.platform ||
    navigator.userAgent ||
    '';
  return /mac|iphone|ipad|ipod/i.test(plat);
}

export function LucianCommandKButton({
  onTrigger,
  label = 'Tìm lệnh...',
  className = '',
}: LucianCommandKButtonProps) {
  const mac = useMemo(() => detectMac(), []);
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const ksRef = useRef<HTMLSpanElement | null>(null);
  const [modDown, setModDown] = useState(false);
  const [keyDown, setKeyDown] = useState(false);
  const [ask, setAsk] = useState(false);
  const [btnDown, setBtnDown] = useState(false);
  const [hit, setHit] = useState(false);
  const [pop, setPop] = useState(false);
  const [ripples, setRipples] = useState<Array<{ id: number; x: number; y: number }>>([]);
  const timersRef = useRef<number[]>([]);
  const nextRippleIdRef = useRef(0);
  const modHeldRef = useRef(false);

  const later = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      timersRef.current = timersRef.current.filter((x) => x !== id);
      fn();
    }, ms);
    timersRef.current.push(id);
    return id;
  }, []);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, []);

  const answer = useCallback(() => {
    const btn = btnRef.current;
    const ks = ksRef.current;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    if (btn && ks && !reduced) {
      const br = btn.getBoundingClientRect();
      const kr = ks.getBoundingClientRect();
      const x = kr.width > 0 ? kr.left + kr.width / 2 - br.left : br.width / 2;
      const y = kr.height > 0 ? kr.top + kr.height / 2 - br.top : br.height / 2;
      const id = ++nextRippleIdRef.current;
      setRipples((prev) => [...prev, { id, x, y }]);
      later(() => {
        setRipples((prev) => prev.filter((r) => r.id !== id));
      }, 780);
    }

    setPop(false);
    if (btn) void btn.offsetWidth;
    setHit(true);
    if (!reduced) setPop(true);
    later(() => setHit(false), 420);
    later(() => setPop(false), 580);
  }, [later]);

  const chord = useCallback(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    setAsk(false);
    setModDown(true);
    later(() => {
      setKeyDown(true);
      answer();
      later(() => {
        setKeyDown(false);
        if (!modHeldRef.current) setModDown(false);
      }, reduced ? 100 : 170);
    }, reduced ? 0 : 60);
  }, [answer, later]);

  useEffect(() => {
    const isMod = (e: KeyboardEvent) =>
      e.key === 'Meta' || e.key === 'Control' || e.key === 'OS';

    const onKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement as HTMLElement | null;
      const typing =
        active &&
        (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName));

      if (isMod(e)) {
        if (!e.repeat && !typing) {
          modHeldRef.current = true;
          setModDown(true);
          setAsk(true);
        }
        return;
      }

      if (
        (e.metaKey || e.ctrlKey) &&
        e.key.toLowerCase() === 'k' &&
        !e.altKey &&
        !e.shiftKey &&
        !e.repeat
      ) {
        // Only play the keycap feedback animation; AdminLayout opens the palette.
        chord();
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (isMod(e)) {
        modHeldRef.current = false;
        setAsk(false);
        setModDown(false);
      }
    };

    const onBlur = () => {
      modHeldRef.current = false;
      setAsk(false);
      setModDown(false);
      setKeyDown(false);
      setBtnDown(false);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [chord]);

  return (
    <span className={`ux u471 ${className}`}>
      <button
        ref={btnRef}
        type="button"
        aria-label="Mở bảng lệnh nhanh (Ctrl+K)"
        title="Bảng lệnh nhanh (Ctrl+K)"
        aria-keyshortcuts={mac ? 'Meta+K' : 'Control+K'}
        className={`u471-b ${btnDown ? 'is-down' : ''} ${hit ? 'is-hit' : ''} ${pop ? 'is-pop' : ''}`}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          setBtnDown(true);
          setModDown(true);
          later(() => setKeyDown(true), 45);
        }}
        onPointerUp={() => {
          setBtnDown(false);
          setKeyDown(false);
          later(() => {
            if (!modHeldRef.current) setModDown(false);
          }, 40);
        }}
        onPointerLeave={() => {
          setBtnDown(false);
          setKeyDown(false);
          if (!modHeldRef.current) setModDown(false);
        }}
        onPointerCancel={() => {
          setBtnDown(false);
          setKeyDown(false);
          if (!modHeldRef.current) setModDown(false);
        }}
        onClick={(e) => {
          if (e.detail === 0) chord();
          else answer();
          onTrigger();
        }}
      >
        {ripples.map((r) => (
          <span
            key={r.id}
            className="u471-rp"
            style={{ left: r.x, top: r.y }}
            aria-hidden="true"
          />
        ))}
        <svg className="u471-ic" viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="10.5" cy="10.5" r="6.5" />
          <path d="m15.5 15.5 4.5 4.5" />
        </svg>
        <span className="u471-l">{label}</span>
        <span ref={ksRef} className="u471-ks" aria-hidden="true">
          <kbd className={`u471-k ${mac ? '' : 'is-wide'} ${modDown ? 'is-down' : ''}`}>
            <span className="u471-t">{mac ? '⌘' : 'Ctrl'}</span>
          </kbd>
          <kbd className={`u471-k ${keyDown ? 'is-down' : ''} ${ask ? 'is-ask' : ''}`}>
            <span className="u471-t">K</span>
          </kbd>
        </span>
      </button>
    </span>
  );
}
