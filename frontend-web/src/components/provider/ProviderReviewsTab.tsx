import React, { useMemo, useRef, useState } from 'react';
import { MessageSquare, Send, Sparkles } from 'lucide-react';
import { aiReviewReply } from '../../api/client';
import { useApp } from '../../context/AppContext';
import type { Review, Tour } from '../../types/domain';
import { FilterTabs, StarRating, StatusBadge } from '../ui/DesignSystem';
import { LucianRatingSummary } from '../lucian/LucianRatingSummary';

type ReviewFilter = 'all' | 'unreplied' | 'replied';

export function ProviderReviewsTab({
  reviews,
  tours,
}: {
  reviews: Review[];
  tours: Tour[];
}) {
  const { replyToReview, aiStatus } = useApp();
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [aiSuggestions, setAiSuggestions] = useState<Record<string, string[]>>({});
  const [aiLoadingId, setAiLoadingId] = useState<string | null>(null);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const replyingRef = useRef(false);
  const [aiErrors, setAiErrors] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState<ReviewFilter>('all');

  const handleSuggestReplies = async (reviewId: string) => {
    setAiLoadingId(reviewId);
    setAiErrors((prev) => {
      const next = { ...prev };
      delete next[reviewId];
      return next;
    });
    try {
      const res = await aiReviewReply(reviewId);
      setAiSuggestions((prev) => ({ ...prev, [reviewId]: res.suggestions || [] }));
    } catch (err) {
      setAiErrors((prev) => ({
        ...prev,
        [reviewId]:
          err instanceof Error ? err.message : 'Trợ lý AI tạm hết lượt, vui lòng thử lại sau.',
      }));
    } finally {
      setAiLoadingId(null);
    }
  };

  const tourMap = new Map(tours.map((t) => [t.id, t]));
  const avg =
    reviews.length > 0
      ? (reviews.reduce((s, r) => s + r.rating, 0) / reviews.length).toFixed(1)
      : null;
  const repliedCount = reviews.filter((r) => Boolean(r.providerReply)).length;
  const unrepliedCount = reviews.length - repliedCount;

  const filteredReviews = useMemo(() => {
    if (filter === 'unreplied') return reviews.filter((r) => !r.providerReply);
    if (filter === 'replied') return reviews.filter((r) => Boolean(r.providerReply));
    return reviews;
  }, [reviews, filter]);

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-border-warm bg-surface p-5 sm:p-6 shadow-[var(--shadow-soft)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display font-bold text-xl text-ink flex items-center gap-2">
              <MessageSquare className="w-5 h-5 text-accent" aria-hidden="true" />
              <span>Đánh giá từ du khách ({reviews.length})</span>
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Phản hồi tận tâm giúp gia tăng uy tín xưởng trên trang công khai và Bảng xếp hạng tuần.
            </p>
          </div>

          {avg && (
            <div className="flex flex-wrap items-center gap-2.5 text-xs">
              <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl bg-gold-soft border border-gold-border">
                <StarRating rating={Number(avg)} count={reviews.length} size="md" />
              </span>
              <StatusBadge tone="moss">
                Đã phản hồi {repliedCount}/{reviews.length}
              </StatusBadge>
            </div>
          )}
        </div>

        {reviews.length > 0 && (
          <div className="pt-4 border-t border-border-warm">
            <LucianRatingSummary ratings={reviews.map((r) => r.rating)} />
          </div>
        )}

        <div className="pt-4 border-t border-border-warm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <FilterTabs<ReviewFilter>
            items={[
              { id: 'all', label: 'Tất cả', count: reviews.length },
              { id: 'unreplied', label: 'Chưa phản hồi', count: unrepliedCount },
              { id: 'replied', label: 'Đã phản hồi', count: repliedCount },
            ]}
            value={filter}
            onChange={setFilter}
            variant="crimson"
            tone="surface"
            ariaLabel="Lọc đánh giá theo trạng thái phản hồi"
          />
          <span className="text-[11px] font-mono text-ink-muted tabular-nums shrink-0">
            Hiển thị {filteredReviews.length}/{reviews.length}
          </span>
        </div>
      </div>

      {reviews.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center text-sm text-ink-muted">
          Chưa có đánh giá nào cho các trải nghiệm của xưởng.
        </div>
      ) : filteredReviews.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center text-sm text-ink-muted">
          Không có đánh giá nào thuộc nhóm này.
        </div>
      ) : (
        <div className="space-y-4">
          {filteredReviews.map((rev) => (
            <article
              key={rev.id}
              className="rounded-2xl border border-border-warm bg-surface p-5 space-y-4 shadow-[var(--shadow-soft)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-9 h-9 rounded-full bg-accent-soft text-accent font-bold text-xs flex items-center justify-center shrink-0 border border-accent-border/70"
                    aria-hidden="true"
                  >
                    {rev.visitorName.trim().charAt(0).toUpperCase()}
                  </span>
                  <div>
                    <p className="font-semibold text-sm text-ink">{rev.visitorName}</p>
                    <p className="text-xs text-ink-muted">
                      {tourMap.get(rev.tourId)?.title} ·{' '}
                      <span className="tabular-nums">
                        {new Date(rev.createdAt).toLocaleDateString('vi-VN')}
                      </span>
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-gold-soft border border-gold-border">
                  <StarRating rating={rev.rating} size="sm" />
                </span>
              </div>

              <p className="text-sm text-ink-body leading-relaxed">{rev.comment}</p>

              {rev.providerReply ? (
                <div className="pl-3.5 border-l-2 border-moss bg-moss-soft/50 rounded-r-xl py-2.5 pr-3 text-xs text-ink-body">
                  <span className="font-bold text-moss block mb-0.5">
                    Phản hồi của xưởng:
                  </span>
                  {rev.providerReply}
                </div>
              ) : (
                <div className="rounded-xl border border-border-warm bg-canvas p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-ink-muted">
                      Phản hồi của xưởng
                    </span>
                    <StatusBadge tone="warning">Chưa phản hồi</StatusBadge>
                  </div>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      type="text"
                      maxLength={2000}
                      value={replyDrafts[rev.id] || ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))
                      }
                      placeholder="Viết lời cảm ơn hoặc phản hồi dành cho du khách..."
                      aria-label={`Nội dung phản hồi cho đánh giá của ${rev.visitorName}`}
                      className="flex-1 min-h-[44px] px-3.5 rounded-xl bg-surface border border-border text-xs text-ink focus:border-accent"
                    />
                    {aiStatus.enabled && (
                      <button
                        type="button"
                        disabled={aiLoadingId === rev.id}
                        onClick={() => void handleSuggestReplies(rev.id)}
                        className="min-h-[44px] px-3.5 rounded-xl border border-accent-border bg-accent-soft hover:bg-accent/15 disabled:opacity-60 text-accent text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>{aiLoadingId === rev.id ? 'Đang gợi ý...' : 'Gợi ý trả lời'}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={replyingId === rev.id}
                      onClick={async () => {
                        if (replyingRef.current) return;
                        const txt = (replyDrafts[rev.id] || '').trim();
                        if (!txt) {
                          setAiErrors((prev) => ({
                            ...prev,
                            [rev.id]: 'Vui lòng nhập nội dung phản hồi.',
                          }));
                          return;
                        }
                        replyingRef.current = true;
                        setReplyingId(rev.id);
                        setAiErrors((prev) => {
                          const next = { ...prev };
                          delete next[rev.id];
                          return next;
                        });
                        try {
                          await replyToReview(rev.id, txt);
                          setReplyDrafts((prev) => {
                            const next = { ...prev };
                            delete next[rev.id];
                            return next;
                          });
                        } catch (err) {
                          setAiErrors((prev) => ({
                            ...prev,
                            [rev.id]:
                              err instanceof Error
                                ? err.message
                                : 'Không thể gửi phản hồi đánh giá.',
                          }));
                        } finally {
                          replyingRef.current = false;
                          setReplyingId(null);
                        }
                      }}
                      className="min-h-[44px] px-4 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>{replyingId === rev.id ? 'Đang gửi...' : 'Gửi phản hồi'}</span>
                    </button>
                  </div>
                  {aiErrors[rev.id] && (
                    <p
                      role="alert"
                      className="text-[11px] font-medium text-warning-strong bg-warning-soft border border-warning-border px-3 py-2 rounded-xl"
                    >
                      {aiErrors[rev.id]}
                    </p>
                  )}
                  {aiSuggestions[rev.id] && aiSuggestions[rev.id].length > 0 && (
                    <div className="space-y-2 rounded-xl bg-cream/70 border border-border-warm p-3">
                      <p className="text-[11px] font-semibold text-ink-muted">
                        Chọn 1 gợi ý để điền vào ô trả lời:
                      </p>
                      <div className="grid grid-cols-1 gap-1.5">
                        {aiSuggestions[rev.id].map((sug, i) => (
                          <button
                            key={i}
                            type="button"
                            onClick={() =>
                              setReplyDrafts((prev) => ({ ...prev, [rev.id]: sug }))
                            }
                            className="text-left text-xs text-ink-body bg-surface hover:border-accent border border-border-warm rounded-lg px-3 py-2.5 transition-colors cursor-pointer"
                          >
                            {sug}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
