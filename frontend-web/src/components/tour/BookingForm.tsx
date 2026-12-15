import React from 'react';
import { Calendar, Lock, Minus, Plus, Sparkles, Tag, UserPlus, Users } from 'lucide-react';
import type { BookingCompanion, Tour, TourSlot } from '../../types/domain';
import { formatSlotDate, formatVND, getSlotRemaining } from '../../utils/business';

import type { BookingPriceBreakdown } from '../../utils/workflow';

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
  setCompanions,
  companions,
  priceBreakdown,
  errorMsg,
  submitting,
  selectedSlot,
}: BookingFormProps) {
  return (
<form onSubmit={handleSubmit} className="mt-5 space-y-4">
  <div>
    <label className="block text-sm font-medium text-ink mb-2">
      <span className="inline-flex items-center gap-1.5">
        <Calendar className="w-4 h-4 text-accent" />
        Chọn khung giờ (Giờ Việt Nam UTC+7)
      </span>
    </label>
    <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
      {slots.length === 0 ? (
        <p className="text-xs text-ink-muted">Chưa có suất nào được mở.</p>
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
                  ? 'border-accent bg-accent-soft'
                  : 'border-border-warm bg-canvas hover:border-[#CBBBA3]'
              }`}
            >
              <div>
                <span className="font-semibold text-ink">
                  {formatSlotDate(slot.date)} · {slot.startTime}
                </span>
              </div>
              <span className="font-mono text-ink-muted">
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
    <span className="text-sm font-medium text-ink inline-flex items-center gap-1.5">
      <Users className="w-4 h-4 text-accent" />
      Số khách
    </span>
    <div className="inline-flex items-center gap-2">
      <button
        type="button"
        onClick={() => setGuests((g) => Math.max(1, g - 1))}
        aria-label="Giảm số khách"
        className="w-11 h-11 rounded-lg border border-border flex items-center justify-center cursor-pointer transition-[transform,border-color] duration-150 ease-out active:scale-[0.97]"
      >
        <Minus className="w-4 h-4" />
      </button>
      <span className="w-8 text-center font-mono font-semibold">{guests}</span>
      <button
        type="button"
        onClick={() => setGuests((g) => Math.min(Math.max(1, slotRemaining), g + 1))}
        aria-label="Tăng số khách"
        className="w-11 h-11 rounded-lg border border-border flex items-center justify-center cursor-pointer transition-[transform,border-color] duration-150 ease-out active:scale-[0.97]"
      >
        <Plus className="w-4 h-4" />
      </button>
    </div>
  </div>

  {/* Addons */}
  {tour.addons && tour.addons.length > 0 && (
    <div className="space-y-2">
      <span className="text-xs font-semibold text-ink-muted uppercase inline-flex items-center gap-1">
        <Sparkles className="w-3.5 h-3.5 text-accent" />
        Dịch vụ đi kèm
      </span>
      {tour.addons.map((a) => (
        <label
          key={a.id}
          className="flex items-start justify-between gap-2 p-2.5 rounded-lg border border-border-warm bg-canvas text-xs cursor-pointer"
        >
          <div className="flex items-start gap-2">
            <input
              type="checkbox"
              checked={selectedAddonIds.includes(a.id)}
              onChange={() => toggleAddon(a.id)}
              className="mt-0.5 accent-accent"
            />
            <div>
              <p className="font-medium text-ink">{a.name}</p>
              {a.description && <p className="text-ink-muted">{a.description}</p>}
            </div>
          </div>
          <span className="font-mono font-medium text-accent shrink-0">
            +{formatVND(a.price)}
          </span>
        </label>
      ))}
    </div>
  )}

  {/* Voucher Code (DISAN10 / DISAN15) */}
  <div>
    <label className="block text-xs font-medium text-ink mb-1">
      <span className="inline-flex items-center gap-1">
        <Tag className="w-3.5 h-3.5 text-accent" />
        Mã ưu đãi Hộ chiếu Di sản (nếu đã mở khóa)
      </span>
    </label>
    <div className="flex gap-2">
      <input
        type="text"
        value={voucherCode}
        onChange={(e) => setVoucherCode(e.target.value)}
        placeholder="VD: DISAN10 hoặc DISAN15"
        className="flex-1 h-9 px-3 rounded-lg bg-canvas border border-border font-mono text-xs uppercase focus:outline-none focus:border-accent"
      />
      {unlockedVouchers.map((v) => (
        <button
          key={v}
          type="button"
          onClick={() => setVoucherCode(v)}
          className="px-2.5 h-9 rounded-lg bg-accent-soft text-accent font-mono text-xs font-semibold cursor-pointer"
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
      className="h-10 px-3 rounded-lg bg-canvas border border-border text-xs"
    />
    <input
      type="tel"
      required
      value={visitorPhone}
      onChange={(e) => setVisitorPhone(e.target.value)}
      placeholder="Số điện thoại"
      className="h-10 px-3 rounded-lg bg-canvas border border-border text-xs"
    />
    <input
      type="text"
      required
      value={visitorCccd}
      onChange={(e) => setVisitorCccd(e.target.value)}
      placeholder="CCCD (12 số)"
      className="sm:col-span-2 h-10 px-3 rounded-lg bg-canvas border border-border font-mono text-xs"
    />
  </div>

  {/* Companions */}
  <div>
    <button
      type="button"
      onClick={() =>
        setCompanions((prev) => [...prev, { name: '', phone: '' }])
      }
      className="inline-flex items-center gap-1 text-xs font-medium text-accent cursor-pointer"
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
          className="h-9 px-2.5 rounded-lg bg-canvas border border-border text-xs"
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
          className="h-9 px-2.5 rounded-lg bg-canvas border border-border text-xs"
        />
      </div>
    ))}
  </div>

  {/* Price Breakdown */}
  <div className="rounded-xl bg-cream p-3.5 space-y-1.5 text-xs tabular-nums">
    <div className="flex justify-between text-ink-muted">
      <span>
        {formatVND(tour.pricePerPerson)} × {guests} khách
      </span>
      <span className="font-mono">{formatVND(priceBreakdown.baseSubtotal)}</span>
    </div>
    {priceBreakdown.discountAmount > 0 && (
      <div className="flex justify-between text-success-strong">
        <span>Ưu đãi nhóm / Hộ chiếu</span>
        <span className="font-mono">-{formatVND(priceBreakdown.discountAmount)}</span>
      </div>
    )}
    {priceBreakdown.addonsTotal > 0 && (
      <div className="flex justify-between text-ink-muted">
        <span>Dịch vụ đi kèm</span>
        <span className="font-mono">+{formatVND(priceBreakdown.addonsTotal)}</span>
      </div>
    )}
    <div className="pt-2 border-t border-border-warm flex justify-between font-semibold text-sm text-ink">
      <span>Tổng thanh toán</span>
      <span className="font-mono text-accent">
        {formatVND(priceBreakdown.finalTotal)}
      </span>
    </div>
  </div>

  {errorMsg && (
    <p role="alert" className="text-xs text-danger-strong bg-danger-soft px-3 py-2 rounded-lg">
      {errorMsg}
    </p>
  )}

  <button
    type="submit"
    disabled={submitting || !selectedSlot || slotRemaining < guests}
    className="w-full h-11 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-sm font-medium transition-[background-color,transform] duration-200 ease-out active:scale-[0.97] cursor-pointer"
  >
    {submitting ? 'Đang giữ chỗ...' : 'Đặt suất & Giữ chỗ 15 phút'}
  </button>
</form>
  );
}
