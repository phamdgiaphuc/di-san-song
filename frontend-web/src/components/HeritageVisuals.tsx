import React, { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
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

/** Signature Vietnamese Lotus line-art logo mark from ref-2.png / ref-1.png */
export function LotusLogoIcon({ className = 'w-9 h-9' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 36"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* Center petal */}
      <path d="M24 5C19.5 11.5 18.8 19.5 24 27C29.2 19.5 28.5 11.5 24 5Z" />
      {/* Inner side petals */}
      <path d="M22.5 26.8C16.2 22.8 13.2 15.8 14.5 9.8C18.4 11.4 21.4 16 22.5 26.8Z" />
      <path d="M25.5 26.8C31.8 22.8 34.8 15.8 33.5 9.8C29.6 11.4 26.6 16 25.5 26.8Z" />
      {/* Outer side petals */}
      <path d="M20.8 27.4C12.8 26.2 6.8 21.2 5.5 15.6C10.5 15.4 15.8 18.8 20.8 27.4Z" />
      <path d="M27.2 27.4C35.2 26.2 41.2 21.2 42.5 15.6C37.5 15.4 32.2 18.8 27.2 27.4Z" />
      {/* Base cradle curve */}
      <path d="M10.5 29.8C15 32.2 19.5 32.8 24 32.8C28.5 32.8 33 32.2 37.5 29.8" />
    </svg>
  );
}

/** Decorative temple roof & swirling cloud line motif for burgundy heritage banners (ref-1.png) */
export function TempleCloudMotif({ className = 'w-full h-full' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 640 120"
      fill="none"
      className={className}
      preserveAspectRatio="xMidYMax slice"
      aria-hidden="true"
    >
      {/* Left auspicious clouds */}
      <g stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.4" strokeLinecap="round">
        <path d="M-10 88c18-10 38-8 50 4 10-8 26-8 36 2 8-4 18-3 26 4" />
        <path d="M18 68c10-7 22-6 30 2 6-5 15-4 20 2" />
        <path d="M40 96c8-3 16-2 22 3" />
      </g>
      {/* Right auspicious clouds & traditional pagoda eaves */}
      <g stroke="currentColor" strokeOpacity="0.24" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M398 92c14-10 32-10 46 2 10-9 26-9 36 1 12-7 26-4 34 6" />
        <path d="M452 72c10-6 22-5 30 2" />
        {/* Stylized temple silhouette */}
        <path d="M510 56c18-2 36-10 52-24 16 14 34 22 52 24" />
        <path d="M524 62h76" />
        <path d="M500 78c20-2 42-9 62-20 20 11 42 18 62 20" />
        <path d="M532 78v34M548 78v34M576 78v34M592 78v34" />
        <path d="M518 112h88" />
        {/* Curved roof finials */}
        <path d="M508 56c-4-3-6-7-5-11M616 56c4-3 6-7 5-11" />
        <path d="M562 32v-9M556 26h12" />
      </g>
    </svg>
  );
}

/** Minimalist river & traditional boat line-art motif for footer right corner (ref-2.png) */
export function RiverBoatMotif({ className = 'w-64 h-24' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 280 96"
      fill="none"
      className={className}
      aria-hidden="true"
    >
      {/* Distant misty hills */}
      <path
        d="M0 64 Q45 34 95 52 T190 46 Q235 30 280 56 V96 H0 Z"
        fill="currentColor"
        fillOpacity="0.06"
      />
      <path
        d="M110 66 Q160 40 215 58 Q248 48 280 62 V96 H110 Z"
        fill="currentColor"
        fillOpacity="0.09"
      />
      {/* Water horizon ripples */}
      <g stroke="currentColor" strokeOpacity="0.22" strokeWidth="1.2" strokeLinecap="round">
        <path d="M18 76h58M92 76h36M148 76h104" />
        <path d="M44 84h42M112 84h72M202 84h48" />
      </g>
      {/* Traditional wooden sampan boat */}
      <g stroke="currentColor" strokeOpacity="0.52" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
        <path d="M156 71c16 4 46 4 64 0l7-6c-12 2-24 2-38 2s-28 0-40-2l7 6Z" fill="currentColor" fillOpacity="0.18" />
        {/* Canopy roof */}
        <path d="M174 65c2-11 10-16 18-16s14 5 16 16" fill="currentColor" fillOpacity="0.14" />
        {/* Boatman with conical hat */}
        <path d="M159 54l7-5 7 5h-14Z" fill="currentColor" fillOpacity="0.3" />
        <path d="M166 55v10M162 60l-14 14" />
      </g>
      {/* Subtle birds */}
      <g stroke="currentColor" strokeOpacity="0.32" strokeWidth="1.2" strokeLinecap="round">
        <path d="M88 30c4-3 8-3 10 0 3-3 7-3 10 0" />
        <path d="M114 23c3-2 6-2 7 0 2-2 5-2 7 0" />
      </g>
    </svg>
  );
}

/** Graceful Conical Hat & Lotus botanical illustration for Auth/Hero side panels (ref-1.png) */
export function ConicalHatLotusArtwork({ className = 'w-full h-full' }: { className?: string }) {
  return (
    <svg viewBox="0 0 320 260" fill="none" className={className} aria-hidden="true">
      {/* Warm sun halo */}
      <circle cx="160" cy="110" r="78" fill="#D8A242" fillOpacity="0.14" />
      <circle cx="160" cy="110" r="56" stroke="#D8A242" strokeOpacity="0.3" strokeWidth="1.2" strokeDasharray="4 4" />
      {/* Conical hat (Nón lá) */}
      <path
        d="M66 138L160 54L254 138C228 150 194 156 160 156C126 156 92 150 66 138Z"
        fill="#F0E2C2"
        stroke="#8F6314"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      {/* Woven ribs */}
      <g stroke="#8F6314" strokeOpacity="0.35" strokeWidth="1">
        <path d="M160 54L104 148" />
        <path d="M160 54L132 154" />
        <path d="M160 54L160 156" />
        <path d="M160 54L188 154" />
        <path d="M160 54L216 148" />
        <path d="M84 122C116 134 204 134 236 122" />
        <path d="M108 100C132 110 188 110 212 100" />
        <path d="M132 78C146 84 174 84 188 78" />
      </g>
      {/* Silk ribbon */}
      <path d="M126 153C144 178 176 178 194 153" stroke="#9E2A2B" strokeWidth="2.2" strokeLinecap="round" fill="none" />
      {/* Blooming lotus below */}
      <g transform="translate(160 196)">
        <path d="M0 -34C-10 -20 -12 -4 0 12C12 -4 10 -20 0 -34Z" fill="#E9B8B4" stroke="#9E2A2B" strokeWidth="1.4" />
        <path d="M-4 12C-20 4 -28 -12 -24 -26C-14 -22 -6 -10 -4 12Z" fill="#F4D3CE" stroke="#9E2A2B" strokeWidth="1.3" />
        <path d="M4 12C20 4 28 -12 24 -26C14 -22 6 -10 4 12Z" fill="#F4D3CE" stroke="#9E2A2B" strokeWidth="1.3" />
        <path d="M-10 14C-30 12 -44 -2 -46 -14C-34 -14 -20 -6 -10 14Z" fill="#F9E8E6" stroke="#9E2A2B" strokeWidth="1.2" />
        <path d="M10 14C30 12 44 -2 46 -14C34 -14 20 -6 10 14Z" fill="#F9E8E6" stroke="#9E2A2B" strokeWidth="1.2" />
        {/* Lotus pads */}
        <path d="M-76 22C-54 14 -30 16 -12 24" stroke="#4A5D46" strokeWidth="2" strokeLinecap="round" />
        <path d="M12 24C30 16 54 14 76 22" stroke="#4A5D46" strokeWidth="2" strokeLinecap="round" />
      </g>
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
  const [from] = (craft && TINT_BY_CRAFT[craft]) || ['#F5EADE', '#E3CBB0'];
  return (
    <div
      className="relative w-full h-full flex flex-col items-center justify-center p-6 text-center select-none overflow-hidden bg-cream"
      style={{
        backgroundImage: `radial-gradient(circle at 30% 25%, color-mix(in srgb, ${from} 34%, transparent), transparent 68%)`,
      }}
    >
      <div className="absolute inset-0 lattice opacity-60" aria-hidden="true" />
      <div className="absolute inset-3 rounded-xl border border-border pointer-events-none" aria-hidden="true" />
      <div
        className="relative w-20 h-20 rounded-full bg-surface border-2 border-accent p-1.5 shadow-[var(--shadow-soft)]"
        aria-hidden="true"
      >
        <div className="w-full h-full rounded-full border border-dashed border-accent/65 flex items-center justify-center text-accent">
          <CraftGlyph craft={craft} className="w-8 h-8" />
        </div>
      </div>
      <span className="relative mt-3.5 font-display text-lg font-bold text-ink">
        {craft || 'Làng nghề Việt'}
      </span>
      <span className="relative mt-0.5 text-xs font-medium text-ink-muted">{subtitle}</span>
    </div>
  );
}

const RESPONSIVE_LOCAL_TOUR_IMAGES: Record<string, { widths: number[]; fullWidth: number }> = {
  tour_men_lam_ceramic_1796378783935: { widths: [480, 800], fullWidth: 960 },
  tour_non_la_chuong_1796378784413: { widths: [480, 800], fullWidth: 960 },
  tour_thanh_ha_kiln_1796378784281: { widths: [480, 800], fullWidth: 960 },
  tour_to_he_xuan_la_1796378784539: { widths: [480, 800], fullWidth: 960 },
  tour_van_phuc_silk_1796378785401: { widths: [480, 800], fullWidth: 960 },
};

const DEFAULT_IMAGE_SIZES = '(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 33vw';

export function CraftImage({
  src,
  webpSrc,
  webpSrcSet,
  sizes,
  alt,
  className = '',
  craft,
  priority = false,
}: {
  src?: string;
  webpSrc?: string;
  webpSrcSet?: string;
  sizes?: string;
  alt: string;
  className?: string;
  craft?: CraftCategory | string;
  priority?: boolean;
}) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  if (failed || !src) {
    return <CraftWoodcutArtwork craft={craft} />;
  }

  const localMatch = src.match(/^\/src\/assets\/images\/([a-z0-9_]+)\.(jpg|jpeg|webp)$/i);
  const localStem = localMatch?.[1];
  const localResponsive =
    localStem && localStem in RESPONSIVE_LOCAL_TOUR_IMAGES
      ? RESPONSIVE_LOCAL_TOUR_IMAGES[localStem]
      : undefined;

  const resolvedWebpSrcSet =
    webpSrcSet ||
    (localStem && localResponsive
      ? [
          ...localResponsive.widths.map((w) => `/src/assets/images/${localStem}-${w}w.webp ${w}w`),
          `/src/assets/images/${localStem}.webp ${localResponsive.fullWidth}w`,
        ].join(', ')
      : undefined);

  const resolvedWebp =
    resolvedWebpSrcSet ||
    webpSrc ||
    (/^\/src\/assets\/images\/.+\.jpg$/i.test(src) ? src.replace(/\.jpg$/i, '.webp') : undefined);

  const imgEl = (
    <img
      src={src}
      alt={alt}
      loading={priority ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={priority ? 'high' : undefined}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={className}
    />
  );

  if (resolvedWebp) {
    return (
      <picture className="contents">
        <source
          srcSet={resolvedWebp}
          sizes={resolvedWebpSrcSet ? sizes || DEFAULT_IMAGE_SIZES : undefined}
          type="image/webp"
        />
        {imgEl}
      </picture>
    );
  }

  return imgEl;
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
      <div className={`w-full h-full rounded-full border border-dashed border-accent/80 flex flex-col items-center justify-center text-center relative ${size === 'sm' ? 'px-1' : 'px-1.5'}`}>
        <span className={`font-bold tracking-[0.16em] text-accent uppercase leading-none ${size === 'sm' ? 'text-[6.5px]' : 'text-[8px]'}`}>
          ★ ẤN DI SẢN ★
        </span>
        <span
          className={`font-display font-extrabold text-accent leading-tight line-clamp-2 text-balance break-words max-w-full ${
            size === 'sm' ? 'text-[10px] mt-0.5' : size === 'lg' ? 'text-base mt-1' : 'text-sm mt-1'
          }`}
        >
          {title}
        </span>
        <span className={`h-px bg-accent/35 ${size === 'sm' ? 'w-6 my-0.5' : 'w-8 my-1'}`} aria-hidden="true" />
        <span
          className={`font-semibold text-ink-muted uppercase tracking-wider leading-none truncate max-w-full ${
            size === 'sm' ? 'text-[7.5px]' : 'text-[9px]'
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
export const WEB_THEME_EVENT = 'dss-web-theme-change';

/**
 * Instant zero-lag theme switch: temporarily disables competing CSS transitions
 * across the document for a single paint frame so switching Light <-> Dark
 * executes cleanly in ~2-4ms without repaint storms.
 */
export function setWebTheme(next: 'light' | 'dark') {
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.classList.add('theme-switching');
    root.dataset.theme = next;
    // Flush computed styles while transitions are suppressed
    void window.getComputedStyle(root).opacity;
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        root.classList.remove('theme-switching');
      });
    });
  }
  try {
    localStorage.setItem('dss_theme', next);
  } catch {
    // ignore storage quota errors
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(WEB_THEME_EVENT, { detail: next }));
  }
}

export function ThemeToggleButton({ compact = false }: { compact?: boolean }) {
  const [dark, setDark] = useState<boolean>(() => {
    if (typeof document === 'undefined') return false;
    return document.documentElement.dataset.theme === 'dark';
  });

  useEffect(() => {
    const sync = () => setDark(document.documentElement.dataset.theme === 'dark');
    sync();
    window.addEventListener(WEB_THEME_EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(WEB_THEME_EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, []);

  const toggle = () => {
    setWebTheme(dark ? 'light' : 'dark');
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={dark}
      aria-label={dark ? 'Chuyển sang giao diện Giấy Dó (Sáng)' : 'Chuyển sang giao diện Sơn Mài Đêm (Tối)'}
      title={dark ? 'Đang bật Sơn Mài Đêm — Nhấn để sang Sáng' : 'Đang bật Sáng — Nhấn để sang Sơn Mài Đêm'}
      className={`inline-flex items-center justify-center gap-1.5 rounded-xl border border-border bg-surface hover:border-border-strong text-ink-muted hover:text-ink transition-colors cursor-pointer shrink-0 ${
        compact ? 'w-10 h-10' : 'h-10 px-3 text-xs font-medium'
      }`}
    >
      {dark ? (
        <Sun className="w-4 h-4 text-gold" aria-hidden="true" />
      ) : (
        <Moon className="w-4 h-4 text-accent" aria-hidden="true" />
      )}
      {!compact && <span className="hidden lg:inline">{dark ? 'Sáng' : 'Tối'}</span>}
    </button>
  );
}
