import { CheckCircle2, QrCode, Stamp, Users } from 'lucide-react';
import type { Booking, Tour, TourSlot } from '../../types/domain';
import { formatSlotDate } from '../../utils/business';
import { HorizontalScrollArea, StatusBadge } from '../ui/DesignSystem';

export function SessionCheckInPanel({
  slots,
  tours,
  bookings,
  busy = false,
  onCheckIn,
  onStamp,
}: {
  slots: TourSlot[];
  tours: Tour[];
  bookings: Booking[];
  busy?: boolean;
  onCheckIn: (bookingId: string) => void;
  onStamp: (bookingId: string) => void;
}) {
  const tourMap = new Map(tours.map((t) => [t.id, t]));
  const activeSessions = slots
    .map((slot) => {
      const slotBookings = bookings.filter(
        (b) =>
          b.slotId === slot.id &&
          (!b.slotDate || b.slotDate === slot.date) &&
          (!b.slotStartTime || b.slotStartTime === slot.startTime) &&
          (b.status === 'confirmed' ||
            b.status === 'checked_in' ||
            b.status === 'completed')
      );
      return { slot, tour: tourMap.get(slot.tourId), slotBookings };
    })
    .filter((item) => item.slotBookings.length > 0);

  if (activeSessions.length === 0) return null;

  return (
    <div className="rounded-2xl border border-border-warm bg-surface p-5 sm:p-6 space-y-4 shadow-[var(--shadow-soft)]">
      <div>
        <h2 className="font-display font-bold text-lg text-ink">
          Đoàn khách theo ca học (Quét vé QR &amp; Cấp ấn triện tại xưởng)
        </h2>
        <p className="text-xs text-ink-muted mt-0.5">
          Gom danh sách khách theo từng khung giờ: quét vé QR ES256 khi khách đến và đóng dấu hoàn tất sau buổi học.
        </p>
      </div>

      <HorizontalScrollArea
        variant="carousel"
        tone="surface"
        ariaLabel="Đoàn khách theo ca học"
        contentClassName="flex items-stretch gap-4 pb-3 pt-1 px-0.5 snap-x snap-proximity"
      >
        {activeSessions.map(({ slot, tour, slotBookings }) => {
          const checkedCount = slotBookings.filter(
            (b) => b.status === 'checked_in' || b.status === 'completed'
          ).length;
          const pct = Math.round((checkedCount / slotBookings.length) * 100);
          return (
            <div
              key={slot.id}
              className="w-[300px] sm:w-[375px] shrink-0 snap-start rounded-2xl border border-border-warm bg-canvas p-4 space-y-3 flex flex-col shadow-[var(--shadow-soft)]"
            >
              <div className="space-y-2 pb-2.5 border-b border-border-warm">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-mono font-bold text-accent tabular-nums">
                      {slot.startTime} · {formatSlotDate(slot.date)}
                    </p>
                    <h3 className="font-display font-bold text-base text-ink mt-0.5">
                      {tour?.title || 'Buổi trải nghiệm'}
                    </h3>
                  </div>
                  <StatusBadge tone="moss" className="shrink-0 font-mono tabular-nums">
                    <Users className="w-3.5 h-3.5" aria-hidden="true" />
                    {checkedCount}/{slotBookings.length}
                  </StatusBadge>
                </div>
                <div
                  className="h-1.5 rounded-full bg-surface-muted overflow-hidden"
                  role="progressbar"
                  aria-valuenow={pct}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={`Tiến độ check-in ca ${slot.startTime}: ${checkedCount}/${slotBookings.length} khách`}
                >
                  <div
                    className="h-full rounded-full bg-moss transition-[width] duration-300"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <div className="space-y-2 max-h-[240px] overflow-y-auto heritage-scroll pr-1">
                {slotBookings.map((bk) => (
                  <div
                    key={bk.id}
                    className="flex items-center justify-between gap-2 text-xs bg-surface border border-border-warm rounded-xl px-3 py-2 min-h-[44px]"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-ink truncate">
                        {bk.visitorName}{' '}
                        <span className="font-mono font-normal text-ink-muted tabular-nums">
                          ({bk.code} · {bk.guests} khách)
                        </span>
                      </p>
                    </div>
                    {bk.status === 'confirmed' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onCheckIn(bk.id)}
                        aria-label={`Quét vé QR check-in cho ${bk.visitorName} (${bk.code})`}
                        className="px-3 min-h-[40px] py-1 rounded-lg bg-sidebar hover:bg-sidebar-hover disabled:opacity-50 text-white font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <QrCode className="w-3 h-3" aria-hidden="true" />
                        <span>Quét vé QR</span>
                      </button>
                    )}
                    {bk.status === 'checked_in' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => onStamp(bk.id)}
                        aria-label={`Đóng dấu hoàn tất cho ${bk.visitorName} (${bk.code})`}
                        className="px-3 min-h-[40px] py-1 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white font-semibold inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Stamp className="w-3 h-3" aria-hidden="true" />
                        <span>Đóng dấu</span>
                      </button>
                    )}
                    {bk.status === 'completed' && (
                      <StatusBadge tone="success" className="shrink-0">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Đã đóng dấu
                      </StatusBadge>
                    )}
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </HorizontalScrollArea>
    </div>
  );
}
