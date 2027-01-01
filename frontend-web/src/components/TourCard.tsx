import React, { useMemo } from 'react';
import { ArrowRight, Clock, Sparkles, Star } from 'lucide-react';
import type { Provider, Review, Tour, TourSlot } from '../types/domain';
import { formatDuration, formatSlotDate, formatVND, getSlotRemaining } from '../utils/business';
import { isSlotBookableNow } from '../utils/workflow';
import { CraftGlyph, CraftImage } from './HeritageVisuals';

function SeatStatus({ openSeats }: { openSeats: number }) {
  const tone =
    openSeats === 0
      ? 'text-ink-muted'
      : openSeats <= 5
        ? 'text-warning-strong'
        : 'text-moss';
  const dotTone =
    openSeats === 0
      ? 'bg-ink-muted/70'
      : openSeats <= 5
        ? 'bg-warning-strong'
        : 'bg-moss';
  const label =
    openSeats === 0
      ? 'Tạm hết suất'
      : openSeats <= 5
        ? `Chỉ còn ${openSeats} chỗ`
        : `Còn ${openSeats} chỗ`;
  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium tabular-nums whitespace-nowrap ${tone}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotTone}`} aria-hidden="true" />
      {label}
    </span>
  );
}

export const TourCard = React.memo(function TourCard({
  tour,
  provider,
  reviews,
  slots,
  onNavigate,
  variant = 'default',
  now: nowProp,
}: {
  tour: Tour;
  provider?: Provider;
  reviews: Review[];
  slots: TourSlot[];
  onNavigate: (to: string) => void;
  variant?: 'default' | 'featured';
  now?: Date;
}) {
  const { avgRating, openSeats, nextSlot } = useMemo(() => {
    let ratingSum = 0;
    let ratingCount = 0;
    for (const r of reviews) {
      if (r.tourId === tour.id) {
        ratingSum += r.rating;
        ratingCount += 1;
      }
    }
    const now = nowProp ?? new Date();
    const open = slots
      .filter((s) => s.tourId === tour.id && isSlotBookableNow(s, now))
      .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
    const seats = open.reduce((sum, s) => sum + getSlotRemaining(s), 0);
    return {
      avgRating: ratingCount > 0 ? ratingSum / ratingCount : null,
      openSeats: seats,
      nextSlot: open[0],
    };
  }, [reviews, slots, tour.id, nowProp]);
  const isFeatured = variant === 'featured';

  const imageBlock = (
    <div
      className={`relative w-full overflow-hidden bg-parchment ${
        isFeatured ? 'aspect-[16/10] lg:aspect-auto lg:h-full lg:min-h-[340px]' : 'aspect-[4/3]'
      }`}
    >
      <CraftImage
        src={tour.imageUrl}
        alt={tour.title}
        craft={tour.craft}
        sizes={isFeatured ? '(max-width: 1024px) 100vw, 50vw' : '(max-width: 768px) 100vw, 33vw'}
        className="w-full h-full object-cover transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] group-hover:scale-[1.04]"
      />
      <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface/95 text-[11px] font-semibold text-ink border border-border-warm">
        <CraftGlyph craft={tour.craft} className="w-3.5 h-3.5 text-moss" />
        <span>{tour.craft}</span>
      </span>
      {tour.groupDiscountMinGuests && tour.groupDiscountPercent ? (
        <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface/95 text-[11px] font-semibold text-gold border border-gold-border">
          <Sparkles className="w-3 h-3" aria-hidden="true" />
          Nhóm {tour.groupDiscountMinGuests}+ giảm {tour.groupDiscountPercent}%
        </span>
      ) : null}
    </div>
  );

  const metaBlock = (
    <>
      {/* Row 1: quiet metadata */}
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-moss truncate">
          {provider?.name || 'Làng nghề truyền thống'}
        </span>
        {avgRating !== null && (
          <span className="inline-flex items-center gap-1 text-xs font-semibold text-ink tabular-nums shrink-0">
            <Star className="w-3.5 h-3.5 fill-gold-bright text-gold-bright" aria-hidden="true" />
            {avgRating.toFixed(1)}
          </span>
        )}
      </div>

      {/* Row 2: editorial title */}
      <h3
        className={`mt-2 font-display font-bold text-ink leading-snug group-hover:text-accent transition-colors ${
          isFeatured ? 'text-2xl sm:text-[28px] text-balance' : 'text-xl line-clamp-2'
        }`}
      >
        {tour.title}
      </h3>

      {/* Row 3: supporting inline metadata */}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-ink-muted shrink-0" aria-hidden="true" />
          <span>{formatDuration(tour.durationMinutes)}</span>
        </span>
        {nextSlot && (
          <>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {formatSlotDate(nextSlot.date)} · {nextSlot.startTime}
            </span>
          </>
        )}
      </div>

      {isFeatured && (
        <>
          {tour.description && (
            <p className="mt-4 text-sm sm:text-[15px] text-ink-body leading-relaxed line-clamp-3">
              {tour.description}
            </p>
          )}
          {tour.highlights.length > 0 && (
            <ul className="mt-4 space-y-1.5 text-sm text-ink-body">
              {tour.highlights.slice(0, 3).map((h) => (
                <li key={h} className="flex items-start gap-2 leading-snug">
                  <span
                    className="mt-[7px] w-1 h-1 rounded-full bg-moss shrink-0"
                    aria-hidden="true"
                  />
                  <span>{h}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </>
  );

  const footerBlock = (
    <div
      className={`mt-auto flex flex-wrap items-baseline justify-between gap-x-3 gap-y-2 border-t border-border ${
        isFeatured ? 'pt-4 mt-5' : 'pt-3.5 mt-4'
      }`}
    >
      <p className="tabular-nums leading-none">
        <span
          className={`font-sans font-bold text-ink ${
            isFeatured ? 'text-xl sm:text-2xl' : 'text-lg'
          }`}
        >
          {formatVND(tour.pricePerPerson)}
        </span>
        <span className="ml-1 text-xs font-medium text-ink-muted">/ khách</span>
      </p>
      <SeatStatus openSeats={openSeats} />
    </div>
  );

  return (
    <a
      href={`/tours/${tour.id}`}
      onClick={(e) => {
        e.preventDefault();
        onNavigate(`/tours/${tour.id}`);
      }}
      className={`group card-interactive rounded-2xl bg-surface-elevated border border-border overflow-hidden shadow-[var(--shadow-soft)] ${
        isFeatured
          ? 'grid grid-cols-1 lg:grid-cols-12 items-stretch'
          : 'flex flex-col h-full'
      }`}
    >
      {isFeatured ? (
        <>
          <div className="lg:col-span-7 min-h-0">{imageBlock}</div>
          <div className="lg:col-span-5 flex flex-col p-6 sm:p-8">
            {metaBlock}
            <span className="mt-5 inline-flex items-center gap-1.5 text-sm font-semibold text-accent">
              <span>Khám phá hành trình</span>
              <ArrowRight
                className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5"
                aria-hidden="true"
              />
            </span>
            {footerBlock}
          </div>
        </>
      ) : (
        <>
          {imageBlock}
          <div className="flex flex-col flex-1 p-5 sm:p-6">
            <div className="flex flex-col flex-1">
              {metaBlock}
              {footerBlock}
            </div>
          </div>
        </>
      )}
    </a>
  );
});
