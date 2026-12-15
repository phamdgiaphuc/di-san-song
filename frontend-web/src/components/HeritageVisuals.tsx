import React, { useEffect, useMemo, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import QRCode from 'qrcode';
import type { CraftCategory } from '../types/domain';

export const SUBTITLE_BY_CRAFT: Record<string, string> = {
  Gốm: 'Nghệ thuật đất & lửa',
  Dệt: 'Lụa tơ tằm truyền thống',
  'Nón lá': 'Khung tre & lá gồi',
  'Tò he': 'Bột gạo màu dân gian',
  'Tranh dân gian': 'Ván khắc gỗ & giấy điệp',
  'Mây tre đan': 'Nan tre chuốt tay tỉ mỉ',
  'Đúc đồng': 'Khuôn đất & chạm thúc đồng',
  'Sơn mài': 'Sơn then, vỏ trứng & thếp vàng',
  'Chạm khắc gỗ': 'Nét đục tinh xảo trên gỗ quý',
  'Làm hương': 'Hương trầm thảo mộc cổ truyền',
  'Làm giấy dó': 'Giấy dó thủ công bền trăm năm',
  'Đá mỹ nghệ': 'Điêu khắc đá cẩm thạch',
};

const TINT_BY_CRAFT: Record<string, [string, string]> = {
  Gốm: ['#F4DFCE', '#E2B492'],
  Dệt: ['#F0E2ED', '#D7B7CE'],
  'Nón lá': ['#F2E9C6', '#DEC98B'],
  'Tò he': ['#F7E0D4', '#ECBA9F'],
  'Tranh dân gian': ['#F4E4CE', '#E1BE8F'],
  'Mây tre đan': ['#EAE8C9', '#CBC78D'],
  'Đúc đồng': ['#F1DEC9', '#D6AA7E'],
  'Sơn mài': ['#EDDAD0', '#CF9F8A'],
  'Chạm khắc gỗ': ['#EDE0CD', '#CEB189'],
  'Làm hương': ['#ECE3D2', '#CFC0A1'],
  'Làm giấy dó': ['#F3EDDD', '#DDD0B2'],
  'Đá mỹ nghệ': ['#E7E4DD', '#C6BFB2'],
};

/** Brand emblem SVG inspired by traditional Vietnamese ceramic vase & bronze drum sun motif */
export function BrandSealIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8.5 4.5h7l-1.2 2.6c2.2 1.6 3.2 4 3.2 6.6 0 3.3-2.1 5.8-5.5 5.8s-5.5-2.5-5.5-5.8c0-2.6 1-5 3.2-6.6L8.5 4.5Z" />
      <path d="M8 13.5c1.3-.8 2.7-.8 4 0s2.7.8 4 0" />
      <circle cx="12" cy="10" r="1" fill="currentColor" stroke="none" />
    </svg>
  );
}

/** Distinct line-art motif for each craft category */
export function CraftGlyph({
  craft,
  className = 'w-5 h-5',
}: {
  craft?: CraftCategory | string;
  className?: string;
}) {
  switch (craft) {
    case 'Gốm':
      return <BrandSealIcon className={className} />;
    case 'Dệt':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M4 7h16M4 12h16M4 17h16" />
          <path d="M8 4v16M16 4v16" />
        </svg>
      );
    case 'Nón lá':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M3 17L12 5l9 12H3Z" />
          <path d="M6.5 12.5h11" />
          <path d="M8 17c1.2 2 2.6 3 4 3s2.8-1 4-3" />
        </svg>
      );
    case 'Tò he':
    case 'Sơn mài':
    case 'Tranh dân gian':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M12 3c4.97 0 9 3.58 9 8 0 2.5-1.5 4-3.5 4H15c-1.1 0-2 .9-2 2 0 1.66-1.34 3-3 3-4.42 0-7-3.58-7-8 0-4.97 4.03-9 9-9Z" />
          <circle cx="8.5" cy="10.5" r="1" fill="currentColor" />
          <circle cx="12.5" cy="8.5" r="1" fill="currentColor" />
          <circle cx="15.5" cy="10.5" r="1" fill="currentColor" />
        </svg>
      );
    default:
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <polygon points="12 3 15 9 21 12 15 15 12 21 9 15 3 12 9 9 12 3" />
          <circle cx="12" cy="12" r="2" />
        </svg>
      );
  }
}

