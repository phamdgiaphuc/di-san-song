import React from 'react';
import { ArrowRight, Compass, Home } from 'lucide-react';
import { LotusLogoIcon, TempleCloudMotif } from '../components/HeritageVisuals';
import { Button } from '../components/ui/DesignSystem';

export function NotFoundPage({ onNavigate }: { onNavigate: (to: string) => void }) {
  return (
    <section className="relative overflow-hidden py-16 sm:py-24 px-4 sm:px-6 page-enter">
      {/* Soft warm heritage backdrop */}
      <div
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-cream via-canvas to-cream"
        aria-hidden="true"
      />
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 text-accent/80 opacity-65 overflow-hidden"
        aria-hidden="true"
      >
        <TempleCloudMotif className="w-full h-36 sm:h-48" />
      </div>

      <div className="relative max-w-2xl mx-auto">
        <div className="relative overflow-hidden rounded-3xl border border-border-warm bg-surface/95 backdrop-blur-xs shadow-[var(--shadow-lift)] px-6 sm:px-12 py-12 sm:py-16 text-center">
          <div className="relative flex flex-col items-center">
            <span className="inline-flex items-center justify-center w-12 h-12 rounded-2xl bg-accent-soft border border-accent-border/80 text-accent mb-4">
              <LotusLogoIcon className="w-7 h-6" />
            </span>

            <p className="font-display font-bold text-7xl sm:text-8xl md:text-9xl text-accent leading-none tracking-tight tabular-nums select-none">
              404
            </p>

            <h1 className="mt-4 font-display font-bold text-2xl sm:text-3xl text-ink text-balance leading-snug">
              Không tìm thấy trang bạn yêu cầu
            </h1>

            <p className="mt-3 text-sm sm:text-base text-ink-muted leading-relaxed max-w-md">
              Đường dẫn bạn truy cập có thể đã thay đổi, tạm ẩn hoặc không còn tồn tại trên hành trình Di Sản Sống.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3 w-full sm:w-auto">
              <Button
                variant="primary"
                size="lg"
                leftIcon={<Home className="w-4 h-4" />}
                rightIcon={<ArrowRight className="w-4 h-4" />}
                onClick={() => onNavigate('/')}
                className="w-full sm:w-auto"
              >
                Quay về trang chủ
              </Button>
              <Button
                variant="outline"
                size="lg"
                leftIcon={<Compass className="w-4 h-4 text-moss" />}
                onClick={() => onNavigate('/tours')}
                className="w-full sm:w-auto"
              >
                Khám phá trải nghiệm
              </Button>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
