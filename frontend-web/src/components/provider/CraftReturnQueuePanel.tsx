import { useState } from 'react';
import { PackageCheck } from 'lucide-react';
import type { Booking, CraftDeliveryStatus, Tour } from '../../types/domain';
import { CRAFT_DELIVERY_LABELS } from '../../utils/workflow';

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
  ) => void;
}) {
  const tourMap = new Map(tours.map((t) => [t.id, t]));
  const eligible = bookings.filter(
    (b) => b.status === 'checked_in' || b.status === 'completed'
  );
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [statuses, setStatuses] = useState<Record<string, CraftDeliveryStatus>>(
    {}
  );
  const [savedId, setSavedId] = useState<string | null>(null);

  return (
    <div className="rounded-xl border border-border-warm bg-surface p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PackageCheck className="w-5 h-5 text-accent" />
          <div>
            <h2 className="font-display font-bold text-xl text-ink">
              Hàng đợi thành phẩm trả khách (Nung / Sơn / Gửi ship)
            </h2>
            <p className="text-xs text-ink-muted mt-0.5">
              Cập nhật tiến độ hoàn thiện sản phẩm để khách theo dõi trực tiếp
              trong mục Hành trình.
            </p>
          </div>
        </div>
      </div>

      {eligible.length === 0 ? (
        <p className="text-sm text-ink-muted py-4">
          Chưa có đơn nào đã check-in để cập nhật tiến độ thành phẩm.
        </p>
      ) : (
        <div className="space-y-3">
          {eligible.map((bk) => {
            const currentStatus =
              statuses[bk.id] || bk.craftStatus || 'crafting';
            const currentNote =
              notes[bk.id] !== undefined ? notes[bk.id] : bk.craftNote || '';
            const meta = CRAFT_DELIVERY_LABELS[bk.craftStatus || 'none'];

            return (
              <div
                key={bk.id}
                className="rounded-xl border border-border-warm bg-canvas p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs">
                    <span className="font-mono font-semibold text-ink">
                      {bk.code}
                    </span>
                    <span className="mx-1.5 text-ink-muted">·</span>
                    <span className="font-medium text-ink">
                      {bk.visitorName}
                    </span>
                    <span className="mx-1.5 text-ink-muted">·</span>
                    <span className="text-ink-muted">
                      {tourMap.get(bk.tourId)?.title}
                    </span>
                  </div>
                  <span
                    className={`px-2 py-0.5 rounded text-[11px] font-medium ${meta.cls}`}
                  >
                    {meta.label}
                  </span>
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
                    className="md:col-span-4 h-11 px-2.5 rounded-lg bg-surface border border-border text-xs"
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
                    placeholder="Ví dụ: Đã ra lò ngày 06/12, mời ghé nhận hoặc mã vận đơn..."
                    className="md:col-span-6 h-11 px-3 rounded-lg bg-surface border border-border text-xs"
                  />

                  <button
                    type="button"
                    onClick={() => {
                      onUpdateCraftStatus(bk.id, currentStatus, currentNote);
                      setSavedId(bk.id);
                    }}
                    className="md:col-span-2 h-11 px-3 rounded-lg bg-accent hover:bg-accent-hover text-surface text-xs font-medium cursor-pointer"
                  >
                    {savedId === bk.id ? 'Đã lưu' : 'Cập nhật'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

