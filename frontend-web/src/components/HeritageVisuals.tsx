import React, { useMemo, useState } from 'react';
import QRCode from 'qrcode';
import type { CraftCategory } from '../types/domain';

const SUBTITLE_BY_CRAFT: Record<string, string> = {
  Gốm: 'Nghệ thuật đất & lửa',
  Dệt: 'Lụa tơ tằm truyền thống',
  'Nón lá': 'Khung tre & lá gồi',
  'Tò he': 'Bột gạo màu dân gian',
  'Tranh dân gian': 'Ván khắc gỗ & giấy điệp',
  'Mây tre đan': 'Nan tre chuốt tay tỉ mỉ',
  'Đúc đồng': 'Khuôn đất & chạm thúc đồng',
  'Sơn mài': 'Sơn then, vỏ trứng & mài nước',
  'Chạm khắc gỗ': 'Nét đục tinh xảo trên gỗ mít',
  'Làm hương': 'Hương trầm thảo mộc cổ truyền',
  'Làm giấy dó': 'Giấy dó thủ công bền trăm năm',
  'Đá mỹ nghệ': 'Điêu khắc đá cẩm thạch',
};

// Warm, craft-specific tints so a missing photo still reads as intentional, not broken.
const TINT_BY_CRAFT: Record<string, [string, string]> = {
  Gốm: ['#F6E3D3', '#E9C3A6'],
  Dệt: ['#F1E4EE', '#DDC3D6'],
  'Nón lá': ['#F3EBCB', '#E2D39A'],
  'Tò he': ['#F8E4D9', '#F0C4AE'],
  'Tranh dân gian': ['#F5E6D3', '#E6C79F'],
  'Mây tre đan': ['#EDEBCF', '#D3D09B'],
  'Đúc đồng': ['#F3E1CF', '#DDB68F'],
  'Sơn mài': ['#EFDDD3', '#D6AF9C'],
  'Chạm khắc gỗ': ['#EFE2D0', '#D5BB97'],
  'Làm hương': ['#EEE5D5', '#D6C8AC'],
  'Làm giấy dó': ['#F4EEDF', '#E1D6BC'],
  'Đá mỹ nghệ': ['#E9E6E0', '#CCC6BA'],
};

function CraftWoodcutArtwork({ craft }: { craft?: CraftCategory | string }) {
  const subtitle = (craft && SUBTITLE_BY_CRAFT[craft]) || 'Làng nghề Việt Nam';
  const [from, to] = (craft && TINT_BY_CRAFT[craft]) || ['#F6EBDD', '#E8D6BC'];
  return (
    <div
      className="relative w-full h-full flex flex-col items-center justify-center p-5 text-center select-none overflow-hidden"
      style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      <div className="absolute inset-0 lattice opacity-70" aria-hidden="true" />
      <div
        className="relative w-20 h-20 rounded-full bg-[#FFFDF8]/90 border-2 border-[#AD421E] p-1 shadow-sm"
        aria-hidden="true"
      >
        <div className="w-full h-full rounded-full border border-dashed border-[#AD421E]/70 flex items-center justify-center">
          <svg viewBox="0 0 24 24" className="w-8 h-8 fill-none stroke-[#AD421E]" strokeWidth="1.8">
            <path d="M7 10c0-3 2-5 5-5s5 2 5 5c0 4-2 7-2 9H9c0-2-2-5-2-9Z" />
            <path d="M9 19h6" />
          </svg>
        </div>
      </div>
      <span className="relative mt-3 font-display text-base font-semibold text-[#2C221A]">
        {craft || 'Làng nghề'}
      </span>
      <span className="relative mt-0.5 text-xs text-[#6C5E52]">{subtitle}</span>
    </div>
  );
}

export function CraftImage({
  src,
  alt,
  className = '',
  craft,
}: {
  src?: string;
  alt: string;
  className?: string;
  craft?: CraftCategory | string;
}) {
  const [failed, setFailed] = useState(false);

  if (failed || !src) {
    return <CraftWoodcutArtwork craft={craft} />;
  }

  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

export function HeritageStampSeal({
  title,
  location,
  size = 'md',
}: {
  title: string;
  location: string;
  size?: 'sm' | 'md' | 'lg';
}) {
  const dim = size === 'sm' ? 'w-20 h-20' : size === 'lg' ? 'w-32 h-32' : 'w-28 h-28';
  return (
    <div
      className={`${dim} rounded-full bg-[#FFFDF8] border-2 border-[#AD421E] p-1 shadow-md flex items-center justify-center select-none`}
      aria-label={`Con dấu Hộ chiếu Di sản ${title}`}
    >
      <div className="w-full h-full rounded-full border border-dashed border-[#AD421E]/75 flex flex-col items-center justify-center text-center px-1.5">
        <span className="text-[9px] font-semibold tracking-[0.12em] text-[#AD421E] uppercase leading-none">
          Hộ chiếu
        </span>
        <span className="font-display font-bold text-sm text-[#AD421E] leading-tight mt-0.5 truncate max-w-full">
          Di sản
        </span>
        <span className="text-[10px] font-medium text-[#2C221A] leading-tight mt-0.5 truncate max-w-full">
          {title}
        </span>
        {size === 'lg' && (
          <span className="text-[8px] text-[#6C5E52] leading-tight truncate max-w-full">
            {location}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * Real scannable ISO/IEC 18004 QR Code rendered cleanly as crisp SVG.
 */
export function QrCodeSvg({
  value,
  size = 136,
  accent = '#2C221A',
}: {
  value: string;
  size?: number;
  accent?: string;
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
      aria-label={`Mã QR ${value}`}
      className="bg-white rounded-lg border border-[#E4DAC9]"
    >
      <rect width={total} height={total} fill="#FFFFFF" />
      {rects}
    </svg>
  );
}
