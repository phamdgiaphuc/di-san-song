import React, { useState } from 'react';
import {
  Calendar,
  Clock,
  CreditCard,
  ExternalLink,
  Package,
  RefreshCw,
  Star,
  XCircle,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { formatSlotDate, formatVND, getSlotRemaining } from '../utils/business';
import {
  BOOKING_STATUS_META,
  CRAFT_DELIVERY_LABELS,
  canUserRescheduleOrCancel,
  getBookableTourSlots,
} from '../utils/workflow';
import { QrCodeSvg } from '../components/HeritageVisuals';
import { HoldCountdown } from './TourDetailPage';

export function JourneyPage({
  onNavigate,
}: {
  onNavigate: (to: string) => void;
}) {
  const {
    data,
    currentUser,
    cancelBookingByUser,
    rescheduleBooking,
    submitReview,
  } = useApp();

  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);
  const [reschedulingId, setReschedulingId] = useState<string | null>(null);
  const [reviewingId, setReviewingId] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');

  if (!currentUser || currentUser.role !== 'customer') {
    return null;
  }

  const myBookings = [...data.bookings].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );

  const handleCancel = async (bookingId: string, policyNote: string) => {
    setFeedback(null);
    const res = await cancelBookingByUser(bookingId);
    setFeedback({ ok: res.ok, text: res.message || policyNote });
  };

  const handleReschedule = async (bookingId: string, newSlotId: string) => {
    setFeedback(null);
    const res = await rescheduleBooking(bookingId, newSlotId);
    setFeedback({ ok: res.ok, text: res.message });
    if (res.ok) setReschedulingId(null);
  };

  const handleReviewSubmit = async (bookingId: string) => {
    setFeedback(null);
    const res = await submitReview(bookingId, rating, comment);
    if (!res.ok) {
      setFeedback({ ok: false, text: res.error || 'Không thể gửi đánh giá.' });
      return;
    }
    setReviewingId(null);
    setComment('');
    setRating(5);
    setFeedback({ ok: true, text: 'Cảm ơn bạn đã gửi đánh giá trải nghiệm!' });
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
      <div className="pb-6 border-b border-[#E4DAC9] flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-semibold tracking-[0.14em] text-[#AD421E] uppercase">
            Hành trình của {currentUser.name}
          </p>
          <h1 className="mt-2 font-display font-bold text-3xl sm:text-4xl text-[#2C221A]">
            Quản lý đơn đặt & Vé QR
          </h1>
          <p className="mt-2 text-sm text-[#6C5E52]">
            Theo dõi trạng thái giữ chỗ 15 phút, thanh toán qua cổng thanh toán, hủy hoàn tiền
            theo chính sách (≥48h: 100%, 24–48h: 50%, &lt;24h: 0%) và gửi đánh giá sau check-in.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('/tours')}
          className="px-4 py-2.5 rounded-lg bg-[#AD421E] hover:bg-[#913415] text-white text-sm font-medium cursor-pointer"
        >
          Đặt thêm trải nghiệm
        </button>
      </div>

      {feedback && (
        <div
          role="status"
          className={`mt-6 px-4 py-3 rounded-xl text-sm border ${
            feedback.ok
              ? 'bg-[#DCFCE7] border-[#BBF7D0] text-[#166534]'
              : 'bg-[#FEE2E2] border-[#FCA5A5] text-[#991B1B]'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {myBookings.length === 0 ? (
        <div className="mt-10 rounded-2xl border border-[#E4DAC9] bg-[#FFFDF8] p-10 text-center">
          <p className="font-display font-semibold text-lg text-[#2C221A]">
            Bạn chưa có đơn trải nghiệm nào
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/tours')}
            className="mt-4 px-5 py-2.5 rounded-lg bg-[#AD421E] text-white text-sm font-medium cursor-pointer"
          >
            Khám phá 12 làng nghề
          </button>
        </div>
      ) : (
        <div className="mt-8 space-y-5">
          {myBookings.map((bk) => {
            const tour = data.tours.find((t) => t.id === bk.tourId);
            const provider = data.providers.find((p) => p.id === bk.providerId);
            const slot = data.slots.find((s) => s.id === bk.slotId);
            const statusMeta = BOOKING_STATUS_META[bk.status];
            const policy = canUserRescheduleOrCancel(bk, slot);
            const bookableSlots = tour
              ? getBookableTourSlots(data.slots, tour.id).filter(
                  (s) => s.id !== bk.slotId && getSlotRemaining(s) >= bk.guests
                )
              : [];
            const craftMeta = bk.craftStatus ? CRAFT_DELIVERY_LABELS[bk.craftStatus] : null;
            const canReview =
              (bk.status === 'checked_in' || bk.status === 'completed') && !bk.reviewId;

            return (
              <div
                key={bk.id}
                className="rounded-2xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 sm:p-6"
              >
                <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
                  <div className="space-y-1.5 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-[#2C221A]">
                        {bk.code}
                      </span>
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${statusMeta?.cls || ''}`}
                      >
                        {statusMeta?.label || bk.status}
                      </span>
                      {bk.refundAmount ? (
                        <span className="px-2.5 py-0.5 rounded-full text-xs font-medium bg-[#CCFBF1] text-[#0F766E]">
                          Hoàn tiền: {formatVND(bk.refundAmount)} ({bk.paymentStatus})
                        </span>
                      ) : null}
                    </div>

                    <h2 className="font-display font-bold text-xl text-[#2C221A]">
                      {tour?.title || 'Trải nghiệm làng nghề'}
                    </h2>
                    <p className="text-sm text-[#6C5E52]">
                      {provider?.name} · {bk.guests} khách ·{' '}
                      <span className="font-mono font-semibold text-[#2C221A]">
                        {formatVND(bk.totalAmount)}
                      </span>
                    </p>
                    {slot && (
                      <p className="text-xs text-[#6C5E52] inline-flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-[#AD421E]" />
                        {formatSlotDate(slot.date)} · {slot.startTime} (UTC+7)
                      </p>
                    )}

                    {craftMeta && bk.craftStatus !== 'none' && (
                      <div className="pt-1">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium ${craftMeta.cls}`}
                        >
                          <Package className="w-3.5 h-3.5" />
                          Thành phẩm: {craftMeta.label}
                          {bk.craftNote ? ` (${bk.craftNote})` : ''}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Real QR only when confirmed */}
                  {bk.status === 'confirmed' && bk.checkinToken && (
                    <div className="flex flex-col items-center p-3 rounded-xl bg-[#FBF7EE] border border-[#E4DAC9] shrink-0">
                      <QrCodeSvg value={bk.checkinToken} size={112} />
                      <span className="mt-1.5 font-mono text-[11px] text-[#6C5E52]">
                        QR Check-in ES256
                      </span>
                    </div>
                  )}
                </div>

                {/* Actions */}
                <div className="mt-4 pt-4 border-t border-[#EFE6D6] flex flex-wrap items-center gap-2.5">
                  {bk.status === 'pending' && bk.orderRef && (
                    <button
                      type="button"
                      onClick={() =>
                        onNavigate(`/dev/mock-pay?order_ref=${encodeURIComponent(bk.orderRef!)}`)
                      }
                      className="px-4 py-2 rounded-lg bg-[#AD421E] hover:bg-[#913415] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <CreditCard className="w-3.5 h-3.5" />
                      <span>Thanh toán qua Cổng thanh toán</span>
                      <ExternalLink className="w-3 h-3" />
                    </button>
                  )}

                  {bk.status === 'pending' && (
                    <span className="text-xs text-[#B45309] inline-flex items-center gap-1">
                      <Clock className="w-3.5 h-3.5" />
                      Giữ chỗ đến{' '}
                      {new Date(bk.holdExpiresAt).toLocaleTimeString('vi-VN', {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}{' '}
                      · còn <HoldCountdown expiresAt={bk.holdExpiresAt} />
                    </span>
                  )}

                  {policy.canReschedule && bookableSlots.length > 0 && (
                    <button
                      type="button"
                      onClick={() =>
                        setReschedulingId(reschedulingId === bk.id ? null : bk.id)
                      }
                      className="px-3.5 py-2 rounded-lg border border-[#DDD1BE] bg-[#FBF7EE] text-xs font-medium text-[#2C221A] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      <span>Đổi khung giờ</span>
                    </button>
                  )}

                  {policy.canCancel && (
                    <button
                      type="button"
                      onClick={() => handleCancel(bk.id, policy.policyNote)}
                      className="px-3.5 py-2 rounded-lg border border-[#FCA5A5] bg-[#FEF2F2] text-xs font-medium text-[#991B1B] inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>
                        Hủy đơn ({bk.status === 'confirmed' ? `hoàn ${policy.refundPercent}%` : 'miễn phí'})
                      </span>
                    </button>
                  )}

                  {canReview && (
                    <button
                      type="button"
                      onClick={() =>
                        setReviewingId(reviewingId === bk.id ? null : bk.id)
                      }
                      className="px-3.5 py-2 rounded-lg bg-[#2C221A] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Star className="w-3.5 h-3.5" />
                      <span>Viết đánh giá</span>
                    </button>
                  )}
                </div>

                {(bk.status === 'pending' || bk.status === 'confirmed') && (
                  <p className="mt-2 text-[11px] text-[#6C5E52]">{policy.policyNote}</p>
                )}

                {reschedulingId === bk.id && (
                  <div className="mt-4 p-4 rounded-xl bg-[#FBF7EE] border border-[#E4DAC9] space-y-2">
                    <p className="text-xs font-semibold text-[#2C221A]">Chọn khung giờ mới:</p>
                    <div className="flex flex-wrap gap-2">
                      {bookableSlots.map((ns) => (
                        <button
                          key={ns.id}
                          type="button"
                          onClick={() => handleReschedule(bk.id, ns.id)}
                          className="px-3 py-1.5 rounded-lg border border-[#DDD1BE] bg-white hover:border-[#AD421E] text-xs cursor-pointer"
                        >
                          {formatSlotDate(ns.date)} · {ns.startTime} (còn {getSlotRemaining(ns)})
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {reviewingId === bk.id && (
                  <div className="mt-4 p-4 rounded-xl bg-[#FBF7EE] border border-[#E4DAC9] space-y-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-[#2C221A]">Chọn số sao:</span>
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setRating(n)}
                          className="cursor-pointer"
                        >
                          <Star
                            className={`w-5 h-5 ${
                              n <= rating
                                ? 'fill-[#C97B2B] text-[#C97B2B]'
                                : 'text-[#DDD1BE]'
                            }`}
                          />
                        </button>
                      ))}
                    </div>
                    <textarea
                      rows={3}
                      value={comment}
                      onChange={(e) => setComment(e.target.value)}
                      placeholder="Chia sẻ cảm nhận thực tế về buổi trải nghiệm..."
                      className="w-full p-3 rounded-lg bg-white border border-[#DDD1BE] text-sm"
                    />
                    <button
                      type="button"
                      onClick={() => handleReviewSubmit(bk.id)}
                      className="px-4 py-2 rounded-lg bg-[#AD421E] text-white text-xs font-medium cursor-pointer"
                    >
                      Gửi đánh giá
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
