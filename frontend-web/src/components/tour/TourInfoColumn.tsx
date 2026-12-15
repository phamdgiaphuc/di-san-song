import { CheckCircle2, Clock, MapPin, Star } from 'lucide-react';
import { formatDuration } from '../../utils/business';
import { CraftImage } from '../HeritageVisuals';
import type { Tour, Provider, Review } from '../../types/domain';

interface TourInfoColumnProps {
  tour: Tour;
  provider: Provider;
  onNavigate: (to: string) => void;
  avgRating: string;
  tourReviews: Review[];
}

export function TourInfoColumn({
  tour,
  provider,
  onNavigate,
  avgRating,
  tourReviews,
}: TourInfoColumnProps) {
  return (
<div className="lg:col-span-7 space-y-6">
  <div className="rounded-2xl overflow-hidden border border-border-warm bg-parchment aspect-[16/10]">
    <CraftImage
      src={tour.imageUrl}
      alt={tour.title}
      craft={tour.craft}
      className="w-full h-full object-cover"
    />
  </div>

  <div>
    <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-accent">
      <span>{tour.craft}</span>
      <span>·</span>
      <a
        href={`/providers/${provider.id}`}
        onClick={(e) => {
          e.preventDefault();
          onNavigate(`/providers/${provider.id}`);
        }}
        className="underline hover:text-accent-hover"
      >
        {provider.name}
      </a>
    </div>
    <h1 className="mt-2 font-display font-bold text-3xl sm:text-4xl text-ink">
      {tour.title}
    </h1>
    <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-ink-muted">
      <span className="inline-flex items-center gap-1.5">
        <MapPin className="w-4 h-4 text-accent" />
        {provider.address}
      </span>
      <span className="inline-flex items-center gap-1.5">
        <Clock className="w-4 h-4 text-accent" />
        {formatDuration(tour.durationMinutes)}
      </span>
      {avgRating && (
        <span className="inline-flex items-center gap-1 text-ink font-medium">
          <Star className="w-4 h-4 fill-[#C97B2B] text-[#C97B2B]" />
          {avgRating} ({tourReviews.length} đánh giá)
        </span>
      )}
    </div>
    <p className="mt-4 text-base text-[#4A3E34] leading-relaxed">{tour.description}</p>
  </div>

  {tour.highlights.length > 0 && (
    <div className="rounded-xl border border-border-warm bg-surface p-5">
      <h2 className="font-display font-semibold text-lg text-ink mb-3">
        Điểm nổi bật trong buổi trải nghiệm
      </h2>
      <ul className="space-y-2 text-sm text-[#4A3E34]">
        {tour.highlights.map((h) => (
          <li key={h} className="flex items-start gap-2">
            <CheckCircle2 className="w-4 h-4 text-success-strong shrink-0 mt-0.5" />
            <span>{h}</span>
          </li>
        ))}
      </ul>
    </div>
  )}

  {/* Reviews */}
  <div className="pt-4 border-t border-border-warm">
    <h2 className="font-display font-bold text-2xl text-ink mb-4">
      Đánh giá từ khách đã tham gia ({tourReviews.length})
    </h2>
    {tourReviews.length === 0 ? (
      <p className="text-sm text-ink-muted">Chưa có đánh giá nào cho tour này.</p>
    ) : (
      <div className="space-y-3">
        {tourReviews.map((rev) => (
          <div key={rev.id} className="rounded-xl border border-border-warm bg-surface p-4">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-sm text-ink">
                {rev.visitorName}
              </span>
              <span className="inline-flex items-center gap-1 text-xs font-medium">
                <Star className="w-3.5 h-3.5 fill-[#C97B2B] text-[#C97B2B]" />
                {rev.rating}.0
              </span>
            </div>
            <p className="mt-2 text-sm text-[#4A3E34]">{rev.comment}</p>
            {rev.providerReply && (
              <div className="mt-2.5 pt-2.5 border-t border-parchment text-xs text-ink-muted">
                <span className="font-semibold text-accent">
                  {provider.name} trả lời:{' '}
                </span>
                {rev.providerReply}
              </div>
            )}
          </div>
        ))}
      </div>
    )}
  </div>
</div>
  );
}
