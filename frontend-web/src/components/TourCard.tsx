import React from 'react';
import { Clock, MapPin, Star } from 'lucide-react';
import type { Provider, Review, Tour, TourSlot } from '../types/domain';
import { formatDuration, formatVND, getSlotRemaining } from '../utils/business';
import { CraftImage } from './HeritageVisuals';

// Soft status pills (text + colour, never colour alone). Green = plenty, amber = few, grey = none.
function SeatsPill({ openSeats }: { openSeats: number }) {
  const tone =
    openSeats === 0
      ? 'bg-[#EFE9DF] text-[#6C5E52]'
      : openSeats <= 5
        ? 'bg-[#FBEFD5] text-[#8A5A0B]'
        : 'bg-[#E6F1E7] text-[#25613A]';
  const label =
    openSeats === 0 ? 'Hết suất' : openSeats <= 5 ? `Chỉ còn ${openSeats} chỗ` : `Còn ${openSeats} chỗ`;
  return (
    <span className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-medium tabular-nums ${tone}`}>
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
      ? (
          tourReviews.reduce((s, r) => s + r.rating, 0) / tourReviews.length
        ).toFixed(1)
      : '5.0';
  const openSeats = slots
    .filter((s) => s.tourId === tour.id)
    .reduce((sum, s) => sum + getSlotRemaining(s), 0);

  return (
    <a
      href={`/tours/${tour.id}`}
      onClick={(e) => {
        e.preventDefault();
        onNavigate(`/tours/${tour.id}`);
      }}
      className="group flex flex-col rounded-2xl bg-[#FFFDF8] border border-[#E4DAC9] overflow-hidden shadow-[var(--shadow-soft)] transition-all duration-300 hover:-translate-y-1 hover:border-[#D9C7AC] hover:shadow-[var(--shadow-lift)]"
    >
      <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#EFE6D6]">
        <CraftImage
          src={tour.imageUrl}
          alt={tour.title}
          craft={tour.craft}
          className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-105"
        />
        <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-[#FFFDF8]/95 backdrop-blur-sm text-xs font-semibold text-[#AD421E] shadow-sm">
          {tour.craft}
        </span>
        <span className="absolute top-3 right-3 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#2C221A]/75 backdrop-blur-sm text-xs font-medium text-[#FFFDF8] tabular-nums">
          <Star className="w-3.5 h-3.5 fill-[#F2B45A] text-[#F2B45A]" aria-hidden="true" />
          {tourReviews.length > 0 ? (
            <span>
              {avgRating} <span className="opacity-75">({tourReviews.length})</span>
            </span>
          ) : (
            <span>Mới</span>
          )}
        </span>
      </div>

      <div className="flex flex-col flex-1 p-5">
        <h3 className="font-display font-semibold text-lg text-[#2C221A] leading-snug group-hover:text-[#AD421E] transition-colors">
          {tour.title}
        </h3>
        <p className="mt-1 text-sm text-[#6C5E52]">
          {provider?.name || 'Làng nghề truyền thống'}
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[#6C5E52]">
          <span className="inline-flex items-center gap-1">
            <MapPin className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{provider?.address || 'Việt Nam'}</span>
          </span>
          <span className="inline-flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
            <span>{formatDuration(tour.durationMinutes)}</span>
          </span>
        </div>

        <div className="mt-auto pt-4">
          <div className="pt-4 border-t border-dashed border-[#E4DAC9] flex items-end justify-between gap-2">
            <p className="tabular-nums leading-none">
              <span className="font-display font-bold text-xl text-[#2C221A]">
                {formatVND(tour.pricePerPerson)}
              </span>
              <span className="ml-1 text-xs text-[#6C5E52]">/ người</span>
            </p>
            <SeatsPill openSeats={openSeats} />
          </div>
        </div>
      </div>
    </a>
  );
}
