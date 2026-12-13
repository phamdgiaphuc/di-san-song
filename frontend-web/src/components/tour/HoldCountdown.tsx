import { useEffect, useRef, useState } from 'react';
import { Timer } from 'lucide-react';

export function HoldCountdown({
  expiresAt,
  onExpire,
}: {
  expiresAt: string;
  onExpire?: () => void;
}) {
  const [secs, setSecs] = useState(() =>
    Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
  );
  const firedRef = useRef(false);
  const onExpireRef = useRef(onExpire);
  onExpireRef.current = onExpire;

  useEffect(() => {
    firedRef.current = false;
    const compute = () =>
      Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
    const initial = compute();
    setSecs(initial);
    if (initial === 0) {
      firedRef.current = true;
      onExpireRef.current?.();
      return;
    }
    const id = setInterval(() => {
      const next = compute();
      setSecs(next);
      if (next === 0 && !firedRef.current) {
        firedRef.current = true;
        onExpireRef.current?.();
      }
    }, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  const urgent = secs > 0 && secs <= 180;

  return (
    <span
      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-mono text-xs font-bold tabular-nums border ${
        secs === 0
          ? 'bg-danger-soft text-danger border-danger-border/80'
          : urgent
            ? 'bg-danger-soft text-danger border-danger-border/80 animate-pulse'
            : 'bg-warning-soft text-warning-strong border-warning-border/80'
      }`}
    >
      <Timer className="w-3 h-3" aria-hidden="true" />
      {secs > 0
        ? `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`
        : 'Đã hết hạn'}
    </span>
  );
}