function CraftWoodcutArtwork({ craft }: { craft?: CraftCategory | string }) {
  const subtitle = (craft && SUBTITLE_BY_CRAFT[craft]) || 'Làng nghề thủ công Việt Nam';
  const [from, to] = (craft && TINT_BY_CRAFT[craft]) || ['#F5EADE', '#E3CBB0'];
  return (
    <div
      className="relative w-full h-full flex flex-col items-center justify-center p-6 text-center select-none overflow-hidden"
      style={{ backgroundImage: `linear-gradient(135deg, ${from}, ${to})` }}
    >
      <div className="absolute inset-0 lattice opacity-75" aria-hidden="true" />
      <div className="absolute inset-3 rounded-xl border border-[#2C221A]/15 pointer-events-none" aria-hidden="true" />
      <div
        className="relative w-20 h-20 rounded-full bg-[#FFFDF8]/95 border-2 border-[#B33C1C] p-1.5 shadow-md"
        aria-hidden="true"
      >
        <div className="w-full h-full rounded-full border border-dashed border-[#B33C1C]/70 flex items-center justify-center text-[#B33C1C]">
          <CraftGlyph craft={craft} className="w-8 h-8" />
        </div>
      </div>
      <span className="relative mt-3.5 font-display text-lg font-bold text-[#231A13]">
        {craft || 'Làng nghề Việt'}
      </span>
      <span className="relative mt-0.5 text-xs font-medium text-[#5C4D40]">{subtitle}</span>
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
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );
}

/**
 * Authentic Vermilion Cinnabar Heritage Stamp Seal ("Ấn Triện Di Sản").
 */
export function HeritageStampSeal({
  title,
  location,
  size = 'md',
   tilted = false,
}: {
  title: string;
  location: string;
  size?: 'sm' | 'md' | 'lg';
  tilted?: boolean;
}) {
  const dim =
    size === 'sm'
      ? 'w-20 h-20'
      : size === 'lg'
        ? 'w-32 h-32'
        : 'w-28 h-28';

  return (
    <div
      className={`${dim} ${tilted ? '-rotate-6' : ''} relative rounded-full bg-surface border-[2.5px] border-accent p-1.5 shadow-[var(--shadow-card)] flex items-center justify-center select-none shrink-0 transition-transform duration-300 hover:rotate-0`}
      aria-label={`Con dấu Hộ chiếu Di sản ${title}`}
    >
      <div className="w-full h-full rounded-full border border-dashed border-accent/80 flex flex-col items-center justify-center text-center px-1.5 relative">
        <span className="text-[8px] font-bold tracking-[0.18em] text-accent uppercase leading-none">
          ★ ẤN DI SẢN ★
        </span>
        <span
          className={`font-display font-extrabold text-accent leading-tight mt-1 truncate max-w-full ${
            size === 'sm' ? 'text-xs' : size === 'lg' ? 'text-base' : 'text-sm'
          }`}
        >
          {title}
        </span>
        <span className="w-8 h-px bg-accent/35 my-1" aria-hidden="true" />
        <span
          className={`font-semibold text-ink-muted uppercase tracking-wider leading-none truncate max-w-full ${
            size === 'sm' ? 'text-[8px]' : 'text-[9px]'
          }`}
        >
          {location}
        </span>
      </div>
    </div>
  );
}

/**
 * Theme Switcher button ("Giấy Dó" Light <-> "Sơn Mài" Dark)
 */
export function ThemeToggleButton({ compact = false }: { compact?: boolean }) {
  const [dark, setDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.dataset.theme === 'dark';
  });

  useEffect(() => {
    const current = document.documentElement.dataset.theme === 'dark';
    setDark(current);
  }, []);

  const toggle = () => {
    const next = dark ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem('dss_theme', next);
    } catch {
      // ignore storage quota errors
    }
    setDark(!dark);
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={dark ? 'Chuyển sang giao diện Giấy Dó (Sáng)' : 'Chuyển sang giao diện Sơn Mài (Tối)'}
      title={dark ? 'Giao diện Sáng (Giấy Dó)' : 'Giao diện Tối (Sơn Mài)'}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-surface hover:border-accent text-ink-muted hover:text-ink transition-colors cursor-pointer shrink-0 ${
        compact ? 'w-10 h-10' : 'h-10 px-3 text-xs font-medium'
      }`}
    >
      {dark ? (
        <Sun className="w-4 h-4 text-gold" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4 text-accent" aria-hidden="true" />
      )}
      {!compact && <span className="hidden lg:inline">{dark ? 'Giấy Dó' : 'Sơn Mài'}</span>}
    </button>
  );
}

/**
 * Real scannable ISO/IEC 18004 QR Code rendered cleanly as crisp SVG.
 * Always rendered on pure white ground for 100% camera scan reliability in both light and dark modes.
 */
export function QrCodeSvg({
  value,
  size = 136,
  accent = '#1F1712',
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
      className="bg-white rounded-xl border border-border-warm shadow-xs"
    >
      <rect width={total} height={total} fill="#FFFFFF" />
      {rects}
    </svg>
  );
}
