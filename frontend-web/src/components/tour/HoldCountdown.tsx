import { useEffect, useState } from 'react';
import { Timer } from 'lucide-react';

export function HoldCountdown({ expiresAt }: { expiresAt: string }) {
  const [secs, setSecs] = useState(() =>
    Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
  );

  useEffect(() => {
    const id = setInterval(() => {
      setSecs(
        Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
      );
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
