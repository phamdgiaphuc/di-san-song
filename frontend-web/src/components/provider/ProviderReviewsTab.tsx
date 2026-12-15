import React, { useState } from 'react';
import { MessageSquare, Star } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { Review, Tour } from '../../types/domain';

export function ProviderReviewsTab({
  reviews,
  tours,
}: {
  reviews: Review[];
  tours: Tour[];
}) {
  const { replyToReview } = useApp();
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const tourMap = new Map(tours.map((t) => [t.id, t]));

  return (
    <div className="space-y-4">
      <h2 className="font-display font-bold text-xl text-ink flex items-center gap-2">
        <MessageSquare className="w-5 h-5 text-accent" />
        <span>Đánh giá từ khách hàng ({reviews.length})</span>
      </h2>

      {reviews.length === 0 ? (
        <div className="rounded-xl border border-border-warm bg-surface p-8 text-center text-sm text-ink-muted">
          Chưa có đánh giá nào cho các tour của xưởng.
        </div>
      ) : (
        reviews.map((rev) => (
          <div key={rev.id} className="rounded-xl border border-border-warm bg-surface p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="font-semibold text-sm text-ink">{rev.visitorName}</p>
                <p className="text-xs text-ink-muted">{tourMap.get(rev.tourId)?.title}</p>
              </div>
              <span className="inline-flex items-center gap-1 text-xs font-semibold">
                <Star className="w-4 h-4 fill-[#C97B2B] text-[#C97B2B]" />
                {rev.rating}.0
              </span>
            </div>
            <p className="text-sm text-[#4A3E34]">{rev.comment}</p>
            {rev.providerReply ? (
              <div className="p-3 rounded-lg bg-cream text-xs text-ink">
                <span className="font-semibold text-accent">Phản hồi của bạn: </span>
                {rev.providerReply}
              </div>
            ) : (
              <div className="flex gap-2">
                <input
                  type="text"
                  value={replyDrafts[rev.id] || ''}
                  onChange={(e) =>
                    setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))
                  }
                  placeholder="Viết lời cảm ơn hoặc phản hồi cho khách..."
                  className="flex-1 h-11 px-3 rounded-lg bg-canvas border border-border text-xs"
                />
                <button
                  type="button"
                  onClick={async () => {
                    const txt = (replyDrafts[rev.id] || '').trim();
                    if (!txt) return;
                    await replyToReview(rev.id, txt);
                  }}
                  className="px-4 h-11 rounded-lg bg-accent text-white text-xs font-medium cursor-pointer"
                >
                  Gửi trả lời
                </button>
              </div>
            )}
          </div>
        ))
      )}
    </div>
  );
}
