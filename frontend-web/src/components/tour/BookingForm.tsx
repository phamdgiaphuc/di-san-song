import React from 'react';
import {
  AlertTriangle,
  Calendar,
  Check,
  Info,
  Lock,
  Minus,
  Plus,
  Sparkles,
  Tag,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import type { BookingCompanion, Tour, TourSlot } from '../../types/domain';
import { formatSlotDate, formatVND, getSlotRemaining } from '../../utils/business';
import {
  formatHoursRemainingVi,
  getSlotRefundTier,
  isSlotBookableNow,
  type BookingPriceBreakdown,
  type SlotRefundTier,
} from '../../utils/workflow';
import { Button, FormField } from '../ui/DesignSystem';

interface BookingFormProps {
  handleSubmit: (e: React.FormEvent) => Promise<void>;
  slots: TourSlot[];
  selectedSlotId: string;
  setSelectedSlotId: React.Dispatch<React.SetStateAction<string>>;
  setGuests: React.Dispatch<React.SetStateAction<number>>;
  guests: number;
  slotRemaining: number;
  tour: Tour;
  selectedAddonIds: string[];
  toggleAddon: (addonId: string) => void;
  voucherCode: string;
  setVoucherCode: React.Dispatch<React.SetStateAction<string>>;
  unlockedVouchers: string[];
  visitorName: string;
  setVisitorName: React.Dispatch<React.SetStateAction<string>>;
  visitorPhone: string;
  setVisitorPhone: React.Dispatch<React.SetStateAction<string>>;
  visitorCccd: string;
  setVisitorCccd: React.Dispatch<React.SetStateAction<string>>;
  visitorEmail: string;
  setVisitorEmail: React.Dispatch<React.SetStateAction<string>>;
  setCompanions: React.Dispatch<React.SetStateAction<BookingCompanion[]>>;
  companions: BookingCompanion[];
  priceBreakdown: BookingPriceBreakdown;
  errorMsg: string | null;
  submitting: boolean;
  selectedSlot: TourSlot | undefined;
  selectedSlotTier: SlotRefundTier | null;
  ackLastMinuteNoRefund: boolean;
  setAckLastMinuteNoRefund: React.Dispatch<React.SetStateAction<boolean>>;
  now: Date;
}

function StepBadge({
  step,
  title,
  subtitle,
}: {
  step: string;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="w-8 h-8 rounded-xl bg-accent-soft text-accent border border-accent-border/70 font-mono text-[11px] font-bold flex items-center justify-center shrink-0 tabular-nums shadow-2xs">
        {step}
      </span>
      <div className="min-w-0">
        <h3 className="text-sm font-bold text-ink leading-snug">{title}</h3>
        {subtitle && (
          <p className="text-[11px] text-ink-muted leading-snug mt-0.5">{subtitle}</p>
        )}
      </div>
    </div>
  );
}

export function BookingForm({
  handleSubmit,
  slots,
  selectedSlotId,
  setSelectedSlotId,
  setGuests,
  guests,
  slotRemaining,
  tour,
  selectedAddonIds,
  toggleAddon,
  voucherCode,
  setVoucherCode,
  unlockedVouchers,
  visitorName,
  setVisitorName,
  visitorPhone,
  setVisitorPhone,
  visitorCccd,
  setVisitorCccd,
  visitorEmail,
  setVisitorEmail,
  setCompanions,
  companions,
  priceBreakdown,
  errorMsg,
  submitting,
  selectedSlot,
  selectedSlotTier,
  ackLastMinuteNoRefund,
  setAckLastMinuteNoRefund,
  now,
}: BookingFormProps) {
  const minGroup = tour.groupDiscountMinGuests;
  const groupPct = tour.groupDiscountPercent;
  const guestsNeededForGroup =
    minGroup && groupPct && guests < minGroup ? minGroup - guests : 0;

  return (
    <form onSubmit={handleSubmit} className="mt-5 space-y-6">
      {/* STEP 01 — Chọn suất */}
      <section className="space-y-3">
        <StepBadge
          step="01"
          title="Chọn suất"
          subtitle="Chọn lịch suất phù hợp (Giờ Việt Nam)"
        />
        <div className="space-y-2 max-h-52 overflow-y-auto heritage-scroll pr-1">
          {slots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-canvas p-4 text-center text-xs text-ink-muted">
              Chưa có suất nào được mở cho trải nghiệm này.
            </div>
          ) : (
            slots.map((slot) => {
              const rem = getSlotRemaining(slot);
              const disabled = !isSlotBookableNow(slot, now);
              const active = selectedSlotId === slot.id;
              const tier = !disabled ? getSlotRefundTier(slot, now) : null;
              return (
                <button
                  key={slot.id}
                  type="button"
                  disabled={disabled}
                  aria-pressed={active}
                  onClick={() => setSelectedSlotId(slot.id)}
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between text-xs transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                    active
                      ? 'border-accent bg-accent-soft shadow-2xs'
                      : 'border-border-warm bg-canvas hover:border-border-strong'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span
                      className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 ${
                        active
                          ? 'border-accent bg-accent text-white'
                          : 'border-border bg-surface'
                      }`}
                      aria-hidden="true"
                    >
                      {active && <Check className="w-2.5 h-2.5" />}
                    </span>
                    <div className="min-w-0 flex flex-wrap items-center gap-1.5">
                      <span className="font-semibold text-ink truncate">
                        {formatSlotDate(slot.date)} · {slot.startTime}
                      </span>
                      {tier?.tier === 'non_refundable' && (
                        <span className="px-1.5 py-0.5 rounded-md bg-danger-soft border border-danger-border/70 text-[10px] font-bold text-danger whitespace-nowrap">
                          {tier.shortBadge}
                        </span>
                      )}
                      {tier?.tier === 'partial' && (
                        <span className="px-1.5 py-0.5 rounded-md bg-warning-soft border border-warning-border/70 text-[10px] font-semibold text-warning-strong whitespace-nowrap">
                          {tier.shortBadge}
                        </span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`font-mono font-medium shrink-0 ml-2 tabular-nums ${
                      disabled
                        ? 'text-ink-muted'
                        : rem <= 3
                          ? 'text-warning-strong'
                          : 'text-moss'
                    }`}
                  >
                    {slot.isLocked ? (
                      <span className="inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" aria-hidden="true" /> Tạm khóa
                      </span>
                    ) : rem > 0 ? (
                      `Còn ${rem}/${slot.capacity} chỗ`
                    ) : (
                      'Hết chỗ'
                    )}
                  </span>
                </button>
              );
            })
          )}
        </div>
      </section>

      {/* STEP 02 — Số khách & Tiện ích */}
      <section className="space-y-4">
        <StepBadge
          step="02"
          title="Số khách & Tiện ích"
          subtitle="Chọn số lượng khách, dịch vụ chế tác đi kèm và thông tin người đại diện"
        />

        {/* Guest Stepper + Group Discount Nudge */}
        <div className="rounded-2xl border border-border-warm bg-canvas p-3.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div>
              <span className="text-sm font-semibold text-ink inline-flex items-center gap-1.5">
                <Users className="w-4 h-4 text-accent" aria-hidden="true" />
                Số lượng khách
              </span>
              {selectedSlot && (
                <p className="text-[11px] text-ink-muted mt-0.5 tabular-nums">
                  Tối đa {slotRemaining} chỗ còn nhận cho suất này
                </p>
              )}
            </div>
            <div className="inline-flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setGuests((g) => {
                    const next = Math.max(1, g - 1);
                    setCompanions((prev) => prev.slice(0, Math.max(0, next - 1)));
                    return next;
                  });
                }}
                aria-label="Giảm số khách"
                className="w-10 h-10 rounded-xl border border-border bg-surface hover:border-accent flex items-center justify-center cursor-pointer transition-colors active:scale-95"
              >
                <Minus className="w-4 h-4" aria-hidden="true" />
              </button>
              <span className="w-8 text-center font-mono text-base font-bold text-ink tabular-nums">
                {guests}
              </span>
              <button
                type="button"
                onClick={() => {
                  setGuests((g) => {
                    const next = Math.min(Math.max(1, slotRemaining), g + 1);
                    setCompanions((prev) => prev.slice(0, Math.max(0, next - 1)));
                    return next;
                  });
                }}
                aria-label="Tăng số khách"
                className="w-10 h-10 rounded-xl border border-border bg-surface hover:border-accent flex items-center justify-center cursor-pointer transition-colors active:scale-95"
              >
                <Plus className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {minGroup && groupPct ? (
            guestsNeededForGroup > 0 && slotRemaining >= minGroup ? (
              <p className="text-[11px] text-gold font-medium bg-gold-soft/75 border border-gold-border/60 px-2.5 py-1.5 rounded-lg">
                Thêm <strong>{guestsNeededForGroup} khách</strong> nữa để tự động giảm{' '}
                <strong>{groupPct}%</strong> ưu đãi nhóm!
              </p>
            ) : guests >= minGroup ? (
              <p className="text-[11px] text-success-strong font-semibold bg-success-soft border border-success-border/60 px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span>
                  Đã kích hoạt ưu đãi nhóm {minGroup}+ khách (giảm {groupPct}%)
                </span>
              </p>
            ) : null
          ) : null}
        </div>

        {/* Optional Craft Addons */}
        {tour.addons && tour.addons.length > 0 && (
          <div className="space-y-2">
            <span className="text-xs font-bold text-ink-muted uppercase tracking-wider inline-flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              Dịch vụ chế tác đi kèm
            </span>
            <div className="space-y-2 max-h-56 overflow-y-auto heritage-scroll pr-1">
              {tour.addons.map((a) => {
                const checked = selectedAddonIds.includes(a.id);
                return (
                  <label
                    key={a.id}
                    className={`flex items-start justify-between gap-2.5 p-3 rounded-xl border text-xs cursor-pointer transition-colors ${
                      checked
                        ? 'border-accent bg-accent-soft/60'
                        : 'border-border-warm bg-canvas hover:border-border-strong'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleAddon(a.id)}
                        className="mt-0.5 accent-accent"
                      />
                      <div>
                        <p className="font-semibold text-ink">{a.name}</p>
                        {a.description && (
                          <p className="text-ink-muted mt-0.5">{a.description}</p>
                        )}
                      </div>
                    </div>
                    <span className="font-mono font-semibold text-accent shrink-0 tabular-nums">
                      +{formatVND(a.price)}
                    </span>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Representative Details (Name, Phone, CCCD, Email) */}
        <div className="space-y-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-ink-muted">
            Thông tin người đại diện nhận vé QR
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <FormField label="Họ và tên" htmlFor="bk-name" required>
              <input
                id="bk-name"
                type="text"
                required
                autoComplete="name"
                value={visitorName}
                onChange={(e) => setVisitorName(e.target.value)}
                placeholder="Nguyễn Minh Anh"
                className="w-full h-10 px-3 rounded-xl bg-canvas border border-border text-xs text-ink"
              />
            </FormField>
            <FormField label="Số điện thoại" htmlFor="bk-phone" required>
              <input
                id="bk-phone"
                type="tel"
                required
                autoComplete="tel"
                value={visitorPhone}
                onChange={(e) => setVisitorPhone(e.target.value)}
                placeholder="0901234567"
                className="w-full h-10 px-3 rounded-xl bg-canvas border border-border text-xs text-ink"
              />
            </FormField>
            <div className="sm:col-span-2">
              <FormField label="Số CCCD định danh (12 chữ số)" htmlFor="bk-cccd" required>
                <input
                  id="bk-cccd"
                  type="text"
                  inputMode="numeric"
                  required
                  maxLength={20}
                  autoComplete="off"
                  value={visitorCccd}
                  onChange={(e) => setVisitorCccd(e.target.value)}
                  placeholder="VD: 001201012345 (12 chữ số)"
                  className="w-full h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-xs text-ink"
                />
              </FormField>
            </div>
            <div className="sm:col-span-2">
              <FormField label="Email nhận xác nhận (tùy chọn)" htmlFor="bk-email">
                <input
                  id="bk-email"
                  type="email"
                  autoComplete="email"
                  value={visitorEmail}
                  onChange={(e) => setVisitorEmail(e.target.value)}
                  placeholder="email@example.com"
                  className="w-full h-10 px-3 rounded-xl bg-canvas border border-border text-xs text-ink"
                />
              </FormField>
            </div>
          </div>
        </div>

        {/* Removable Companions */}
        <div>
          <button
            type="button"
            disabled={companions.length >= Math.max(0, guests - 1)}
            onClick={() =>
              setCompanions((prev) =>
                prev.length >= Math.max(0, guests - 1)
                  ? prev
                  : [...prev, { name: '', phone: '' }]
              )
            }
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-moss hover:text-moss-hover hover:underline disabled:opacity-50 disabled:cursor-not-allowed disabled:no-underline cursor-pointer"
          >
            <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>
              Thêm bạn đồng hành ({companions.length}/{Math.max(0, guests - 1)})
            </span>
          </button>
          {companions.length > 0 && (
            <div className="mt-2.5 space-y-2 max-h-44 overflow-y-auto heritage-scroll pr-1">
              {companions.map((comp, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    value={comp.name}
                    onChange={(e) =>
                      setCompanions((prev) =>
                        prev.map((c, i) => (i === idx ? { ...c, name: e.target.value } : c))
                      )
                    }
                    placeholder={`Họ tên khách #${idx + 2}`}
                    aria-label={`Họ tên bạn đồng hành ${idx + 1}`}
                    className="flex-1 min-w-0 h-9 px-2.5 rounded-lg bg-canvas border border-border text-xs text-ink"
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
                    aria-label={`Số điện thoại bạn đồng hành ${idx + 1}`}
                    className="w-28 h-9 px-2.5 rounded-lg bg-canvas border border-border text-xs text-ink shrink-0"
                  />
                  <button
                    type="button"
                    aria-label={`Xóa bạn đồng hành ${idx + 1}`}
                    onClick={() =>
                      setCompanions((prev) => prev.filter((_, i) => i !== idx))
                    }
                    className="w-9 h-9 rounded-lg border border-border hover:border-danger text-ink-muted hover:text-danger inline-flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* STEP 03 — Ưu đãi & Thanh toán */}
      <section className="space-y-4">
        <StepBadge
          step="03"
          title="Ưu đãi & Thanh toán"
          subtitle="Áp dụng mã Hộ chiếu Di sản, kiểm tra tổng tiền và giữ chỗ 15 phút"
        />

        {/* Heritage Passport Voucher */}
        <div>
          <label className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-1.5">
            <span className="inline-flex items-center gap-1.5">
              <Tag className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
              Ưu đãi Hộ chiếu Di sản
            </span>
          </label>
          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={voucherCode}
              onChange={(e) => setVoucherCode(e.target.value)}
              placeholder="Nhập mã DISAN10 / DISAN15"
              aria-label="Mã ưu đãi Hộ chiếu Di sản"
              className="flex-1 min-w-[140px] h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-xs uppercase text-ink"
            />
            {unlockedVouchers.map((v) => {
              const active = voucherCode.trim().toUpperCase() === v;
              return (
                <button
                  key={v}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setVoucherCode(active ? '' : v)}
                  className={`px-3 h-10 rounded-xl font-mono text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                    active
                      ? 'bg-accent text-white'
                      : 'bg-accent-soft text-accent border border-accent-border hover:bg-accent/15'
                  }`}
                >
                  {active && <Check className="w-3.5 h-3.5" aria-hidden="true" />}
                  <span>{active ? v : `Dùng ${v}`}</span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Receipt Price Breakdown */}
        <div className="rounded-2xl bg-cream border border-border-warm p-4 space-y-2.5 text-xs tabular-nums">
          <div className="flex justify-between text-ink-muted">
            <span>
              Học phí ({formatVND(tour.pricePerPerson)} × {guests} khách)
            </span>
            <span className="font-mono font-medium text-ink">
              {formatVND(priceBreakdown.baseSubtotal)}
            </span>
          </div>
          {priceBreakdown.discountAmount > 0 && (
            <div className="flex justify-between items-center gap-2 rounded-xl bg-success-soft border border-success-border/70 px-3 py-2 text-success-strong font-semibold">
              <span className="inline-flex items-center gap-1.5 min-w-0">
                <Sparkles className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="leading-snug">
                  Tiết kiệm · Ưu đãi nhóm / Hộ chiếu
                </span>
              </span>
              <span className="font-mono shrink-0">
                -{formatVND(priceBreakdown.discountAmount)}
              </span>
            </div>
          )}
          {priceBreakdown.addonsTotal > 0 && (
            <div className="flex justify-between text-ink-muted">
              <span>Dịch vụ chế tác đi kèm</span>
              <span className="font-mono font-medium text-ink">
                +{formatVND(priceBreakdown.addonsTotal)}
              </span>
            </div>
          )}
          <div className="pt-2.5 border-t border-dashed border-border flex items-baseline justify-between font-bold text-sm text-ink">
            <span>Tổng thanh toán</span>
            <span className="font-mono text-lg text-accent">
              {formatVND(priceBreakdown.finalTotal)}
            </span>
          </div>
          {priceBreakdown.discountAmount > 0 && (
            <p className="text-[11px] font-semibold text-success-strong inline-flex items-center gap-1">
              <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                Bạn tiết kiệm {formatVND(priceBreakdown.discountAmount)} cho đơn này
              </span>
            </p>
          )}
        </div>

        {/* Last-minute (<24h) / Partial (24-48h) Refund Policy Warning */}
        {selectedSlotTier?.tier === 'non_refundable' && (
          <div
            role="alert"
            className="rounded-2xl border border-danger-border bg-danger-soft/85 p-3.5 space-y-2.5 text-xs"
          >
            <div className="flex items-start gap-2.5 text-danger">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-1">
                <p className="font-bold leading-snug">
                  Cảnh báo đặt suất sát giờ (còn {formatHoursRemainingVi(selectedSlotTier.hoursUntilSlot)} trước giờ học)
                </p>
                <p className="text-ink-body leading-relaxed">
                  Suất này bắt đầu trong vòng <strong>dưới 24 giờ</strong> tới. Vì vậy, sau khi
                  thanh toán thành công, nếu bạn hủy đơn sẽ được{' '}
                  <strong className="text-danger">hoàn tiền 0% (không hoàn tiền)</strong>.
                </p>
                <p className="text-[11px] text-ink-muted leading-relaxed">
                  Trong lúc chưa thanh toán (15 phút giữ chỗ) bạn vẫn có thể hủy miễn phí; sau khi
                  thanh toán chỉ hỗ trợ <strong>đổi suất 1 lần</strong> (đổi sang suất khác không
                  làm tăng mức hoàn 0%).
                </p>
              </div>
            </div>
            <label className="flex items-start gap-2 pt-2 border-t border-danger-border/60 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={ackLastMinuteNoRefund}
                onChange={(e) => setAckLastMinuteNoRefund(e.target.checked)}
                className="mt-0.5 accent-accent shrink-0"
              />
              <span className="text-[11px] font-semibold text-ink leading-snug">
                Tôi đã hiểu suất sát giờ (&lt;24h) sẽ hoàn tiền 0% nếu hủy sau khi thanh toán.
              </span>
            </label>
          </div>
        )}

        {selectedSlotTier?.tier === 'partial' && (
          <div
            role="status"
            className="rounded-2xl border border-warning-border bg-warning-soft/75 p-3.5 flex items-start gap-2.5 text-xs"
          >
            <Info className="w-4 h-4 text-warning-strong shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-ink-body leading-relaxed">
              <strong className="text-warning-strong">
                Lưu ý hoàn hủy (còn {formatHoursRemainingVi(selectedSlotTier.hoursUntilSlot)} trước giờ học):
              </strong>{' '}
              Suất nằm trong khung 24–48 giờ trước giờ bắt đầu — sau khi thanh toán, nếu hủy đơn
              bạn được <strong>hoàn 50%</strong> (hoặc đổi khung giờ miễn phí).
            </p>
          </div>
        )}

        {errorMsg && (
          <p
            role="alert"
            className="text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-2.5 rounded-xl"
          >
            {errorMsg}
          </p>
        )}

        <Button
          type="submit"
          variant="primary"
          size="lg"
          loading={submitting}
          disabled={
            !selectedSlot ||
            slotRemaining < guests ||
            (selectedSlotTier?.tier === 'non_refundable' && !ackLastMinuteNoRefund) ||
            selectedSlotTier?.tier === 'started'
          }
          className="w-full"
        >
          {submitting ? 'Đang khóa suất giữ chỗ...' : 'Đặt suất & Giữ chỗ 15 phút'}
        </Button>
      </section>
    </form>
  );
}
