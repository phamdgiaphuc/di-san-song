import { useEffect, useState } from 'react';

export function HoldCountdown({ expiresAt }: { expiresAt: string }) {
  const [secs, setSecs] = useState(() =>
    Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
  );
  useEffect(() => {
    const id = setInterval(() => {
      setSecs(Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return (
    <span className="font-mono font-semibold text-warning-strong">
      {secs > 0 ? `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}` : 'Đã hết hạn'}
    </span>
  );
}
