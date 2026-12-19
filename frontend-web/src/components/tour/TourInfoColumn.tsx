import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CheckCircle2,
  Clock,
  MapPin,
  ShieldCheck,
  Sparkles,
  Stamp,
  Star,
  Users,
} from 'lucide-react';
import { aiReviewSummary, type ReviewSummaryResult } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { formatDuration } from '../../utils/business';
import { CraftGlyph, CraftImage, HeritageStampSeal } from '../HeritageVisuals';
import type { Provider, Review, Tour } from '../../types/domain';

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
  const { aiStatus } = useApp();
  const [reviewSummary, setReviewSummary] = useState<ReviewSummaryResult | null>(null);

  useEffect(() => {
    let active = true;
    if (!aiStatus.enabled || tourReviews.length < 3) {
      setReviewSummary(null);
      return;
    }
    aiReviewSummary(tour.id)
      .then((res) => {
        if (active && res.available && res.summary) setReviewSummary(res);
      })
      .catch(() => {
        if (active) setReviewSummary(null);
      });
    return () => {
      active = false;
    };
  }, [aiStatus.enabled, tour.id, tourReviews.length]);

  return (
    <div className="lg:col-span-7 space-y-7">
      {/* Main Visual Frame */}
      <div className="relative rounded-3xl overflow-hidden border border-border-warm bg-parchment aspect-[16/10] shadow-[var(--shadow-card)]">
        <CraftImage
          src={tour.imageUrl}
          alt={tour.title}
          craft={tour.craft}
          priority
          className="w-full h-full object-cover"
        />
        <div
          className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-black/60 to-transparent pointer-events-none"
          aria-hidden="true"
        />
        <div className="absolute top-4 left-4 flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface/95 backdrop-blur-sm text-xs font-semibold text-accent shadow-xs">
            <CraftGlyph craft={tour.craft} className="w-3.5 h-3.5" />
            <span>Nghề {tour.craft}</span>
          </span>
        </div>
        <div className="absolute bottom-4 left-4 right-4 flex flex-wrap items-center justify-between gap-2 text-xs text-white">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 backdrop-blur-sm">
            <Clock className="w-3.5 h-3.5 text-[#F0B27A]" />
            <span>Thời lượng {formatDuration(tour.durationMinutes)}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-black/55 backdrop-blur-sm">
            <Users className="w-3.5 h-3.5 text-[#F0B27A]" />
            <span>Tối đa {tour.maxCapacity} khách / buổi</span>
          </span>
        </div>
      </div>

      {/* Title & Editorial Intro */}
      <div>
        <h1 className="font-display font-bold text-3xl sm:text-4xl text-ink leading-tight text-balance">
          {tour.title}
        </h1>

        <div className="mt-3.5 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-ink-muted">
          <span className="inline-flex items-center gap-1.5">
            <MapPin className="w-4 h-4 text-accent shrink-0" />
            <span>{provider.address}</span>
          </span>
          {avgRating ? (
            <span className="inline-flex items-center gap-1.5 text-ink font-semibold">
              <Star className="w-4 h-4 fill-[#E5A034] text-[#E5A034]" />
              <span>{avgRating} / 5.0</span>
              <span className="text-ink-muted font-normal">({tourReviews.length} đánh giá xác thực)</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-accent font-medium">
              <Stamp className="w-4 h-4" />
              <span>Cấp 1 ấn triện Hộ chiếu Di sản</span>
            </span>
          )}
        </div>

        <p className="mt-5 text-base text-ink-body leading-relaxed">
          {tour.description}
        </p>
      </div>

      {/* Host Artisan Monograph Card */}
      <a
        href={`/providers/${provider.id}`}
        onClick={(e) => {
          e.preventDefault();
          onNavigate(`/providers/${provider.id}`);
        }}
        className="group rounded-2xl border border-border-warm bg-surface hover:border-accent p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-[var(--shadow-soft)] transition-colors"
      >
        <div className="flex items-center gap-4 min-w-0">
          <HeritageStampSeal
            title={provider.stampTitle}
            location={provider.stampLocation}
            size="sm"
          />
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.12em] text-accent">
              Xưởng đón tiếp &amp; hướng dẫn
            </p>
            <h2 className="mt-0.5 font-display font-bold text-xl text-ink group-hover:text-accent transition-colors truncate">
              {provider.name}
            </h2>
            <p className="text-xs font-medium text-ink-body mt-0.5">
              {provider.artisanName} · {provider.address}
            </p>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-accent shrink-0">
          <span>Xem hồ sơ xưởng</span>
          <ArrowUpRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
        </span>
      </a>

      {/* Highlights */}
      {tour.highlights.length > 0 && (
        <div className="rounded-2xl border border-border-warm bg-surface p-6 shadow-[var(--shadow-soft)]">
          <h2 className="font-display font-bold text-xl text-ink mb-4">
            Trải nghiệm có gì đặc biệt?
          </h2>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm text-ink-body">
            {tour.highlights.map((h) => (
              <li
                key={h}
                className="flex items-start gap-2.5 p-3 rounded-xl bg-canvas border border-border-warm/70"
              >
                <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
                <span className="leading-snug">{h}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Transparent Refund & Passport Stamp Guarantee */}
      <div className="rounded-2xl border border-border-warm bg-cream p-6 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-accent" />
          <h2 className="font-display font-bold text-lg text-ink">
            Quyền lợi &amp; Chính sách hoàn hủy minh bạch
          </h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-surface border border-border-warm">
            <p className="font-bold text-success-strong">Trước ≥ 48 giờ</p>
            <p className="mt-1 text-ink-muted">Hoàn tiền 100% hoặc đổi khung giờ miễn phí.</p>
          </div>
          <div className="p-3 rounded-xl bg-surface border border-border-warm">
            <p className="font-bold text-warning-strong">Từ 24 – dưới 48 giờ</p>
            <p className="mt-1 text-ink-muted">Hủy hoàn 50% học phí hoặc đổi suất miễn phí.</p>
          </div>
          <div className="p-3 rounded-xl bg-surface border border-border-warm">
            <p className="font-bold text-ink">Dưới 24 giờ</p>
            <p className="mt-1 text-ink-muted">Không hoàn tiền khi hủy; hỗ trợ đổi suất 1 lần.</p>
          </div>
        </div>
      </div>

      {/* Verified Guest Reviews */}
      <div className="pt-4 border-t border-border-warm">
        <div className="flex items-center justify-between gap-2 mb-5">
          <h2 className="font-display font-bold text-2xl text-ink">
            Cảm nhận từ du khách ({tourReviews.length})
          </h2>
          {avgRating && (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-gold-soft border border-gold-border text-gold text-xs font-bold">
              <Star className="w-3.5 h-3.5 fill-current" />
              {avgRating} / 5.0
            </span>
          )}
        </div>

        {reviewSummary && reviewSummary.summary && (
          <div className="mb-5 rounded-2xl border border-accent-border bg-accent-soft/45 p-4 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="inline-flex items-center gap-1.5 text-xs font-bold text-accent">
                <Sparkles className="w-3.5 h-3.5" />
                <span>Tóm tắt đánh giá bằng AI ({reviewSummary.review_count} đánh giá)</span>
              </p>
            </div>
            <p className="text-xs text-ink-body leading-relaxed">{reviewSummary.summary}</p>
            {reviewSummary.pros.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {reviewSummary.pros.map((pro, i) => (
                  <span
                    key={i}
                    className="px-2.5 py-1 rounded-full bg-surface border border-border-warm text-[11px] font-medium text-ink"
                  >
                    + {pro}
                  </span>
                ))}
              </div>
            )}
            {reviewSummary.notes.length > 0 && (
              <p className="text-[11px] text-ink-muted">
                Lưu ý: {reviewSummary.notes.join(' · ')}
              </p>
            )}
          </div>
        )}

        {tourReviews.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-muted">
            Chưa có đánh giá nào. Hãy là du khách đầu tiên trải nghiệm và để lại dấu ấn tại xưởng!
          </div>
        ) : (
          <div className="space-y-4">
            {tourReviews.map((rev) => (
              <article
                key={rev.id}
                className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <span
                      className="w-8 h-8 rounded-full bg-accent-soft text-accent font-bold text-xs flex items-center justify-center shrink-0"
                      aria-hidden="true"
                    >
                      {rev.visitorName.trim().charAt(0).toUpperCase()}
                    </span>
                    <div>
                      <p className="font-semibold text-sm text-ink">{rev.visitorName}</p>
                      <p className="text-[11px] text-ink-muted">
                        {new Date(rev.createdAt).toLocaleDateString('vi-VN')} · Đã check-in tại xưởng
                      </p>
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-muted text-xs font-semibold text-ink tabular-nums">
                    <Star className="w-3.5 h-3.5 fill-[#E5A034] text-[#E5A034]" />
                    {rev.rating}.0
                  </span>
                </div>

                <p className="mt-3 text-sm text-ink-body leading-relaxed">{rev.comment}</p>

                {rev.providerReply && (
                  <div className="mt-3.5 pl-3.5 border-l-2 border-accent bg-cream/70 rounded-r-xl py-2.5 pr-3 text-xs text-ink-body">
                    <span className="font-bold text-accent block mb-0.5">
                      Phản hồi từ {provider.name}:
                    </span>
                    {rev.providerReply}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
