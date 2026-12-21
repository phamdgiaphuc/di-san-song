import React from 'react';
import {
  Calendar,
  Check,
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
import type { BookingPriceBreakdown } from '../../utils/workflow';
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
}: BookingFormProps) {
  const minGroup = tour.groupDiscountMinGuests;
  const groupPct = tour.groupDiscountPercent;
  const guestsNeededForGroup =
    minGroup && groupPct && guests < minGroup ? minGroup - guests : 0;

  return (
    <form onSubmit={handleSubmit} className="mt-5 space-y-5">
      {/* 1. Date & Slot Selector */}
      <div>
        <label className="block text-xs font-bold uppercase tracking-wider text-ink-muted mb-2">
          <span className="inline-flex items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            1. Chọn lịch suất (Giờ Việt Nam UTC+7)
          </span>
        </label>
        <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
          {slots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-canvas p-4 text-center text-xs text-ink-muted">
              Chưa có suất nào được mở cho trải nghiệm này.
            </div>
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
                  className={`w-full px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between text-xs transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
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
                    <span className="font-semibold text-ink truncate">
                      {formatSlotDate(slot.date)} · {slot.startTime}
                    </span>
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
      </div>

      {/* 2. Guest Stepper + Group Discount Nudge */}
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
              onClick={() => setGuests((g) => Math.max(1, g - 1))}
              aria-label="Giảm số khách"
              className="w-10 h-10 rounded-xl border border-border bg-surface hover:border-accent flex items-center justify-center cursor-pointer transition-all active:scale-95"
            >
              <Minus className="w-4 h-4" />
            </button>
            <span className="w-8 text-center font-mono text-base font-bold text-ink tabular-nums">
              {guests}
            </span>
            <button
              type="button"
              onClick={() =>
                setGuests((g) => Math.min(Math.max(1, slotRemaining), g + 1))
              }
              aria-label="Tăng số khách"
              className="w-10 h-10 rounded-xl border border-border bg-surface hover:border-accent flex items-center justify-center cursor-pointer transition-all active:scale-95"
            >
              <Plus className="w-4 h-4" />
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
            <p className="text-[11px] text-success-strong font-semibold bg-success-soft border border-success-border/60 px-2.5 py-1.5 rounded-lg">
              ✓ Đã kích hoạt ưu đãi nhóm {minGroup}+ khách (giảm {groupPct}%)
            </p>
          ) : null
        ) : null}
      </div>

      {/* 3. Optional Craft Addons */}
      {tour.addons && tour.addons.length > 0 && (
        <div className="space-y-2">
          <span className="text-xs font-bold text-ink-muted uppercase tracking-wider inline-flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-accent" aria-hidden="true" />
            Dịch vụ chế tác đi kèm
          </span>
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
      )}

      {/* 4. Heritage Passport Voucher */}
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
            className="flex-1 min-w-[140px] h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-xs uppercase text-ink"
          />
          {unlockedVouchers.map((v) => {
            const active = voucherCode.trim().toUpperCase() === v;
            return (
              <button
                key={v}
                type="button"
                onClick={() => setVoucherCode(active ? '' : v)}
                className={`px-3 h-10 rounded-xl font-mono text-xs font-bold transition-colors cursor-pointer ${
                  active
                    ? 'bg-accent text-white'
                    : 'bg-accent-soft text-accent border border-accent-border hover:bg-accent/15'
                }`}
              >
                {active ? `✓ ${v}` : `Dùng ${v}`}
              </button>
            );
          })}
        </div>
      </div>

      {/* 5. Representative Details (Name, Phone, CCCD, Email) */}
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
                value={visitorEmail}
                onChange={(e) => setVisitorEmail(e.target.value)}
                placeholder="email@example.com"
                className="w-full h-10 px-3 rounded-xl bg-canvas border border-border text-xs text-ink"
              />
            </FormField>
          </div>
        </div>
      </div>

      {/* 6. Removable Companions */}
      <div>
        <button
          type="button"
          onClick={() =>
            setCompanions((prev) => [...prev, { name: '', phone: '' }])
          }
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-moss hover:text-moss-hover hover:underline cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Thêm bạn đồng hành ({companions.length})</span>
        </button>
        {companions.length > 0 && (
          <div className="mt-2.5 space-y-2">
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
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 7. Receipt Price Breakdown */}
      <div className="rounded-2xl bg-cream border border-border-warm p-4 space-y-2 text-xs tabular-nums">
        <div className="flex justify-between text-ink-muted">
          <span>
            Học phí ({formatVND(tour.pricePerPerson)} × {guests} khách)
          </span>
          <span className="font-mono font-medium text-ink">
            {formatVND(priceBreakdown.baseSubtotal)}
          </span>
        </div>
        {priceBreakdown.discountAmount > 0 && (
          <div className="flex justify-between text-success-strong font-medium">
            <span>Ưu đãi nhóm / Hộ chiếu Di sản</span>
            <span className="font-mono">-{formatVND(priceBreakdown.discountAmount)}</span>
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
      </div>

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
        disabled={!selectedSlot || slotRemaining < guests}
        className="w-full"
      >
        {submitting ? 'Đang khóa suất giữ chỗ...' : 'Đặt suất & Giữ chỗ 15 phút'}
      </Button>
    </form>
  );
}
