import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  ChevronRight,
  Info,
  QrCode,
  ShieldCheck,
  Sparkles,
  Timer,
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
import { validateCccd, validatePhoneInput } from '../utils/auth';
import {
  calculateBookingTotal,
  getSlotRefundTier,
  hasBookableOpenSlot,
  isSlotBookableNow,
  resolveBookingSlotSnapshot,
} from '../utils/workflow';
import { ActiveBookingCard } from '../components/tour/ActiveBookingCard';
import { BookingForm } from '../components/tour/BookingForm';
import { TourInfoColumn } from '../components/tour/TourInfoColumn';
import {
  Button,
  EmptyState,
  ErrorState,
  StarRating,
  StatusBadge,
} from '../components/ui/DesignSystem';

function SlotPreview({ slots, now }: { slots: TourSlot[]; now: Date }) {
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
        <Calendar className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
        <span>Lịch suất sắp tới (Giờ Việt Nam)</span>
      </p>
      <ul className="max-h-44 overflow-y-auto heritage-scroll space-y-1.5 pr-1">
        {slots.map((s) => {
          const rem = getSlotRemaining(s);
          const closed = !isSlotBookableNow(s, now);
          const tier = !closed ? getSlotRefundTier(s, now) : null;
          return (
            <li
              key={s.id}
              className="px-3.5 py-2.5 rounded-xl border border-border-warm bg-canvas flex items-center justify-between text-xs gap-2"
            >
              <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                <span className="font-semibold text-ink truncate">
                  {formatSlotDate(s.date)} · {s.startTime}
                </span>
                {tier?.tier === 'non_refundable' && (
                  <span className="px-1.5 py-0.5 rounded-md bg-danger-soft border border-danger-border/70 text-[10px] font-bold text-danger whitespace-nowrap">
                    {tier.shortBadge}
                  </span>
                )}
              </div>
              <span
                className={`font-mono font-medium shrink-0 tabular-nums ${
                  closed ? 'text-ink-muted' : 'text-moss'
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
  const { data, currentUser, currentProvider, createBooking, loading, authLoading, error, refreshAll } = useApp();

  const tour = data.tours.find((t) => t.id === tourId);
  const provider = tour ? data.providers.find((p) => p.id === tour.providerId) : undefined;
  const slots = data.slots
    .filter((s) => s.tourId === tourId)
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
  const tourReviews = [...data.reviews.filter((r) => r.tourId === tourId)].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );

  const [nowMs, setNowMs] = useState(() => Date.now());
  const now = new Date(nowMs);
  const firstBookable = slots.find((s) => isSlotBookableNow(s, now));
  const firstBookableRemaining = firstBookable ? getSlotRemaining(firstBookable) : 0;
  const preferredSlot = initialSlotId
    ? slots.find((s) => s.id === initialSlotId && isSlotBookableNow(s, now))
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
  const [ackLastMinuteNoRefund, setAckLastMinuteNoRefund] = useState(false);
  const bookingIdemRef = useRef<{ sig: string; key: string } | null>(null);
  const bookingCardRef = useRef<HTMLDivElement | null>(null);
  const appliedInitialSlotRef = useRef<string | undefined>(preferredSlot?.id);

  useEffect(() => {
    setAckLastMinuteNoRefund(false);
  }, [selectedSlotId]);

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 60_000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (preferredSlot && appliedInitialSlotRef.current !== preferredSlot.id) {
      appliedInitialSlotRef.current = preferredSlot.id;
      setSelectedSlotId(preferredSlot.id);
      return;
    }
    if (!selectedSlotId && firstBookable) {
      setSelectedSlotId(firstBookable.id);
    }
  }, [selectedSlotId, preferredSlot, firstBookable]);

  const currentSlotForClamp = slots.find((s) => s.id === selectedSlotId);
  const currentSlotRemaining = currentSlotForClamp ? getSlotRemaining(currentSlotForClamp) : 0;
  useEffect(() => {
    if (currentSlotRemaining > 0 && guests > currentSlotRemaining) {
      setGuests(currentSlotRemaining);
    }
  }, [currentSlotRemaining, guests]);

  useEffect(() => {
    if (currentUser?.role === 'customer') {
      setVisitorName((prev) => prev || currentUser.name);
      setVisitorPhone((prev) => prev || currentUser.phone);
      setVisitorCccd((prev) => prev || currentUser.cccd || '');
      setVisitorEmail((prev) => prev || currentUser.email || '');
    }
  }, [currentUser]);

  const scrollToBooking = () => {
    bookingCardRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  if ((loading || authLoading) && (!tour || !provider)) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-10" aria-hidden="true">
        <div className="skeleton h-4 w-52 rounded mb-6" />
        <div className="skeleton h-11 w-2/3 rounded-xl mb-4" />
        <div className="skeleton h-4 w-1/2 rounded mb-8" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
          <div className="lg:col-span-7 space-y-5">
            <div className="skeleton rounded-[20px] aspect-[16/10]" />
            <div className="skeleton h-10 w-full rounded-xl" />
            <div className="skeleton h-32 rounded-2xl" />
          </div>
          <div className="lg:col-span-5">
            <div className="skeleton h-96 rounded-[20px]" />
          </div>
        </div>
      </div>
    );
  }

  if (error && (!tour || !provider)) {
    return (
      <div className="max-w-2xl mx-auto px-4 py-14">
        <ErrorState
          title="Không thể tải thông tin trải nghiệm"
          message={error}
          onRetry={() => {
            void refreshAll();
          }}
        />
      </div>
    );
  }

  const isOwnWorkshopTour =
    currentUser?.role === 'provider' &&
    Boolean(tour) &&
    (currentProvider?.id === tour.providerId || currentUser.providerId === tour.providerId);
  const isTourBookableForUser = Boolean(
    tour && tour.isActive && tour.status === 'published' && hasBookableOpenSlot(tour.id, data.slots, now)
  );

  if (!tour || !provider || (!isOwnWorkshopTour && !activeBookingId && !isTourBookableForUser)) {
    const unavailable = Boolean(tour && provider);
    return (
      <div className="max-w-xl mx-auto px-4 py-16">
        <EmptyState
          title={unavailable ? 'Trải nghiệm hiện không có suất mở' : 'Không tìm thấy trải nghiệm'}
          description={
            unavailable
              ? 'Trải nghiệm này đã hết hạn toàn bộ suất hoặc chưa có suất mở hợp lệ.'
              : 'Trải nghiệm này có thể đã kết thúc đợt mở lịch hoặc đang được cập nhật nội dung.'
          }
          action={
            <Button variant="primary" size="md" onClick={() => onNavigate('/tours')}>
              Quay lại danh sách trải nghiệm
            </Button>
          }
        />
      </div>
    );
  }

  const selectedSlot = currentSlotForClamp;
  const selectedSlotTier = selectedSlot ? getSlotRefundTier(selectedSlot, now) : null;
  const slotRemaining = currentSlotRemaining;
  const activeBooking = activeBookingId
    ? data.bookings.find((b) => b.id === activeBookingId) || null
    : null;
  const activeBookingSlot = activeBooking
    ? resolveBookingSlotSnapshot(
        activeBooking,
        slots.find((s) => s.id === activeBooking.slotId)
      )
    : undefined;
  const footerRefundTier = activeBooking
    ? activeBookingSlot
      ? getSlotRefundTier(activeBookingSlot, now)
      : null
    : selectedSlotTier;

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
    const submitSlotTier = getSlotRefundTier(selectedSlot, new Date());
    if (submitSlotTier.tier === 'started') {
      setErrorMsg('Suất trải nghiệm này đã bắt đầu. Vui lòng chọn khung giờ khác.');
      return;
    }
    if (submitSlotTier.tier === 'non_refundable' && !ackLastMinuteNoRefund) {
      setErrorMsg(
        'Vui lòng tích xác nhận bạn đã hiểu suất sát giờ (<24h) sẽ hoàn tiền 0% nếu hủy sau khi thanh toán.'
      );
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

  const redirectTarget = `/tours/${tour.id}`;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-7 sm:pt-9 pb-24 lg:pb-0">
      {/* Breadcrumb back to /tours */}
      <nav aria-label="Đường dẫn" className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted mb-6">
        <button
          type="button"
          onClick={() => onNavigate('/tours')}
          className="inline-flex items-center gap-1 font-medium text-ink-body hover:text-accent cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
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

      {/* Editorial Monograph Title Header */}
      <header className="pb-7 mb-8 border-b border-border">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-moss">
          <span>Nghề {tour.craft}</span>
          <span className="text-border-strong" aria-hidden="true">
            ·
          </span>
          <button
            type="button"
            onClick={() => onNavigate(`/providers/${provider.id}`)}
            className="normal-case tracking-normal text-xs font-semibold text-moss hover:text-accent transition-colors cursor-pointer"
          >
            {provider.name}
          </button>
        </div>
        <h1 className="mt-3 font-display font-bold text-3xl sm:text-4xl lg:text-[44px] leading-[1.12] text-ink tracking-tight text-balance">
          {tour.title}
        </h1>
        <div className="mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-xs sm:text-sm text-ink-muted">
          {avgRating ? (
            <StarRating rating={Number(avgRating)} count={tourReviews.length} size="sm" />
          ) : (
            <span>Chưa có đánh giá</span>
          )}
          <span aria-hidden="true">·</span>
          <span>{formatDuration(tour.durationMinutes)}</span>
          <span aria-hidden="true">·</span>
          <span>{provider.address}</span>
          <span aria-hidden="true">·</span>
          <span>
            {footerRefundTier ? footerRefundTier.footerLabel : 'Hoàn 100% trước ≥48h'}
          </span>
        </div>

        {/* Mobile/Tablet Quick Price & Scroll-to-Booking CTA */}
        <div className="mt-5 lg:hidden rounded-2xl border border-border bg-surface p-4 flex items-center justify-between gap-3 shadow-[var(--shadow-soft)]">
          <div>
            <p className="text-[11px] font-medium text-ink-muted">Học phí trọn gói</p>
            <p className="font-sans font-bold text-xl text-ink tabular-nums leading-tight">
              {formatVND(tour.pricePerPerson)}
              <span className="text-xs font-normal text-ink-muted"> / khách</span>
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
            onClick={scrollToBooking}
          >
            Đặt ngay
          </Button>
        </div>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-start">
        {/* Left Column: Framed Hero, Tabs, Reviews, FAQ */}
        <TourInfoColumn
          tour={tour}
          provider={provider}
          onNavigate={onNavigate}
          avgRating={avgRating}
          tourReviews={tourReviews}
          onScrollToBooking={scrollToBooking}
        />

        {/* Right Column: Sticky "Đặt trải nghiệm" Card */}
        <div ref={bookingCardRef} id="booking-panel" className="lg:col-span-5 scroll-mt-24">
          <div className="lg:sticky lg:top-24 rounded-[20px] border border-border bg-surface p-6 shadow-[var(--shadow-card)]">
            <div className="flex flex-wrap items-start justify-between gap-3 pb-4 border-b border-border">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-moss">
                  Đặt trải nghiệm
                </p>
                <p className="mt-1 font-sans font-bold text-2xl sm:text-3xl text-ink tabular-nums leading-tight">
                  {formatVND(tour.pricePerPerson)}
                  <span className="text-sm font-sans font-normal text-ink-muted"> / khách</span>
                </p>
              </div>
              {tour.groupDiscountMinGuests && tour.groupDiscountPercent ? (
                <StatusBadge tone="gold">
                  <Sparkles className="w-3 h-3 mr-1 inline" aria-hidden="true" />
                  Nhóm {tour.groupDiscountMinGuests}+ giảm {tour.groupDiscountPercent}%
                </StatusBadge>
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
                <SlotPreview slots={slots} now={now} />
                <div className="rounded-2xl bg-cream border border-border-warm p-4 text-xs text-ink-body space-y-2">
                  <p className="font-semibold text-ink flex items-center gap-1.5">
                    <Info className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
                    <span>Đăng nhập để giữ chỗ ngay</span>
                  </p>
                  <p className="text-ink-muted leading-relaxed">
                    Hãy đăng nhập bằng tài khoản Du khách để chọn suất, giữ chỗ miễn phí 15 phút,
                    nhận vé QR điện tử và sưu tầm ấn triện Hộ chiếu Di sản.
                  </p>
                </div>
                <div className="flex flex-col gap-2.5">
                  <Button
                    variant="primary"
                    size="lg"
                    rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
                    onClick={() =>
                      onNavigate(`/auth?redirect=${encodeURIComponent(redirectTarget)}`)
                    }
                    className="w-full"
                  >
                    Đăng nhập để đặt trải nghiệm
                  </Button>
                  <Button
                    variant="outline"
                    size="md"
                    onClick={() =>
                      onNavigate(
                        `/auth?tab=signup&role=customer&redirect=${encodeURIComponent(redirectTarget)}`
                      )
                    }
                    className="w-full"
                  >
                    Chưa có tài khoản? Đăng ký Du khách
                  </Button>
                </div>
              </div>
            ) : currentUser.role !== 'customer' ? (
              <div className="mt-5 rounded-2xl border border-warning-border bg-warning-soft p-4 text-xs text-warning-strong leading-relaxed">
                Bạn đang ở chế độ <strong>Nghệ nhân / Làng nghề</strong>. Vui lòng đăng
                nhập bằng tài khoản <strong>Du khách</strong> để đặt suất trải nghiệm và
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
                visitorEmail={visitorEmail}
                setVisitorEmail={setVisitorEmail}
                setCompanions={setCompanions}
                companions={companions}
                priceBreakdown={priceBreakdown}
                errorMsg={errorMsg}
                submitting={submitting}
                selectedSlot={selectedSlot}
                selectedSlotTier={selectedSlotTier}
                ackLastMinuteNoRefund={ackLastMinuteNoRefund}
                setAckLastMinuteNoRefund={setAckLastMinuteNoRefund}
                now={now}
              />
            )}

            {/* Micro Trust Footer */}
            <div className="mt-5 pt-4 border-t border-dashed border-border-warm grid grid-cols-3 gap-2 text-center text-[11px] text-ink-muted">
              <div className="flex flex-col items-center gap-1">
                <Timer className="w-3.5 h-3.5 text-moss" aria-hidden="true" />
                <span>Giữ chỗ 15p</span>
              </div>
              <div className="flex flex-col items-center gap-1">
                {footerRefundTier?.tier === 'non_refundable' ? (
                  <AlertTriangle className="w-3.5 h-3.5 text-danger" aria-hidden="true" />
                ) : (
                  <ShieldCheck
                    className={`w-3.5 h-3.5 ${
                      footerRefundTier?.tier === 'partial' ? 'text-warning-strong' : 'text-moss'
                    }`}
                    aria-hidden="true"
                  />
                )}
                <span
                  className={
                    footerRefundTier?.tier === 'non_refundable'
                      ? 'font-semibold text-danger'
                      : footerRefundTier?.tier === 'partial'
                        ? 'font-semibold text-warning-strong'
                        : undefined
                  }
                >
                  {footerRefundTier ? footerRefundTier.footerLabel : 'Hoàn 100% trước ≥48h'}
                </span>
              </div>
              <div className="flex flex-col items-center gap-1">
                <QrCode className="w-3.5 h-3.5 text-moss" aria-hidden="true" />
                <span>Vé QR bảo mật</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Fixed Mobile Sticky Booking Bar (above bottom navigation) */}
      <div className="fixed inset-x-0 bottom-[calc(58px+env(safe-area-inset-bottom))] z-30 lg:hidden border-t border-border bg-surface/95 backdrop-blur-md px-4 py-2.5 shadow-[var(--shadow-soft)]">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="font-sans font-bold text-lg text-ink tabular-nums leading-tight">
              {formatVND(tour.pricePerPerson)}
              <span className="text-[11px] font-sans font-normal text-ink-muted"> / khách</span>
            </p>
            <p
              className={`mt-0.5 text-[11px] font-medium truncate inline-flex items-center gap-1 ${
                firstBookable ? 'text-moss' : 'text-ink-muted'
              }`}
            >
              <Users className="w-3 h-3 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {firstBookable
                  ? `Còn ${firstBookableRemaining} chỗ · ${formatSlotDate(firstBookable.date)} ${firstBookable.startTime}`
                  : 'Chưa có suất mở đặt'}
              </span>
            </p>
          </div>
          <Button
            variant="primary"
            size="sm"
            rightIcon={<ArrowRight className="w-4 h-4" aria-hidden="true" />}
            onClick={scrollToBooking}
            className="shrink-0 min-h-[42px] px-4"
          >
            Đặt lịch ngay
          </Button>
        </div>
      </div>
    </div>
  );
}
