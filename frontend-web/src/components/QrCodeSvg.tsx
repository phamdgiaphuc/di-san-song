import React, { useMemo } from 'react';
import QRCode from 'qrcode';

/**
 * Real scannable ISO/IEC 18004 QR Code rendered cleanly as crisp SVG.
 * Always rendered on pure white ground for 100% camera scan reliability in both light and dark modes.
 */
export function QrCodeSvg({
  value,
  size = 136,
  accent = '#1F1712',
  label,
}: {
  value: string;
  size?: number;
  accent?: string;
  label?: string;
}) {
  const qr = useMemo(() => {
    try {
      return QRCode.create(value || 'DISANSONG', { errorCorrectionLevel: 'M' });
    } catch {
      return null;
    }
  }, [value]);

  if (!qr) {
    return null;
  }

  const count = qr.modules.size;
  const data = qr.modules.data;
  const margin = 2;
  const total = count + margin * 2;
  const rects: React.ReactNode[] = [];

  for (let r = 0; r < count; r++) {
    for (let c = 0; c < count; c++) {
      if (data[r * count + c]) {
        rects.push(
          <rect
            key={`${r}-${c}`}
            x={c + margin}
            y={r + margin}
            width={1}
            height={1}
            fill={accent}
          />
        );
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      role="img"
      aria-label={label || 'Mã QR xác thực'}
      className="bg-white rounded-xl border border-border-warm shadow-xs"
    >
      <rect width={total} height={total} fill="#FFFFFF" />
      {rects}
    </svg>
  );
}
