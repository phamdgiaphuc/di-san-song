import React, { useState } from 'react';
import { CheckCircle2, QrCode, Search, Stamp } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import type { Booking, CraftDeliveryStatus, Tour, TourSlot } from '../../types/domain';
import { formatSlotDate, formatVND } from '../../utils/business';
import { BOOKING_STATUS_META, CRAFT_DELIVERY_LABELS } from '../../utils/workflow';
import {
  CraftReturnQueuePanel,
  QrCameraScannerButton,
  SessionCheckInPanel,
} from '../ProviderOperationsPanels';

export function ProviderBookingsTab({
  bookings,
  tours,
  slots,
}: {
  bookings: Booking[];
  tours: Tour[];
  slots: TourSlot[];
}) {
  const { checkInBooking, stampBookingComplete, updateBookingCraftStatus } = useApp();
  const [qrInput, setQrInput] = useState('');
  const [search, setSearch] = useState('');
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const handleQrSubmit = async (rawValue: string, mode: 'checkin' | 'stamp') => {
    const val = rawValue.trim();
    if (!val) {
      setFeedback({ ok: false, text: 'Vui lòng nhập mã đơn hoặc dán token QR.' });
      return;
    }
    setFeedback(null);
    if (mode === 'checkin') {
      const isJwt = val.split('.').length === 3;
      const res = await checkInBooking(isJwt ? { token: val } : { code: val });
      setFeedback({ ok: res.ok, text: res.message });
    } else {
      const res = await stampBookingComplete(val);
      setFeedback({ ok: res.ok, text: res.message });
    }
  };

  const filtered = bookings.filter((b) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return (
      b.code.toLowerCase().includes(q) ||
      b.visitorName.toLowerCase().includes(q) ||
      b.visitorPhone.includes(q)
    );
  });

  const tourMap = new Map(tours.map((t) => [t.id, t]));
  const slotMap = new Map(slots.map((s) => [s.id, s]));

  return (
    <div className="space-y-6">
      {/* QR Check-in Bar */}
      <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-bold text-lg text-[#2C221A] flex items-center gap-2">
              <QrCode className="w-5 h-5 text-[#AD421E]" />
              <span>Quét mã QR Check-in & Đóng dấu hoàn tất</span>
            </h2>
            <p className="text-xs text-[#6C5E52] mt-1">
              Hỗ trợ quét QR ký số ES256 (dùng 1 lần) hoặc nhập mã đơn `DSS-XXXXXX`. Chỉ đơn
              đã xác nhận thanh toán (`confirmed`) mới check-in được.
            </p>
          </div>
          <QrCameraScannerButton
            onDetected={(val) => {
              setQrInput(val);
              handleQrSubmit(val, 'checkin');
            }}
          />
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={qrInput}
            onChange={(e) => setQrInput(e.target.value)}
            placeholder="Dán token QR ES256 hoặc mã đơn DSS-XXXXXX..."
            className="flex-1 h-10 px-3.5 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] font-mono text-xs focus:outline-none focus:border-[#AD421E]"
          />
          <button
            type="button"
            onClick={() => handleQrSubmit(qrInput, 'checkin')}
            className="h-10 px-4 rounded-lg bg-[#AD421E] hover:bg-[#913415] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Xác nhận Check-in</span>
          </button>
          <button
            type="button"
            onClick={() => handleQrSubmit(qrInput, 'stamp')}
            className="h-10 px-4 rounded-lg bg-[#166534] hover:bg-[#14532D] text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Stamp className="w-4 h-4" />
            <span>Hoàn tất & Đóng dấu</span>
          </button>
        </div>

        {feedback && (
          <div
            role="status"
            className={`px-3.5 py-2.5 rounded-lg text-xs font-medium border ${
              feedback.ok
                ? 'bg-[#DCFCE7] border-[#BBF7D0] text-[#166534]'
                : 'bg-[#FEE2E2] border-[#FCA5A5] text-[#991B1B]'
            }`}
          >
            {feedback.text}
          </div>
        )}
      </div>

      {/* Session Check-In Panel */}
      <SessionCheckInPanel
        tours={tours}
        slots={slots}
        bookings={bookings}
        onCheckIn={async (id) => {
          const b = bookings.find((x) => x.id === id);
          const res = await checkInBooking({ code: b?.code || id });
          setFeedback({ ok: res.ok, text: res.message });
        }}
        onStamp={async (id) => {
          const res = await stampBookingComplete(id);
          setFeedback({ ok: res.ok, text: res.message });
        }}
      />

      {/* Bookings List */}
      <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h3 className="font-display font-bold text-lg text-[#2C221A]">
            Danh sách đơn đặt của xưởng ({filtered.length})
          </h3>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-[#6C5E52] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm mã đơn, tên khách, SĐT..."
              className="w-full h-9 pl-9 pr-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-xs"
            />
          </div>
        </div>

        <div className="space-y-3">
          {filtered.map((bk) => {
            const tour = tourMap.get(bk.tourId);
            const slot = slotMap.get(bk.slotId);
            const meta = BOOKING_STATUS_META[bk.status];
            return (
              <div
                key={bk.id}
                className="rounded-xl border border-[#E4DAC9] bg-[#FBF7EE] p-4 flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-bold text-[#2C221A]">{bk.code}</span>
                    <span className={`px-2.5 py-0.5 rounded-full text-xs font-medium ${meta?.cls || ''}`}>
                      {meta?.label || bk.status}
                    </span>
                  </div>
                  <p className="text-sm font-semibold text-[#2C221A]">
                    {tour?.title} · {bk.visitorName} ({bk.guests} khách)
                  </p>
                  <p className="text-xs text-[#6C5E52]">
                    SĐT: {bk.visitorPhone} · CCCD: {bk.visitorCccd} ·{' '}
                    {slot ? `${formatSlotDate(slot.date)} ${slot.startTime}` : ''} ·{' '}
                    <span className="font-mono font-semibold text-[#2C221A]">
                      {formatVND(bk.totalAmount)}
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {bk.status === 'pending' && (
                    <span className="text-xs text-[#B45309] bg-[#FEF3C7] px-3 py-1.5 rounded-lg">
                      Chờ khách thanh toán / Super Admin đối soát
                    </span>
                  )}
                  {bk.status === 'confirmed' && (
                    <button
                      type="button"
                      onClick={() => handleQrSubmit(bk.code, 'checkin')}
                      className="px-3.5 py-2 rounded-lg bg-[#AD421E] text-white text-xs font-medium cursor-pointer"
                    >
                      Check-in ngay
                    </button>
                  )}
                  {bk.status === 'checked_in' && (
                    <button
                      type="button"
                      onClick={() => handleQrSubmit(bk.id, 'stamp')}
                      className="px-3.5 py-2 rounded-lg bg-[#166534] text-white text-xs font-medium cursor-pointer"
                    >
                      Hoàn tất & Đóng dấu
                    </button>
                  )}
                  {(bk.status === 'checked_in' || bk.status === 'completed') && (
                    <select
                      value={bk.craftStatus || 'none'}
                      onChange={(e) =>
                        updateBookingCraftStatus(
                          bk.id,
                          e.target.value as CraftDeliveryStatus
                        )
                      }
                      aria-label="Cập nhật thành phẩm"
                      className="h-8 px-2 rounded-lg border border-[#DDD1BE] bg-white text-xs"
                    >
                      {Object.entries(CRAFT_DELIVERY_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Craft Return Queue */}
      <CraftReturnQueuePanel
        bookings={bookings}
        tours={tours}
        onUpdateCraftStatus={updateBookingCraftStatus}
      />
    </div>
  );
}
