import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Calendar, ChevronRight, Info, QrCode, ShieldCheck, Sparkles, Timer } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { BookingCompanion, TourSlot } from '../types/domain';
import { formatSlotDate, formatVND, getSlotRemaining } from '../utils/business';
import { validateCccd, validatePhoneInput } from '../utils/auth';
import { calculateBookingTotal } from '../utils/workflow';
import { ActiveBookingCard } from '../components/tour/ActiveBookingCard';
import { BookingForm } from '../components/tour/BookingForm';
import { TourInfoColumn } from '../components/tour/TourInfoColumn';

function SlotPreview({ slots }: { slots: TourSlot[] }) {
  if (slots.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-border bg-canvas p-4 text-center text-xs text-ink-muted">
        Xưởng đang cập nhật lịch suất học mới.
      </div>
    );
  }
  return (
    <div className="text-left space-y-2">
      <p className="text-xs font-semibold text-ink inline-flex items-center gap-1.5">
        <Calendar className="w-3.5 h-3.5 text-accent" />
        <span>Lịch suất sắp tới (Giờ Việt Nam UTC+7)</span>
      </p>
      <ul className="max-h-44 overflow-y-auto space-y-1.5 pr-1">
        {slots.map((s) => {
          const rem = getSlotRemaining(s);
          const closed = s.isLocked || (s.status && s.status !== 'open') || rem <= 0;
          return (
            <li
              key={s.id}
              className="px-3.5 py-2.5 rounded-xl border border-border-warm bg-canvas flex items-center justify-between text-xs"
            >
              <span className="font-semibold text-ink">
                {formatSlotDate(s.date)} · {s.startTime}
              </span>
              <span
                className={`font-mono font-medium ${
                  closed ? 'text-ink-muted' : 'text-success-strong'
                }`}
              >
                {closed ? 'Đã kín / Khóa' : `Còn ${rem} chỗ`}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function TourDetailPage({
  tourId,
  initialSlotId,
  onNavigate,
}: {
  tourId: string;
  initialSlotId?: string;
  onNavigate: (to: string) => void;
}) {
  const { data, currentUser, createBooking, loading } = useApp();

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
  const preferredSlot = initialSlotId
    ? slots.find(
        (s) =>
          s.id === initialSlotId &&
          !s.isLocked &&
          (!s.status || s.status === 'open') &&
          getSlotRemaining(s) > 0
      )
    : undefined;
  const [selectedSlotId, setSelectedSlotId] = useState<string>(
    preferredSlot?.id || firstBookable?.id || slots[0]?.id || ''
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
  const submittingRef = useRef(false);
  const [activeBookingId, setActiveBookingId] = useState<string | null>(null);
  const bookingIdemRef = useRef<{ sig: string; key: string } | null>(null);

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

  if (loading && (!tour || !provider)) {
    return (
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
        <div className="h-4 w-52 rounded bg-surface-muted animate-pulse mb-6" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          <div className="lg:col-span-7 space-y-6">
            <div className="rounded-3xl aspect-[16/10] bg-surface-muted animate-pulse" />
            <div className="h-9 w-3/4 rounded-xl bg-surface-muted animate-pulse" />
            <div className="h-24 rounded-2xl bg-surface-muted/80 animate-pulse" />
          </div>
          <div className="lg:col-span-5">
            <div className="h-80 rounded-3xl bg-surface-muted animate-pulse" />
          </div>
        </div>
      </div>
    );
  }

  if (!tour || !provider) {
    return (
      <div className="max-w-xl mx-auto px-4 py-16 text-center">
        <div className="rounded-2xl border border-border-warm bg-surface p-8 shadow-[var(--shadow-card)]">
          <h1 className="font-display text-2xl font-bold text-ink">
            Không tìm thấy trải nghiệm
          </h1>
          <p className="mt-2 text-sm text-ink-muted">
            Trải nghiệm này có thể đã kết thúc đợt mở lịch hoặc đang được cập nhật nội dung.
          </p>
          <button
            type="button"
            onClick={() => onNavigate('/tours')}
            className="mt-5 px-5 py-2.5 rounded-xl bg-accent hover:bg-accent-hover text-white text-sm font-semibold cursor-pointer"
          >
            Quay lại danh sách trải nghiệm
          </button>
        </div>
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
    if (submittingRef.current) return;
    setErrorMsg(null);
    if (!selectedSlot) {
      setErrorMsg('Vui lòng chọn khung giờ tham gia.');
      return;
    }
    const cleanName = visitorName.trim();
    if (cleanName.length < 2) {
      setErrorMsg('Họ và tên người đại diện cần có ít nhất 2 ký tự.');
      return;
    }
    const cleanEmail = visitorEmail.trim();
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setErrorMsg('Email liên hệ không hợp lệ.');
      return;
    }
    const phoneCheck = validatePhoneInput(visitorPhone, { allowEmail: false });
    if (!phoneCheck.valid) {
      setErrorMsg(phoneCheck.error || 'Số điện thoại không hợp lệ.');
      return;
    }
    const cccdCheck = validateCccd(visitorCccd, { required: true });
    if (!cccdCheck.valid) {
      setErrorMsg(cccdCheck.error || 'Số CCCD không hợp lệ.');
      return;
    }
    const sig = JSON.stringify({
      tourId: tour.id,
      slotId: selectedSlot.id,
      guests,
      visitorName: cleanName,
      visitorCccd: cccdCheck.normalized,
      visitorPhone: phoneCheck.normalized,
      visitorEmail: cleanEmail,
      selectedAddonIds: [...selectedAddonIds].sort(),
      companions,
      voucherCode: cleanVoucher || '',
    });
    if (!bookingIdemRef.current || bookingIdemRef.current.sig !== sig) {
      const rand =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      bookingIdemRef.current = { sig, key: `bk-${rand}` };
    }
    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await createBooking({
        tourId: tour.id,
        slotId: selectedSlot.id,
        guests,
        visitorName: cleanName,
        visitorCccd: cccdCheck.normalized,
        visitorPhone: phoneCheck.normalized,
        visitorEmail: cleanEmail || undefined,
        selectedAddonIds,
        companions,
        voucherCode: cleanVoucher || undefined,
        idempotencyKey: bookingIdemRef.current.key,
      });
      if ('error' in res) {
        setErrorMsg(res.error);
        return;
      }
      bookingIdemRef.current = null;
      setActiveBookingId(res.booking.id);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const avgRating =
    tourReviews.length > 0
      ? (tourReviews.reduce((s, r) => s + r.rating, 0) / tourReviews.length).toFixed(1)
      : '';

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-10">
      {/* Editorial Breadcrumb */}
      <nav aria-label="Đường dẫn" className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted mb-6">
        <button
          type="button"
          onClick={() => onNavigate('/tours')}
          className="inline-flex items-center gap-1 font-medium text-ink-body hover:text-accent cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span>Trải nghiệm</span>
        </button>
        <ChevronRight className="w-3.5 h-3.5 opacity-60" aria-hidden="true" />
        <button
          type="button"
          onClick={() => onNavigate(`/tours?craft=${encodeURIComponent(tour.craft)}`)}
          className="hover:text-accent cursor-pointer"
        >
          {tour.craft}
        </button>
        <ChevronRight className="w-3.5 h-3.5 opacity-60" aria-hidden="true" />
        <span className="text-ink font-medium truncate max-w-[260px]">{tour.title}</span>
      </nav>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Left Column: Visual Story, Artisan Card, Highlights, Policies & Verified Reviews */}
        <TourInfoColumn
          tour={tour}
          provider={provider}
          onNavigate={onNavigate}
          avgRating={avgRating}
          tourReviews={tourReviews}
        />

        {/* Right Column: Sticky Booking Studio */}
        <div className="lg:col-span-5">
          <div className="sticky top-24 rounded-3xl border border-border-warm bg-surface p-6 shadow-[var(--shadow-card)]">
            {/* Price & Group Discount Header */}
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-border-warm">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-muted">
                  Học phí trọn gói
                </p>
                <p className="mt-1 font-display font-bold text-2xl sm:text-3xl text-ink tabular-nums">
                  {formatVND(tour.pricePerPerson)}
                  <span className="text-sm font-sans font-normal text-ink-muted"> / khách</span>
                </p>
              </div>
              {tour.groupDiscountMinGuests && tour.groupDiscountPercent ? (
                <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full bg-gold-soft border border-gold-border text-gold text-xs font-semibold">
                  <Sparkles className="w-3.5 h-3.5" />
                  Nhóm {tour.groupDiscountMinGuests}+ giảm {tour.groupDiscountPercent}%
                </span>
              ) : null}
            </div>

            {activeBooking ? (
              <ActiveBookingCard
                activeBooking={activeBooking}
                onNavigate={onNavigate}
                setActiveBookingId={setActiveBookingId}
              />
            ) : !currentUser ? (
              <div className="mt-5 space-y-4">
                <SlotPreview slots={slots} />
                <div className="rounded-2xl bg-cream border border-border-warm p-4 text-xs text-ink-body space-y-2">
                  <p className="font-semibold text-ink flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-accent" />
                    <span>Thông tin tham khảo</span>
                  </p>
                  <p className="text-ink-muted leading-relaxed">
                    Bạn đang xem thông tin chi tiết trải nghiệm, lịch suất dự kiến và đánh giá thực
                    tế từ du khách. Để đặt suất, nhận vé QR ký số ES256 và tích dấu Hộ chiếu Di sản,
                    hãy sử dụng cổng Du khách (User) tại trang chủ.
                  </p>
                </div>
              </div>
            ) : currentUser.role !== 'customer' ? (
              <div className="mt-5 rounded-2xl border border-warning-border bg-warning-soft p-4 text-xs text-warning-strong leading-relaxed">
                Bạn đang ở chế độ <strong>Nghệ nhân / Làng nghề (Provider)</strong>. Vui lòng đăng
                nhập bằng tài khoản <strong>Du khách (User)</strong> để đặt suất trải nghiệm và
                nhận ấn triện Hộ chiếu Di sản.
              </div>
            ) : (
              <BookingForm
                handleSubmit={handleSubmit}
                slots={slots}
                selectedSlotId={selectedSlotId}
                setSelectedSlotId={setSelectedSlotId}
                setGuests={setGuests}
                guests={guests}
                slotRemaining={slotRemaining}
                tour={tour}
                selectedAddonIds={selectedAddonIds}
                toggleAddon={toggleAddon}
                voucherCode={voucherCode}
                setVoucherCode={setVoucherCode}
                unlockedVouchers={unlockedVouchers}
                visitorName={visitorName}
                setVisitorName={setVisitorName}
                visitorPhone={visitorPhone}
                setVisitorPhone={setVisitorPhone}
                visitorCccd={visitorCccd}
                setVisitorCccd={setVisitorCccd}
                setCompanions={setCompanions}
                companions={companions}
                priceBreakdown={priceBreakdown}
                errorMsg={errorMsg}
                submitting={submitting}
                selectedSlot={selectedSlot}
              />
            )}

            {/* Micro Trust Footer inside Booking Card */}
            <div className="mt-5 pt-4 border-t border-dashed border-border-warm grid grid-cols-3 gap-2 text-center text-[11px] text-ink-muted">
              <div className="flex flex-col items-center gap-1">
                <Timer className="w-3.5 h-3.5 text-accent" />
                <span>Giữ chỗ 15p</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-accent" />
                <span>Hoàn 100% ≥48h</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <QrCode className="w-3.5 h-3.5 text-accent" />
                <span>Vé QR ES256</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
