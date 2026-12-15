import React from 'react';
import { Compass, Home } from 'lucide-react';
import { HeritageStampSeal } from '../components/HeritageVisuals';

export function NotFoundPage({ onNavigate }: { onNavigate: (to: string) => void }) {
  return (
    <div className="max-w-xl mx-auto px-4 sm:px-6 py-16 sm:py-20">
      <div className="rounded-3xl border border-border-warm bg-surface p-8 sm:p-10 text-center shadow-[var(--shadow-card)] flex flex-col items-center">
        <HeritageStampSeal title="Lạc Lối" location="LỖI 404" size="md" tilted />
        <p className="mt-5 font-mono text-xs font-bold tracking-[0.18em] text-accent uppercase">
          404 · Không tìm thấy tọa độ
        </p>
        <h1 className="mt-2 font-display font-bold text-3xl text-ink text-balance">
          Lối nhỏ này chưa dẫn tới làng nghề nào
        </h1>
        <p className="mt-3 text-sm text-ink-muted leading-relaxed max-w-md">
          Đường dẫn bạn truy cập có thể đã thay đổi hoặc trải nghiệm đã được chuyển sang lịch mới.
        </p>
        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('/')}
            className="inline-flex items-center gap-2 px-5 h-11 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold shadow-xs cursor-pointer"
          >
            <Home className="w-4 h-4" />
            <span>Về trang chủ</span>
          </button>
          <button
            type="button"
            onClick={() => onNavigate('/tours')}
            className="inline-flex items-center gap-2 px-5 h-11 rounded-xl border border-border bg-canvas hover:border-accent text-ink text-sm font-semibold cursor-pointer"
          >
            <Compass className="w-4 h-4 text-accent" />
            <span>Khám phá 12 làng nghề</span>
          </button>
        </div>
      </div>
    </div>
  );
}
