import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  CreditCard,
  ExternalLink,
  Lock,
  MapPin,
  Minus,
  Plus,
  Sparkles,
  Star,
  Tag,
  UserPlus,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { BookingCompanion, TourSlot } from '../types/domain';
import {
  formatDuration,
  formatSlotDate,
  formatVND,
  getSlotRemaining,
} from '../utils/business';
import { BOOKING_STATUS_META, calculateBookingTotal } from '../utils/workflow';
import { CraftImage, QrCodeSvg } from '../components/HeritageVisuals';

export function HoldCountdown({ expiresAt }: { expiresAt: string }) {
  const [secs, setSecs] = useState(() =>
    Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000))
  );
  useEffect(() => {
    const id = setInterval(() => {
      setSecs(Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000)));
    }, 1000);
    return () => clearInterval(id);
  }, [expiresAt]);

  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  return (
    <span className="font-mono font-semibold text-[#B45309]">
      {secs > 0 ? `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}` : 'Đã hết hạn'}
    </span>
  );
}

function SlotPreview({ slots }: { slots: TourSlot[] }) {
  if (slots.length === 0) return <p className="text-xs text-[#6C5E52]">Chưa có suất nào được mở.</p>;
  return (
    <div className="text-left space-y-1.5">
      <p className="text-sm font-medium text-[#2C221A]">Khung giờ (Giờ Việt Nam UTC+7)</p>
      <ul className="max-h-48 overflow-y-auto space-y-1.5">
        {slots.map((s) => (
          <li key={s.id} className="px-3.5 py-2 rounded-xl border border-[#E4DAC9] bg-[#FBF7EE] flex justify-between text-xs">
            <span className="font-semibold text-[#2C221A]">
              {formatSlotDate(s.date)} · {s.startTime}
            </span>
            <span className="font-mono text-[#6C5E52]">
              {s.isLocked || s.status !== 'open' ? 'Đã đóng' : `Còn ${getSlotRemaining(s)} chỗ`}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function TourDetailPage({
  tourId,
  onNavigate,
}: {
  tourId: string;
  onNavigate: (to: string) => void;
}) {
  const { data, currentUser, createBooking } = useApp();

  const tour = data.tours.find((t) => t.id === tourId);
  const provider = tour ? data.providers.find((p) => p.id === tour.providerId) : undefined;
  const slots = data.slots
    .filter((s) => s.tourId === tourId)
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  const tourReviews = [...data.reviews.filter((r) => r.tourId === tourId)].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );

  const firstBookable = slots.find(
    (s) => !s.isLocked && (!s.status || s.status === 'open') && getSlotRemaining(s) > 0
  );
  const [selectedSlotId, setSelectedSlotId] = useState<string>(
    firstBookable?.id || slots[0]?.id || ''
  );
  const [guests, setGuests] = useState(2);
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [companions, setCompanions] = useState<BookingCompanion[]>([]);
  const [voucherCode, setVoucherCode] = useState('');
  const [visitorName, setVisitorName] = useState(
    currentUser?.role === 'customer' ? currentUser.name : ''
  );
  const [visitorCccd, setVisitorCccd] = useState(
    currentUser?.role === 'customer' ? currentUser.cccd || '' : ''
  );
  const [visitorPhone, setVisitorPhone] = useState(
    currentUser?.role === 'customer' ? currentUser.phone : ''
  );
  const [visitorEmail, setVisitorEmail] = useState(
    currentUser?.role === 'customer' ? currentUser.email || '' : ''
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [activeBookingId, setActiveBookingId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedSlotId && firstBookable) {
      setSelectedSlotId(firstBookable.id);
    }
  }, [selectedSlotId, firstBookable]);

  useEffect(() => {
    if (currentUser?.role === 'customer') {
      setVisitorName((prev) => prev || currentUser.name);
      setVisitorPhone((prev) => prev || currentUser.phone);
      setVisitorCccd((prev) => prev || currentUser.cccd || '');
      setVisitorEmail((prev) => prev || currentUser.email || '');
    }
  }, [currentUser]);

  if (!tour || !provider) {
    return (
      <div className="max-w-4xl mx-auto px-4 py-16 text-center">
        <h1 className="font-display text-2xl font-bold text-[#2C221A]">
          Không tìm thấy trải nghiệm
        </h1>
        <button
          type="button"
          onClick={() => onNavigate('/tours')}
          className="mt-4 px-5 py-2.5 rounded-lg bg-[#AD421E] text-[#FFFDF8] text-sm font-medium cursor-pointer"
        >
          Quay lại danh sách
        </button>
      </div>
    );
  }

  const selectedSlot = slots.find((s) => s.id === selectedSlotId);
  const slotRemaining = selectedSlot ? getSlotRemaining(selectedSlot) : 0;
  const activeBooking = activeBookingId
    ? data.bookings.find((b) => b.id === activeBookingId) || null
    : null;

  const selectedAddons = (tour.addons || []).filter((a) => selectedAddonIds.includes(a.id));
  const unlockedVouchers = data.passport?.unlockedVouchers || [];
  const cleanVoucher = voucherCode.trim().toUpperCase();
  const voucherPct =
    cleanVoucher === 'DISAN15' && unlockedVouchers.includes('DISAN15')
      ? 15
      : cleanVoucher === 'DISAN10' && unlockedVouchers.includes('DISAN10')
        ? 10
        : 0;

  const priceBreakdown = calculateBookingTotal({
    pricePerPerson: tour.pricePerPerson,
    guests,
    selectedAddons,
    groupDiscountMinGuests: tour.groupDiscountMinGuests,
    groupDiscountPercent: tour.groupDiscountPercent,
    voucherDiscountPercent: voucherPct,
  });

  const toggleAddon = (addonId: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(addonId) ? prev.filter((id) => id !== addonId) : [...prev, addonId]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!selectedSlot) {
      setErrorMsg('Vui lòng chọn khung giờ tham gia.');
      return;
    }
    setSubmitting(true);
    const res = await createBooking({
      tourId: tour.id,
      slotId: selectedSlot.id,
      guests,
      visitorName,
      visitorCccd,
      visitorPhone,
      visitorEmail,
      selectedAddonIds,
      companions,
      voucherCode: cleanVoucher || undefined,
    });
    setSubmitting(false);
    if ('error' in res) {
      setErrorMsg(res.error);
      return;
    }
    setActiveBookingId(res.booking.id);
  };

  const avgRating =
    tourReviews.length > 0
      ? (tourReviews.reduce((s, r) => s + r.rating, 0) / tourReviews.length).toFixed(1)
      : null;

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      <button
        type="button"
        onClick={() => onNavigate('/tours')}
        className="inline-flex items-center gap-1.5 text-sm text-[#6C5E52] hover:text-[#2C221A] mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Tất cả trải nghiệm</span>
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Left Column */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-2xl overflow-hidden border border-[#E4DAC9] bg-[#EFE6D6] aspect-[16/10]">
            <CraftImage
              src={tour.imageUrl}
              alt={tour.title}
              craft={tour.craft}
              className="w-full h-full object-cover"
            />
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-[#AD421E]">
              <span>{tour.craft}</span>
              <span>·</span>
              <a
                href={`/providers/${provider.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  onNavigate(`/providers/${provider.id}`);
                }}
                className="underline hover:text-[#913415]"
              >
                {provider.name}
              </a>
            </div>
            <h1 className="mt-2 font-display font-bold text-3xl sm:text-4xl text-[#2C221A]">
              {tour.title}
            </h1>
            <div className="mt-3 flex flex-wrap items-center gap-4 text-sm text-[#6C5E52]">
              <span className="inline-flex items-center gap-1.5">
                <MapPin className="w-4 h-4 text-[#AD421E]" />
                {provider.address}
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock className="w-4 h-4 text-[#AD421E]" />
                {formatDuration(tour.durationMinutes)}
              </span>
              {avgRating && (
                <span className="inline-flex items-center gap-1 text-[#2C221A] font-medium">
                  <Star className="w-4 h-4 fill-[#C97B2B] text-[#C97B2B]" />
                  {avgRating} ({tourReviews.length} đánh giá)
                </span>
              )}
            </div>
            <p className="mt-4 text-base text-[#4A3E34] leading-relaxed">{tour.description}</p>
          </div>

          {tour.highlights.length > 0 && (
            <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5">
              <h2 className="font-display font-semibold text-lg text-[#2C221A] mb-3">
                Điểm nổi bật trong buổi trải nghiệm
              </h2>
              <ul className="space-y-2 text-sm text-[#4A3E34]">
                {tour.highlights.map((h) => (
                  <li key={h} className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-[#166534] shrink-0 mt-0.5" />
                    <span>{h}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Reviews */}
          <div className="pt-4 border-t border-[#E4DAC9]">
            <h2 className="font-display font-bold text-2xl text-[#2C221A] mb-4">
              Đánh giá từ khách đã tham gia ({tourReviews.length})
            </h2>
            {tourReviews.length === 0 ? (
              <p className="text-sm text-[#6C5E52]">Chưa có đánh giá nào cho tour này.</p>
            ) : (
              <div className="space-y-3">
                {tourReviews.map((rev) => (
                  <div key={rev.id} className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-4">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sm text-[#2C221A]">
                        {rev.visitorName}
                      </span>
                      <span className="inline-flex items-center gap-1 text-xs font-medium">
                        <Star className="w-3.5 h-3.5 fill-[#C97B2B] text-[#C97B2B]" />
                        {rev.rating}.0
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-[#4A3E34]">{rev.comment}</p>
                    {rev.providerReply && (
                      <div className="mt-2.5 pt-2.5 border-t border-[#EFE6D6] text-xs text-[#6C5E52]">
                        <span className="font-semibold text-[#AD421E]">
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

        {/* Right Column: Booking Panel */}
        <div className="lg:col-span-5">
          <div className="sticky top-22 rounded-2xl border border-[#E4DAC9] bg-[#FFFDF8] p-6">
            <div className="flex items-baseline justify-between pb-4 border-b border-[#EFE6D6]">
              <div>
                <p className="text-xs text-[#6C5E52]">Giá trải nghiệm</p>
                <p className="font-display font-bold text-2xl text-[#2C221A] tabular-nums">
                  {formatVND(tour.pricePerPerson)}
                  <span className="text-sm font-normal text-[#6C5E52]"> / khách</span>
                </p>
              </div>
              {tour.groupDiscountMinGuests && tour.groupDiscountPercent && (
                <span className="px-2.5 py-1 rounded-full bg-[#DCFCE7] text-[#166534] text-xs font-medium">
                  Nhóm {tour.groupDiscountMinGuests}+ giảm {tour.groupDiscountPercent}%
                </span>
              )}
            </div>

            {activeBooking ? (
              <div className="mt-5 space-y-4">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-sm font-bold text-[#2C221A]">
                    {activeBooking.code}
                  </span>
                  <span
                    className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                      BOOKING_STATUS_META[activeBooking.status]?.cls || ''
                    }`}
                  >
                    {BOOKING_STATUS_META[activeBooking.status]?.label || activeBooking.status}
                  </span>
                </div>

                {activeBooking.status === 'pending' && (
                  <div className="rounded-xl border border-[#FCD34D] bg-[#FFFBEB] p-4 space-y-3 text-sm">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-[#92400E] font-medium">Thời gian giữ chỗ còn lại:</span>
                      <HoldCountdown expiresAt={activeBooking.holdExpiresAt} />
                    </div>
                    <p className="text-xs text-[#6C5E52] leading-relaxed">
                      Theo quy định bảo mật, khách hàng không tự xác nhận thanh toán. Vui lòng thanh
                      toán qua cổng thanh toán bên dưới (hoặc chờ Super Admin đối soát chuyển khoản).
                    </p>
                    <div className="flex flex-col items-center gap-2 py-2 bg-white rounded-lg border border-[#E4DAC9]">
                      <QrCodeSvg
                        value={`VIETQR:${activeBooking.orderRef || activeBooking.code}:${activeBooking.totalAmount}`}
                        size={140}
                      />
                      <span className="font-mono text-xs text-[#2C221A]">
                        {formatVND(activeBooking.totalAmount)} · Nội dung: {activeBooking.code}
                      </span>
                    </div>
                    {activeBooking.orderRef && (
                      <button
                        type="button"
                        onClick={() =>
                          onNavigate(`/dev/mock-pay?order_ref=${encodeURIComponent(activeBooking.orderRef!)}`)
                        }
                        className="w-full h-11 rounded-lg bg-[#AD421E] hover:bg-[#913415] text-white text-sm font-medium inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <CreditCard className="w-4 h-4" />
                        <span>Thanh toán qua Cổng thanh toán</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                {activeBooking.status === 'confirmed' && activeBooking.checkinToken && (
                  <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] p-4 text-center space-y-3">
                    <p className="text-sm font-semibold text-[#166534]">
                      Đã xác nhận thanh toán · Xuất trình mã QR khi đến xưởng
                    </p>
                    <div className="flex justify-center">
                      <QrCodeSvg value={activeBooking.checkinToken} size={168} />
                    </div>
                    <p className="font-mono text-xs text-[#6C5E52]">
                      Mã đơn: {activeBooking.code} (QR ký số ES256 dùng 1 lần)
                    </p>
                  </div>
                )}

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('/journey')}
                    className="flex-1 h-10 rounded-lg border border-[#DDD1BE] bg-[#FBF7EE] text-sm font-medium text-[#2C221A] cursor-pointer"
                  >
                    Xem Hành trình
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveBookingId(null)}
                    className="px-4 h-10 rounded-lg border border-[#DDD1BE] text-xs text-[#6C5E52] cursor-pointer"
                  >
                    Đặt suất khác
                  </button>
                </div>
              </div>
            ) : !currentUser ? (
              <div className="mt-5 text-center space-y-3 py-4">
                <SlotPreview slots={slots} />
                <p className="text-sm text-[#6C5E52]">
                  Vui lòng đăng nhập tài khoản Khách (User) để đặt suất và giữ chỗ 15 phút.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate(`/auth?redirect=${encodeURIComponent(`/tours/${tour.id}`)}`)
                  }
                  className="w-full h-11 rounded-lg bg-[#AD421E] hover:bg-[#913415] text-white text-sm font-medium cursor-pointer"
                >
                  Đăng nhập để đặt chỗ
                </button>
              </div>
            ) : currentUser.role !== 'customer' ? (
              <div className="mt-5 rounded-xl bg-[#FEF3C7] p-4 text-xs text-[#92400E]">
                Bạn đang đăng nhập với vai trò Làng nghề (Provider). Hãy dùng tài khoản Khách (User) để đặt suất trải nghiệm.
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="mt-5 space-y-4">
                <div>
                  <label className="block text-sm font-medium text-[#2C221A] mb-2">
                    <span className="inline-flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-[#AD421E]" />
                      Chọn khung giờ (Giờ Việt Nam UTC+7)
                    </span>
                  </label>
                  <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                    {slots.length === 0 ? (
                      <p className="text-xs text-[#6C5E52]">Chưa có suất nào được mở.</p>
                    ) : (
                      slots.map((slot) => {
                        const rem = getSlotRemaining(slot);
                        const disabled =
                          slot.isLocked ||
                          (slot.status && slot.status !== 'open') ||
                          rem <= 0;
                        const active = selectedSlotId === slot.id;
                        return (
                          <button
                            key={slot.id}
                            type="button"
                            disabled={disabled}
                            onClick={() => setSelectedSlotId(slot.id)}
                            className={`w-full px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between text-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                              active
                                ? 'border-[#AD421E] bg-[#F9EBE4]'
                                : 'border-[#E4DAC9] bg-[#FBF7EE] hover:border-[#CBBBA3]'
                            }`}
                          >
                            <div>
                              <span className="font-semibold text-[#2C221A]">
                                {formatSlotDate(slot.date)} · {slot.startTime}
                              </span>
                            </div>
                            <span className="font-mono text-[#6C5E52]">
                              {slot.isLocked ? (
                                <span className="inline-flex items-center gap-1">
                                  <Lock className="w-3 h-3" /> Tạm khóa
                                </span>
                              ) : rem > 0 ? (
                                `Còn ${rem} chỗ`
                              ) : (
                                'Hết chỗ'
                              )}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Guests */}
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-[#2C221A] inline-flex items-center gap-1.5">
                    <Users className="w-4 h-4 text-[#AD421E]" />
                    Số khách
                  </span>
                  <div className="inline-flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setGuests((g) => Math.max(1, g - 1))}
                      className="w-8 h-8 rounded-lg border border-[#DDD1BE] flex items-center justify-center cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-8 text-center font-mono font-semibold">{guests}</span>
                    <button
                      type="button"
                      onClick={() => setGuests((g) => Math.min(Math.max(1, slotRemaining), g + 1))}
                      className="w-8 h-8 rounded-lg border border-[#DDD1BE] flex items-center justify-center cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Addons */}
                {tour.addons && tour.addons.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-xs font-semibold text-[#6C5E52] uppercase inline-flex items-center gap-1">
                      <Sparkles className="w-3.5 h-3.5 text-[#AD421E]" />
                      Dịch vụ đi kèm
                    </span>
                    {tour.addons.map((a) => (
                      <label
                        key={a.id}
                        className="flex items-start justify-between gap-2 p-2.5 rounded-lg border border-[#E4DAC9] bg-[#FBF7EE] text-xs cursor-pointer"
                      >
                        <div className="flex items-start gap-2">
                          <input
                            type="checkbox"
                            checked={selectedAddonIds.includes(a.id)}
                            onChange={() => toggleAddon(a.id)}
                            className="mt-0.5 accent-[#AD421E]"
                          />
                          <div>
                            <p className="font-medium text-[#2C221A]">{a.name}</p>
                            {a.description && <p className="text-[#6C5E52]">{a.description}</p>}
                          </div>
                        </div>
                        <span className="font-mono font-medium text-[#AD421E] shrink-0">
                          +{formatVND(a.price)}
                        </span>
                      </label>
                    ))}
                  </div>
                )}

                {/* Voucher Code (DISAN10 / DISAN15) */}
                <div>
                  <label className="block text-xs font-medium text-[#2C221A] mb-1">
                    <span className="inline-flex items-center gap-1">
                      <Tag className="w-3.5 h-3.5 text-[#AD421E]" />
                      Mã ưu đãi Hộ chiếu Di sản (nếu đã mở khóa)
                    </span>
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={voucherCode}
                      onChange={(e) => setVoucherCode(e.target.value)}
                      placeholder="VD: DISAN10 hoặc DISAN15"
                      className="flex-1 h-9 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] font-mono text-xs uppercase focus:outline-none focus:border-[#AD421E]"
                    />
                    {unlockedVouchers.map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setVoucherCode(v)}
                        className="px-2.5 h-9 rounded-lg bg-[#F9EBE4] text-[#AD421E] font-mono text-xs font-semibold cursor-pointer"
                      >
                        Dùng {v}
                      </button>
                    ))}
                  </div>
                </div>

                {/* Visitor Info */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    required
                    value={visitorName}
                    onChange={(e) => setVisitorName(e.target.value)}
                    placeholder="Họ tên người đại diện"
                    className="h-10 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-xs"
                  />
                  <input
                    type="tel"
                    required
                    value={visitorPhone}
                    onChange={(e) => setVisitorPhone(e.target.value)}
                    placeholder="Số điện thoại"
                    className="h-10 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-xs"
                  />
                  <input
                    type="text"
                    required
                    value={visitorCccd}
                    onChange={(e) => setVisitorCccd(e.target.value)}
                    placeholder="CCCD (12 số)"
                    className="sm:col-span-2 h-10 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] font-mono text-xs"
                  />
                </div>

                {/* Companions */}
                <div>
                  <button
                    type="button"
                    onClick={() =>
                      setCompanions((prev) => [...prev, { name: '', phone: '' }])
                    }
                    className="inline-flex items-center gap-1 text-xs font-medium text-[#AD421E] cursor-pointer"
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Thêm thông tin bạn đồng hành</span>
                  </button>
                  {companions.map((comp, idx) => (
                    <div key={idx} className="mt-2 grid grid-cols-2 gap-2">
                      <input
                        type="text"
                        value={comp.name}
                        onChange={(e) =>
                          setCompanions((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, name: e.target.value } : c))
                          )
                        }
                        placeholder="Tên bạn đồng hành"
                        className="h-9 px-2.5 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-xs"
                      />
                      <input
                        type="tel"
                        value={comp.phone}
                        onChange={(e) =>
                          setCompanions((prev) =>
                            prev.map((c, i) => (i === idx ? { ...c, phone: e.target.value } : c))
                          )
                        }
                        placeholder="Số ĐT"
                        className="h-9 px-2.5 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-xs"
                      />
                    </div>
                  ))}
                </div>

                {/* Price Breakdown */}
                <div className="rounded-xl bg-[#F7F0E3] p-3.5 space-y-1.5 text-xs">
                  <div className="flex justify-between text-[#6C5E52]">
                    <span>
                      {formatVND(tour.pricePerPerson)} × {guests} khách
                    </span>
                    <span className="font-mono">{formatVND(priceBreakdown.baseSubtotal)}</span>
                  </div>
                  {priceBreakdown.discountAmount > 0 && (
                    <div className="flex justify-between text-[#166534]">
                      <span>Ưu đãi nhóm / Hộ chiếu</span>
                      <span className="font-mono">-{formatVND(priceBreakdown.discountAmount)}</span>
                    </div>
                  )}
                  {priceBreakdown.addonsTotal > 0 && (
                    <div className="flex justify-between text-[#6C5E52]">
                      <span>Dịch vụ đi kèm</span>
                      <span className="font-mono">+{formatVND(priceBreakdown.addonsTotal)}</span>
                    </div>
                  )}
                  <div className="pt-2 border-t border-[#E4DAC9] flex justify-between font-semibold text-sm text-[#2C221A]">
                    <span>Tổng thanh toán</span>
                    <span className="font-mono text-[#AD421E]">
                      {formatVND(priceBreakdown.finalTotal)}
                    </span>
                  </div>
                </div>

                {errorMsg && (
                  <p role="alert" className="text-xs text-[#B91C1C] bg-[#FEE2E2] px-3 py-2 rounded-lg">
                    {errorMsg}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={submitting || !selectedSlot || slotRemaining < guests}
                  className="w-full h-11 rounded-lg bg-[#AD421E] hover:bg-[#913415] disabled:opacity-50 text-white text-sm font-medium transition-colors cursor-pointer"
                >
                  {submitting ? 'Đang giữ chỗ...' : 'Đặt suất & Giữ chỗ 15 phút'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
