import { CheckCircle2, QrCode, Users } from 'lucide-react';
import type { Booking, Tour, TourSlot } from '../../types/domain';
import { formatSlotDate } from '../../utils/business';

export function SessionCheckInPanel({
  slots,
  tours,
  bookings,
  onCheckIn,
  onStamp,
}: {
  slots: TourSlot[];
  tours: Tour[];
  bookings: Booking[];
  onCheckIn: (bookingId: string) => void;
  onStamp: (bookingId: string) => void;
}) {
  const tourMap = new Map(tours.map((t) => [t.id, t]));
  const activeSessions = slots
    .map((slot) => {
      const slotBookings = bookings.filter(
        (b) =>
          b.slotId === slot.id &&
          (b.status === 'confirmed' ||
            b.status === 'checked_in' ||
            b.status === 'completed')
      );
      return { slot, tour: tourMap.get(slot.tourId), slotBookings };
    })
    .filter((item) => item.slotBookings.length > 0)
    .slice(0, 4);

  if (activeSessions.length === 0) return null;

  return (
    <div className="rounded-xl border border-border-warm bg-surface p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display font-bold text-xl text-ink">
            Đoàn khách theo phiên (Điểm danh nhanh tại xưởng)
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Gom khách theo từng khung giờ suất học để nghệ nhân check-in và đóng
            dấu 1 chạm.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {activeSessions.map(({ slot, tour, slotBookings }) => {
          const checkedCount = slotBookings.filter(
            (b) => b.status === 'checked_in' || b.status === 'completed'
          ).length;
          return (
            <div
              key={slot.id}
              className="rounded-xl border border-border-warm bg-canvas p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-border-warm">
                <div>
                  <p className="text-xs font-mono font-semibold text-accent tabular-nums">
                    {slot.startTime} · {formatSlotDate(slot.date)}
                  </p>
                  <h3 className="font-display font-bold text-sm text-ink mt-0.5">
                    {tour?.title || 'Buổi trải nghiệm'}
                  </h3>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-mono text-ink-muted tabular-nums shrink-0">
                  <Users className="w-3.5 h-3.5" />
                  {checkedCount}/{slotBookings.length} đơn
                </span>
              </div>

              <div className="space-y-2">
                {slotBookings.map((bk) => (
                  <div
                    key={bk.id}
                    className="flex items-center justify-between gap-2 text-xs bg-surface border border-border-warm rounded-lg px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-ink truncate">
                        {bk.visitorName}{' '}
                        <span className="font-mono text-ink-muted">
                          ({bk.code} · {bk.guests} khách)
                        </span>
                      </p>
                    </div>
                    {bk.status === 'confirmed' && (
                      <button
                        type="button"
                        onClick={() => onCheckIn(bk.id)}
                        className="px-2.5 min-h-11 py-1 rounded bg-night text-white font-medium whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <QrCode className="w-3 h-3 inline mr-1" />
                        Check-in
                      </button>
                    )}
                    {bk.status === 'checked_in' && (
                      <button
                        type="button"
                        onClick={() => onStamp(bk.id)}
                        className="px-2.5 min-h-11 py-1 rounded bg-accent text-surface font-medium whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Đóng dấu
                      </button>
                    )}
                    {bk.status === 'completed' && (
                      <span className="inline-flex items-center gap-1 text-success-strong font-medium shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Xong
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

