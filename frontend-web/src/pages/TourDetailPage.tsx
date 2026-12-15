import React, { useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { BookingCompanion, TourSlot } from '../types/domain';
import { formatSlotDate, formatVND, getSlotRemaining } from '../utils/business';
import { calculateBookingTotal } from '../utils/workflow';
import { ActiveBookingCard } from '../components/tour/ActiveBookingCard';
import { BookingForm } from '../components/tour/BookingForm';
import { TourInfoColumn } from '../components/tour/TourInfoColumn';

function SlotPreview({ slots }: { slots: TourSlot[] }) {
  if (slots.length === 0) return <p className="text-xs text-ink-muted">Chưa có suất nào được mở.</p>;
  return (
    <div className="text-left space-y-1.5">
      <p className="text-sm font-medium text-ink">Khung giờ (Giờ Việt Nam UTC+7)</p>
      <ul className="max-h-48 overflow-y-auto space-y-1.5">
        {slots.map((s) => (
          <li key={s.id} className="px-3.5 py-2 rounded-xl border border-border-warm bg-canvas flex justify-between text-xs">
            <span className="font-semibold text-ink">
              {formatSlotDate(s.date)} · {s.startTime}
            </span>
            <span className="font-mono text-ink-muted">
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
        <h1 className="font-display text-2xl font-bold text-ink">
          Không tìm thấy trải nghiệm
        </h1>
        <button
          type="button"
          onClick={() => onNavigate('/tours')}
          className="mt-4 px-5 py-2.5 rounded-lg bg-accent text-surface text-sm font-medium cursor-pointer"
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
        className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink mb-6 cursor-pointer"
      >
        <ArrowLeft className="w-4 h-4" />
        <span>Tất cả trải nghiệm</span>
      </button>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Left Column */}
        <TourInfoColumn tour={tour} provider={provider} onNavigate={onNavigate} avgRating={avgRating} tourReviews={tourReviews} />

        {/* Right Column: Booking Panel */}
        <div className="lg:col-span-5">
          <div className="sticky top-22 rounded-2xl border border-border-warm bg-surface p-6">
            <div className="flex items-baseline justify-between pb-4 border-b border-parchment">
              <div>
                <p className="text-xs text-ink-muted">Giá trải nghiệm</p>
                <p className="font-display font-bold text-2xl text-ink tabular-nums">
                  {formatVND(tour.pricePerPerson)}
                  <span className="text-sm font-normal text-ink-muted"> / khách</span>
                </p>
              </div>
              {tour.groupDiscountMinGuests && tour.groupDiscountPercent && (
                <span className="px-2.5 py-1 rounded-full bg-success-soft text-success-strong text-xs font-medium">
                  Nhóm {tour.groupDiscountMinGuests}+ giảm {tour.groupDiscountPercent}%
                </span>
              )}
            </div>

            {activeBooking ? (
              <ActiveBookingCard activeBooking={activeBooking} onNavigate={onNavigate} setActiveBookingId={setActiveBookingId} />
            ) : !currentUser ? (
              <div className="mt-5 text-center space-y-3 py-4">
                <SlotPreview slots={slots} />
                <p className="text-sm text-ink-muted">
                  Vui lòng đăng nhập tài khoản Khách (User) để đặt suất và giữ chỗ 15 phút.
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onNavigate(`/auth?redirect=${encodeURIComponent(`/tours/${tour.id}`)}`)
                  }
                  className="w-full h-11 rounded-lg bg-accent hover:bg-accent-hover text-white text-sm font-medium cursor-pointer"
                >
                  Đăng nhập để đặt chỗ
                </button>
              </div>
            ) : currentUser.role !== 'customer' ? (
              <div className="mt-5 rounded-xl bg-warning-soft p-4 text-xs text-warning">
                Bạn đang đăng nhập với vai trò Làng nghề (Provider). Hãy dùng tài khoản Khách (User) để đặt suất trải nghiệm.
              </div>
            ) : (
              <BookingForm handleSubmit={handleSubmit} slots={slots} selectedSlotId={selectedSlotId} setSelectedSlotId={setSelectedSlotId} setGuests={setGuests} guests={guests} slotRemaining={slotRemaining} tour={tour} selectedAddonIds={selectedAddonIds} toggleAddon={toggleAddon} voucherCode={voucherCode} setVoucherCode={setVoucherCode} unlockedVouchers={unlockedVouchers} visitorName={visitorName} setVisitorName={setVisitorName} visitorPhone={visitorPhone} setVisitorPhone={setVisitorPhone} visitorCccd={visitorCccd} setVisitorCccd={setVisitorCccd} setCompanions={setCompanions} companions={companions} priceBreakdown={priceBreakdown} errorMsg={errorMsg} submitting={submitting} selectedSlot={selectedSlot} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
