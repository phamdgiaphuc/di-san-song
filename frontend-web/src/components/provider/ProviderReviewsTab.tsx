import React, { useRef, useState } from 'react';
import { MessageSquare, Send, Sparkles, Star } from 'lucide-react';
import { aiReviewReply } from '../../api/client';
import { useApp } from '../../context/AppContext';
import type { Review, Tour } from '../../types/domain';
import { ScrollableArea } from '../ui/DesignSystem';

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

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-border-warm bg-surface p-5 flex flex-wrap items-center justify-between gap-4 shadow-[var(--shadow-soft)]">
        <div>
          <h2 className="font-display font-bold text-xl text-ink flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-accent" />
            <span>Đánh giá từ du khách ({reviews.length})</span>
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Phản hồi tận tâm giúp gia tăng uy tín xưởng trên trang công khai và Bảng xếp hạng tuần.
          </p>
        </div>

        {avg && (
          <div className="flex items-center gap-3 text-xs">
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gold-soft border border-gold-border text-gold font-bold">
              <Star className="w-3.5 h-3.5 fill-current" />
              {avg} / 5.0
            </span>
            <span className="px-3 py-1.5 rounded-xl bg-surface-muted font-semibold text-ink-body">
              Đã phản hồi {repliedCount}/{reviews.length}
            </span>
          </div>
        )}
      </div>

      {reviews.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-surface p-10 text-center text-sm text-ink-muted">
          Chưa có đánh giá nào cho các trải nghiệm của xưởng.
        </div>
      ) : (
        <ScrollableArea
          framed
          tone="cream"
          maxHeightClass="max-h-[600px]"
          ariaLabel="Danh sách đánh giá từ du khách"
          contentClassName="space-y-4 p-0.5"
        >
          {reviews.map((rev) => (
            <article
              key={rev.id}
              className="rounded-2xl border border-border-warm bg-surface p-5 space-y-3.5 shadow-[var(--shadow-soft)]"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <span
                    className="w-8 h-8 rounded-full bg-accent-soft text-accent font-bold text-xs flex items-center justify-center shrink-0"
                    aria-hidden="true"
                  >
                    {rev.visitorName.trim().charAt(0).toUpperCase()}
                  </span>
                  <div>
                    <p className="font-semibold text-sm text-ink">{rev.visitorName}</p>
                    <p className="text-xs text-ink-muted">
                      {tourMap.get(rev.tourId)?.title} ·{' '}
                      {new Date(rev.createdAt).toLocaleDateString('vi-VN')}
                    </p>
                  </div>
                </div>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-muted text-xs font-semibold text-ink tabular-nums">
                  <Star className="w-3.5 h-3.5 fill-gold-bright text-gold-bright" />
                  {rev.rating}.0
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
                <div className="space-y-2.5 pt-1">
                  <div className="flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      maxLength={2000}
                      value={replyDrafts[rev.id] || ''}
                      onChange={(e) =>
                        setReplyDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))
                      }
                      placeholder="Viết lời cảm ơn hoặc phản hồi dành cho du khách..."
                      className="flex-1 h-10 px-3.5 rounded-xl bg-canvas border border-border text-xs text-ink"
                    />
                    {aiStatus.enabled && (
                      <button
                        type="button"
                        disabled={aiLoadingId === rev.id}
                        onClick={() => void handleSuggestReplies(rev.id)}
                        className="px-3.5 h-10 rounded-xl border border-accent-border bg-accent-soft hover:bg-accent/15 disabled:opacity-60 text-accent text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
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
                      className="px-4 h-10 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>{replyingId === rev.id ? 'Đang gửi...' : 'Gửi phản hồi'}</span>
                    </button>
                  </div>
                  {aiErrors[rev.id] && (
                    <p className="text-[11px] font-medium text-warning-strong bg-warning-soft border border-warning-border px-3 py-1.5 rounded-xl">
                      {aiErrors[rev.id]}
                    </p>
                  )}
                  {aiSuggestions[rev.id] && aiSuggestions[rev.id].length > 0 && (
                    <div className="space-y-1.5 rounded-xl bg-cream/70 border border-border-warm p-2.5">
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
                            className="text-left text-xs text-ink-body bg-surface hover:border-accent border border-border-warm rounded-lg px-3 py-2 transition-colors cursor-pointer"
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
        </ScrollableArea>
      )}
    </div>
  );
}
