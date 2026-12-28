import { useState } from 'react';
import { Check, PackageCheck } from 'lucide-react';
import type { Booking, CraftDeliveryStatus, Tour } from '../../types/domain';
import { CRAFT_DELIVERY_LABELS } from '../../utils/workflow';
import { ScrollableArea, StatusBadge, type BadgeTone } from '../ui/DesignSystem';

const CRAFT_BADGE_TONE: Record<CraftDeliveryStatus, BadgeTone> = {
  none: 'neutral',
  crafting: 'warning',
  ready_pickup: 'info',
  shipped: 'crimson',
  delivered: 'success',
};

export function CraftReturnQueuePanel({
  bookings,
  tours,
  onUpdateCraftStatus,
}: {
  bookings: Booking[];
  tours: Tour[];
  onUpdateCraftStatus: (
    bookingId: string,
    status: CraftDeliveryStatus,
    note?: string
  ) => Promise<void>;
}) {
  const tourMap = new Map(tours.map((t) => [t.id, t]));
  const eligible = bookings.filter(
    (b) =>
      (b.status === 'checked_in' || b.status === 'completed') &&
      b.craftStatus !== 'delivered'
  );
  const hasDeliveredCraft = bookings.some(
    (b) =>
      (b.status === 'checked_in' || b.status === 'completed') &&
      b.craftStatus === 'delivered'
  );
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [statuses, setStatuses] = useState<Record<string, CraftDeliveryStatus>>({});
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  return (
    <div className="rounded-2xl border border-border-warm bg-surface p-5 sm:p-6 space-y-4 shadow-[var(--shadow-soft)]">
      <div className="flex items-start gap-3">
        <span
          className="w-10 h-10 rounded-xl bg-moss-soft text-moss border border-moss-border/70 flex items-center justify-center shrink-0"
          aria-hidden="true"
        >
          <PackageCheck className="w-5 h-5" />
        </span>
        <div>
          <h2 className="font-display font-bold text-lg text-ink">
            Hàng đợi thành phẩm trả khách (Nung / Sơn / Gửi vận chuyển)
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Cập nhật tiến độ ra lò và mã vận đơn để du khách theo dõi trực tiếp trên trang Hành trình.
          </p>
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

      {eligible.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-canvas py-8 text-center text-xs text-ink-muted">
          {hasDeliveredCraft
            ? 'Tất cả thành phẩm của các đơn đã check-in đều đã bàn giao cho khách.'
            : 'Chưa có đơn nào đang chờ hoàn thiện hoặc bàn giao thành phẩm.'}
        </div>
      ) : (
        <ScrollableArea
          maxHeightClass="max-h-[420px]"
          tone="surface"
          ariaLabel="Hàng đợi thành phẩm trả khách"
          contentClassName="space-y-3"
        >
          {eligible.map((bk) => {
            const currentStatus =
              statuses[bk.id] || bk.craftStatus || 'crafting';
            const currentNote =
              notes[bk.id] !== undefined ? notes[bk.id] : bk.craftNote || '';
            const statusKey = (bk.craftStatus || 'none') as CraftDeliveryStatus;
            const meta = CRAFT_DELIVERY_LABELS[statusKey] || CRAFT_DELIVERY_LABELS.none;

            return (
              <div
                key={bk.id}
                className="rounded-2xl border border-border-warm bg-canvas p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="px-2 py-0.5 rounded-md bg-surface border border-border-warm font-mono font-bold text-ink tabular-nums">
                      {bk.code}
                    </span>
                    <span className="font-semibold text-ink">{bk.visitorName}</span>
                    <span className="text-ink-muted">·</span>
                    <span className="text-ink-muted truncate">
                      {tourMap.get(bk.tourId)?.title}
                    </span>
                  </div>
                  <StatusBadge tone={CRAFT_BADGE_TONE[statusKey] || 'neutral'} dot>
                    {meta.label}
                  </StatusBadge>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
                  <select
                    aria-label={`Trạng thái thành phẩm cho ${bk.code}`}
                    value={currentStatus}
                    onChange={(e) =>
                      setStatuses((prev) => ({
                        ...prev,
                        [bk.id]: e.target.value as CraftDeliveryStatus,
                      }))
                    }
                    className="md:col-span-4 min-h-[40px] px-3 rounded-xl bg-surface border border-border text-xs text-ink cursor-pointer focus:border-accent"
                  >
                    <option value="none">Mang về ngay tại xưởng</option>
                    <option value="crafting">Đang phơi / nung hoàn thiện</option>
                    <option value="ready_pickup">Đã xong · Chờ nhận tại xưởng</option>
                    <option value="shipped">Đã gửi vận chuyển về nhà</option>
                    <option value="delivered">Khách đã nhận thành phẩm</option>
                  </select>

                  <input
                    type="text"
                    aria-label={`Ghi chú thành phẩm cho ${bk.code}`}
                    value={currentNote}
                    onChange={(e) =>
                      setNotes((prev) => ({ ...prev, [bk.id]: e.target.value }))
                    }
                    placeholder="VD: Đã ra lò men lam, mời ghé nhận hoặc mã vận đơn..."
                    className="md:col-span-6 min-h-[40px] px-3 rounded-xl bg-surface border border-border text-xs text-ink focus:border-accent"
                  />

                  <button
                    type="button"
                    disabled={savingId === bk.id}
                    aria-label={`Lưu cập nhật thành phẩm cho đơn ${bk.code}`}
                    onClick={async () => {
                      if (savingId) return;
                      setSavingId(bk.id);
                      setErrorMsg(null);
                      try {
                        await onUpdateCraftStatus(bk.id, currentStatus, currentNote);
                        setSavedId(bk.id);
                        setTimeout(() => setSavedId((cur) => (cur === bk.id ? null : cur)), 1800);
                      } catch (err) {
                        setErrorMsg(
                          err instanceof Error
                            ? err.message
                            : 'Không thể cập nhật trạng thái thành phẩm.'
                        );
                      } finally {
                        setSavingId(null);
                      }
                    }}
                    className="md:col-span-2 min-h-[40px] px-3 rounded-xl bg-moss hover:bg-moss-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1 cursor-pointer transition-colors"
                  >
                    {savingId === bk.id ? (
                      'Đang lưu...'
                    ) : savedId === bk.id ? (
                      <>
                        <Check className="w-3.5 h-3.5" aria-hidden="true" /> Đã lưu
                      </>
                    ) : (
                      'Cập nhật'
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </ScrollableArea>
      )}
    </div>
  );
}
