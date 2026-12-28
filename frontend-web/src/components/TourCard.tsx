import React from 'react';
import { ArrowUpRight, Calendar, Clock, MapPin, Sparkles, Star } from 'lucide-react';
import type { Provider, Review, Tour, TourSlot } from '../types/domain';
import { formatDuration, formatSlotDate, formatVND, getSlotRemaining } from '../utils/business';
import { isSlotBookableNow } from '../utils/workflow';
import { CraftGlyph, CraftImage } from './HeritageVisuals';
import { StarRating } from './ui/DesignSystem';

function SeatsPill({ openSeats }: { openSeats: number }) {
  const tone =
    openSeats === 0
      ? 'bg-neutral-soft text-ink-muted border border-border-warm'
      : openSeats <= 5
        ? 'bg-warning-soft text-warning-strong border border-warning-border/70'
        : 'bg-moss-soft text-moss border border-moss-border/70';
  const dotTone =
    openSeats === 0
      ? 'bg-ink-muted'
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
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-semibold tabular-nums whitespace-nowrap shadow-2xs ${tone}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotTone}`} aria-hidden="true" />
      {label}
    </span>
  );
}

export function TourCard({
  tour,
  provider,
  reviews,
  slots,
  onNavigate,
}: {
  tour: Tour;
  provider?: Provider;
  reviews: Review[];
  slots: TourSlot[];
  onNavigate: (to: string) => void;
}) {
  const tourReviews = reviews.filter((r) => r.tourId === tour.id);
  const avgRating =
    tourReviews.length > 0
      ? tourReviews.reduce((s, r) => s + r.rating, 0) / tourReviews.length
      : null;

  const now = new Date();
  const tourOpenSlots = slots
    .filter((s) => s.tourId === tour.id && isSlotBookableNow(s, now))
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));

  const openSeats = tourOpenSlots.reduce((sum, s) => sum + getSlotRemaining(s), 0);
  const nextSlot = tourOpenSlots[0];

  return (
    <a
      href={`/tours/${tour.id}`}
      onClick={(e) => {
        e.preventDefault();
        onNavigate(`/tours/${tour.id}`);
      }}
      className="group card-interactive flex flex-col rounded-2xl bg-surface-elevated border border-border-warm overflow-hidden shadow-[var(--shadow-soft)]"
    >
      {/* Image & Overlay Badges */}
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-parchment">
        <CraftImage
          src={tour.imageUrl}
          alt={tour.title}
          craft={tour.craft}
          className="w-full h-full object-cover transition-transform duration-700 ease-out group-hover:scale-105"
        />
        <div
          className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/65 via-black/20 to-transparent pointer-events-none"
          aria-hidden="true"
        />

        {/* Craft badge */}
        <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-surface/90 backdrop-blur-md text-xs font-semibold text-moss border border-moss-border/70 shadow-[0_2px_8px_rgb(0_0_0/0.14)]">
          <CraftGlyph craft={tour.craft} className="w-3.5 h-3.5" />
          <span>{tour.craft}</span>
        </span>

        {/* Rating badge */}
        {avgRating !== null && (
          <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-[11px] font-bold text-white border border-white/20 shadow-[0_2px_8px_rgb(0_0_0/0.2)] tabular-nums">
            <Star className="w-3 h-3 fill-gold-bright text-gold-bright" aria-hidden="true" />
            <span>{avgRating.toFixed(1)}</span>
          </span>
        )}

        {/* Duration badge */}
        <span className="absolute bottom-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/60 backdrop-blur-md text-[11px] font-semibold text-white border border-white/20 shadow-[0_2px_8px_rgb(0_0_0/0.2)]">
          <Clock className="w-3 h-3 text-gold-bright" aria-hidden="true" />
          <span>{formatDuration(tour.durationMinutes)}</span>
        </span>

        {tour.groupDiscountMinGuests && tour.groupDiscountPercent ? (
          <span className="absolute bottom-3 left-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-gold-soft/95 backdrop-blur-md text-gold border border-gold-border/80 text-[11px] font-semibold shadow-[0_2px_8px_rgb(0_0_0/0.14)]">
            <Sparkles className="w-3 h-3" aria-hidden="true" />
            Nhóm {tour.groupDiscountMinGuests}+ giảm {tour.groupDiscountPercent}%
          </span>
        ) : null}
      </div>

      {/* Content */}
      <div className="flex flex-col flex-1 p-5">
        <div className="flex items-center justify-between gap-2 text-xs font-medium text-moss">
          <span className="truncate">{provider?.name || 'Làng nghề truyền thống'}</span>
          <ArrowUpRight
            className="w-4 h-4 shrink-0 text-accent opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-all duration-200"
            aria-hidden="true"
          />
        </div>

        <h3 className="mt-1.5 font-display font-bold text-lg text-ink leading-snug line-clamp-2 group-hover:text-accent transition-colors">
          {tour.title}
        </h3>

        <div className="mt-2">
          <StarRating rating={avgRating} count={tourReviews.length} size="sm" />
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-x-3.5 gap-y-1.5 text-xs text-ink-muted">
          <span className="inline-flex items-center gap-1 min-w-0">
            <MapPin className="w-3.5 h-3.5 text-accent/80 shrink-0" aria-hidden="true" />
            <span className="truncate max-w-[180px]">{provider?.address || 'Việt Nam'}</span>
          </span>
          <span className="inline-flex items-center gap-1 shrink-0">
            <Clock className="w-3.5 h-3.5 text-accent/80 shrink-0" aria-hidden="true" />
            <span>{formatDuration(tour.durationMinutes)}</span>
          </span>
        </div>

        {nextSlot && (
          <p className="mt-2.5 inline-flex items-center gap-1.5 text-[11px] font-medium text-ink-body bg-cream px-2.5 py-1 rounded-lg w-fit border border-border-warm/60 tabular-nums">
            <Calendar className="w-3 h-3 text-accent shrink-0" aria-hidden="true" />
            <span>
              Gần nhất: {formatSlotDate(nextSlot.date)} · {nextSlot.startTime}
            </span>
          </p>
        )}

        <div className="mt-auto pt-4">
          <div className="pt-3.5 border-t border-dashed border-border-warm flex items-end justify-between gap-2">
            <div>
              <p className="text-[10px] uppercase tracking-wider font-semibold text-ink-muted">
                Chi phí trải nghiệm
              </p>
              <p className="tabular-nums leading-none mt-1">
                <span className="font-display font-bold text-xl text-accent">
                  {formatVND(tour.pricePerPerson)}
                </span>
                <span className="ml-1 text-xs text-ink-muted">/ khách</span>
              </p>
            </div>
            <SeatsPill openSeats={openSeats} />
          </div>
        </div>
      </div>
    </a>
  );
}
