import React, { useState } from 'react';
import {
  ArrowLeft,
  Award,
  CheckCircle2,
  Heart,
  MapPin,
  Phone,
  Share2,
  Star,
  UserPlus,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { CraftGlyph, HeritageStampSeal } from '../components/HeritageVisuals';
import { TourCard } from '../components/TourCard';

export function ProviderPublicPage({
  providerId,
  onNavigate,
}: {
  providerId: string;
  onNavigate: (to: string) => void;
}) {
  const { data, currentUser, loading } = useApp();
  const [interactMsg, setInteractMsg] = useState<string | null>(null);
  const provider = data.providers.find((p) => p.id === providerId);
  const entry = data.leaderboard.find((e) => e.provider.id === providerId);
  const providerTours = data.tours.filter(
    (t) => t.providerId === providerId && t.isActive && t.status === 'published'
  );
  const providerReviews = data.reviews.filter((r) => r.providerId === providerId);

  if (loading && !provider) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        <div className="h-4 w-44 rounded bg-surface-muted animate-pulse" />
        <div className="h-56 rounded-3xl bg-surface-muted animate-pulse" />
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          <div className="h-72 rounded-2xl bg-surface-muted/80 animate-pulse" />
          <div className="h-72 rounded-2xl bg-surface-muted/80 animate-pulse" />
          <div className="h-72 rounded-2xl bg-surface-muted/80 animate-pulse" />
        </div>
      </div>
    );
  }

  if (!provider) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="rounded-2xl border border-border-warm bg-surface p-8 shadow-[var(--shadow-card)]">
          <h1 className="font-display text-2xl font-bold text-ink">
            Không tìm thấy hồ sơ làng nghề
          </h1>
          <button
            type="button"
            onClick={() => onNavigate('/leaderboard')}
            className="mt-5 px-5 min-h-11 py-2.5 rounded-xl bg-accent text-white text-sm font-semibold cursor-pointer"
          >
            Về bảng xếp hạng
          </button>
        </div>
      </div>
    );
  }

  const interact = async (action: 'follow' | 'like' | 'share', label: string) => {
    if (!currentUser) {
      onNavigate(`/auth?redirect=${encodeURIComponent(`/providers/${providerId}`)}`);
      return;
    }
    try {
      if (action === 'share') {
        await navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
      }
      const res = await apiFetch('/api/v1/interactions', {
        method: 'POST',
        body: JSON.stringify({ provider_id: providerId, action_type: action }),
      });
      setInteractMsg(
        res.counted
          ? `Đã ${label} xưởng ${provider.name}.`
          : `Bạn đã ${label} xưởng này trong tuần hiện tại.`
      );
    } catch (err) {
      setInteractMsg(err instanceof Error ? err.message : 'Thao tác thất bại.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10 space-y-12">
      <div>
        <button
          type="button"
          onClick={() => onNavigate('/leaderboard')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-muted hover:text-accent mb-5 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Bảng xếp hạng làng nghề</span>
        </button>

        {/* Artisan Monograph Hero Card */}
        <div className="rounded-3xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-card)]">
          {/* Decorative Lacquer Top Band */}
          <div className="h-3 bg-gradient-to-r from-night via-accent to-[#D49B35]" aria-hidden="true" />

          <div className="p-6 sm:p-9 flex flex-col lg:flex-row lg:items-center justify-between gap-8">
            <div className="max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="eyebrow-pill">
                  <CraftGlyph craft={provider.craft} className="w-3.5 h-3.5" />
                  Nghề {provider.craft}
                </span>
                {entry && (
                  <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-gold-soft border border-gold-border text-gold text-xs font-bold">
                    <Award className="w-3.5 h-3.5" />
                    Hạng #{entry.rank} tuần này
                  </span>
                )}
                {provider.verificationStatus === 'approved' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-success-soft text-success-strong text-xs font-semibold">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Xưởng đã xác minh
                  </span>
                )}
              </div>

              <h1 className="mt-4 font-display font-bold text-3xl sm:text-4xl text-ink">
                {provider.name}
              </h1>
              <p className="mt-1 text-base font-medium text-accent">
                {provider.artisanName}
              </p>

              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs text-ink-muted">
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-accent" />
                  {provider.address}
                </span>
                {provider.phone && (
                  <span className="inline-flex items-center gap-1.5 font-mono">
                    <Phone className="w-3.5 h-3.5 text-accent" />
                    {provider.phone}
                  </span>
                )}
              </div>

              <p className="mt-4 text-sm sm:text-base text-ink-body leading-relaxed">
                {provider.bio}
              </p>

              {currentUser?.role === 'customer' && (
                <div className="mt-5 flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => interact('follow', 'theo dõi')}
                    className="inline-flex items-center gap-1.5 px-4 min-h-10 py-2 rounded-xl border border-border bg-canvas hover:border-accent hover:text-accent text-xs font-semibold text-ink transition-colors cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5 text-accent" />
                    <span>Theo dõi xưởng</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => interact('like', 'yêu thích')}
                    className="inline-flex items-center gap-1.5 px-4 min-h-10 py-2 rounded-xl border border-border bg-canvas hover:border-accent hover:text-accent text-xs font-semibold text-ink transition-colors cursor-pointer"
                  >
                    <Heart className="w-3.5 h-3.5 text-accent" />
                    <span>Yêu thích</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => interact('share', 'sao chép & chia sẻ')}
                    className="inline-flex items-center gap-1.5 px-4 min-h-10 py-2 rounded-xl border border-border bg-canvas hover:border-accent hover:text-accent text-xs font-semibold text-ink transition-colors cursor-pointer"
                  >
                    <Share2 className="w-3.5 h-3.5 text-accent" />
                    <span>Chia sẻ</span>
                  </button>

                  {interactMsg && (
                    <span
                      role="status"
                      className="px-3 py-1.5 rounded-xl bg-success-soft text-xs font-medium text-success-strong"
                    >
                      {interactMsg}
                    </span>
                  )}
                </div>
              )}
            </div>

            {/* Seal & Score Ledger */}
            <div className="flex flex-col sm:flex-row lg:flex-col items-center gap-5 p-5 rounded-2xl bg-cream border border-border-warm shrink-0">
              <HeritageStampSeal
                title={provider.stampTitle}
                location={provider.stampLocation}
                size="lg"
                tilted
              />
              {entry && (
                <div className="text-center space-y-1">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                    Điểm xếp hạng tuần
                  </p>
                  <p className="font-mono font-bold text-3xl text-accent tabular-nums leading-none">
                    {entry.weeklyScore.toFixed(1)}
                  </p>
                  <p className="text-xs text-ink-muted tabular-nums">
                    Social {entry.socialScore.toFixed(1)} · Exp {entry.experienceScore.toFixed(1)}
                  </p>
                  <p className="text-xs font-medium text-ink pt-0.5">
                    {entry.reviewCount} đánh giá xác thực
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Experiences Section */}
      <section>
        <div className="flex items-end justify-between gap-3 mb-6">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-accent">
              Lịch thực hành tại xưởng
            </p>
            <h2 className="mt-1 font-display font-bold text-2xl sm:text-3xl text-ink">
              Trải nghiệm đang mở ({providerTours.length})
            </h2>
          </div>
        </div>

        {providerTours.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center text-sm text-ink-muted">
            Xưởng hiện đang chuẩn bị lịch mở suất trải nghiệm mới.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {providerTours.map((tour) => (
              <TourCard
                key={tour.id}
                tour={tour}
                provider={provider}
                reviews={data.reviews}
                slots={data.slots}
                onNavigate={onNavigate}
              />
            ))}
          </div>
        )}
      </section>

      {/* Guest Reviews */}
      <section className="pt-8 border-t border-border-warm">
        <h2 className="font-display font-bold text-2xl text-ink mb-5">
          Đánh giá từ khách đã tham gia ({providerReviews.length})
        </h2>

        {providerReviews.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-border bg-surface p-8 text-center text-sm text-ink-muted">
            Chưa có đánh giá công khai nào cho xưởng.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {providerReviews.map((rev) => (
              <article
                key={rev.id}
                className="rounded-2xl border border-border-warm bg-surface p-5 shadow-[var(--shadow-soft)]"
              >
                <div className="flex items-center justify-between gap-2">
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
                        {new Date(rev.createdAt).toLocaleDateString('vi-VN')}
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
                  <div className="mt-3.5 pl-3.5 border-l-2 border-accent bg-cream/70 rounded-r-xl py-2 pr-3 text-xs text-ink-body">
                    <span className="font-bold text-accent block mb-0.5">
                      {provider.name} phản hồi:
                    </span>
                    {rev.providerReply}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
