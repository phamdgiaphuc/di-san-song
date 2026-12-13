import React, { useState } from 'react';
import { ArrowLeft, MapPin, Phone, Star } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { HeritageStampSeal } from '../components/HeritageVisuals';
import { TourCard } from '../components/TourCard';

export function ProviderPublicPage({
  providerId,
  onNavigate,
}: {
  providerId: string;
  onNavigate: (to: string) => void;
}) {
  const { data, currentUser } = useApp();
  const [interactMsg, setInteractMsg] = useState<string | null>(null);
  const provider = data.providers.find((p) => p.id === providerId);
  const entry = data.leaderboard.find((e) => e.provider.id === providerId);
  const providerTours = data.tours.filter(
    (t) => t.providerId === providerId && t.isActive
  );
  const providerReviews = data.reviews.filter(
    (r) => r.providerId === providerId
  );

  if (!provider) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-[#2C221A]">
          Không tìm thấy làng nghề
        </h1>
        <button
          type="button"
          onClick={() => onNavigate('/leaderboard')}
          className="mt-4 px-5 py-2.5 rounded-lg bg-[#AD421E] text-[#FFFDF8] text-sm cursor-pointer"
        >
          Về bảng xếp hạng
        </button>
      </div>
    );
  }

  const interact = async (action: 'follow' | 'like' | 'share', label: string) => {
    if (!currentUser) {
      onNavigate(`/auth?redirect=${encodeURIComponent(`/providers/${providerId}`)}`);
      return;
    }
    try {
      if (action === 'share') await navigator.clipboard?.writeText(window.location.href).catch(() => undefined);
      const res = await apiFetch('/api/v1/interactions', {
        method: 'POST',
        body: JSON.stringify({ provider_id: providerId, action_type: action }),
      });
      setInteractMsg(res.counted ? `Đã ${label} làng nghề.` : `Bạn đã ${label} làng nghề trong tuần này.`);
    } catch (err) {
      setInteractMsg(err instanceof Error ? err.message : 'Thao tác thất bại.');
    }
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-10">
      <button
        type="button"
        onClick={() => onNavigate('/leaderboard')}
        className="inline-flex items-center gap-1.5 text-sm text-[#6C5E52] hover:text-[#2C221A] mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Bảng xếp hạng làng nghề</span>
      </button>

      <div className="rounded-2xl border border-[#E4DAC9] bg-[#FFFDF8] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="max-w-2xl">
          <p className="text-xs font-semibold tracking-[0.14em] text-[#AD421E] uppercase">
            Làng nghề {provider.craft} · Hạng #{entry?.rank || 1}
          </p>
          <h1 className="mt-2 font-display font-bold text-3xl sm:text-4xl text-[#2C221A]">
            {provider.name}
          </h1>
          <p className="mt-1 text-sm font-medium text-[#2C221A]">
            {provider.artisanName}
          </p>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6C5E52]">
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" />
              {provider.address}
            </span>
            <span className="inline-flex items-center gap-1 font-mono">
              <Phone className="w-3.5 h-3.5" />
              {provider.phone}
            </span>
          </div>
          <p className="mt-4 text-sm text-[#4A3E34] leading-relaxed">
            {provider.bio}
          </p>
          {currentUser?.role !== 'provider' && (
            <div className="mt-4 flex flex-wrap items-center gap-2">
              {(
                [
                  ['follow', 'Theo dõi', 'theo dõi'],
                  ['like', 'Thả tim', 'thả tim'],
                  ['share', 'Chia sẻ', 'chia sẻ'],
                ] as const
              ).map(([action, text, label]) => (
                <button
                  key={action}
                  type="button"
                  onClick={() => interact(action, label)}
                  className="px-3.5 py-1.5 rounded-lg border border-[#DDD1BE] bg-[#FBF7EE] hover:border-[#AD421E] text-xs font-medium cursor-pointer"
                >
                  {text}
                </button>
              ))}
              {interactMsg && (
                <span role="status" className="text-xs text-[#166534]">
                  {interactMsg}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-5 shrink-0">
          <HeritageStampSeal
            title={provider.stampTitle}
            location={provider.stampLocation}
            size="lg"
          />
          <div className="text-right">
            <p className="text-xs text-[#6C5E52]">Điểm tuần</p>
            <p className="font-mono font-bold text-3xl text-[#AD421E] tabular-nums">
              {entry?.weeklyScore.toFixed(1)}
            </p>
            <p className="text-xs text-[#6C5E52] mt-1 tabular-nums">
              {entry?.reviewCount || 0} đánh giá xác thực
            </p>
          </div>
        </div>
      </div>

      <section className="mt-12">
        <h2 className="font-display font-bold text-2xl text-[#2C221A] mb-6">
          Trải nghiệm đang mở tại {provider.name}
        </h2>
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
      </section>

      <section className="mt-12 pt-8 border-t border-[#E4DAC9]">
        <h2 className="font-display font-bold text-2xl text-[#2C221A] mb-5">
          Đánh giá từ khách đã tham gia ({providerReviews.length})
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {providerReviews.map((rev) => (
            <div
              key={rev.id}
              className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5"
            >
              <div className="flex items-center justify-between">
                <span className="font-semibold text-sm text-[#2C221A]">
                  {rev.visitorName}
                </span>
                <span className="inline-flex items-center gap-1 text-xs font-medium tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-[#C97B2B] text-[#C97B2B]" />
                  {rev.rating}.0
                </span>
              </div>
              <p className="mt-2 text-sm text-[#4A3E34] leading-relaxed">
                {rev.comment}
              </p>
              {rev.providerReply && (
                <div className="mt-3 pt-3 border-t border-[#EFE6D6] text-xs text-[#6C5E52]">
                  <span className="font-semibold text-[#AD421E]">
                    {provider.name} trả lời:{' '}
                  </span>
                  {rev.providerReply}
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
