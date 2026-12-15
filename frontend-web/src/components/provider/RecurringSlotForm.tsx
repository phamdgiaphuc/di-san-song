import { useState } from 'react';
import { CalendarRange } from 'lucide-react';
import type { Tour } from '../../types/domain';
import { getVnDateString } from '../../utils/workflow';

const WEEKDAY_LABELS = [
  { val: 1, label: 'T2' },
  { val: 2, label: 'T3' },
  { val: 3, label: 'T4' },
  { val: 4, label: 'T5' },
  { val: 5, label: 'T6' },
  { val: 6, label: 'T7' },
  { val: 0, label: 'CN' },
];

export function RecurringSlotForm({
  tours,
  initialTourId,
  onGenerate,
  onClose,
}: {
  tours: Tour[];
  initialTourId?: string;
  onGenerate: (input: {
    tourId: string;
    startDate: string;
    endDate: string;
    weekdays: number[];
    startTime: string;
    capacity: number;
  }) => void;
  onClose: () => void;
}) {
  const [tourId, setTourId] = useState(initialTourId || tours[0]?.id || '');
  const [startDate, setStartDate] = useState(() => getVnDateString(1));
  const [endDate, setEndDate] = useState(() => getVnDateString(14));
  const [weekdays, setWeekdays] = useState<number[]>([6, 0]);
  const [startTime, setStartTime] = useState('09:00');
  const [capacity, setCapacity] = useState(12);

  const toggleDay = (d: number) => {
    setWeekdays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]
    );
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (!tourId || weekdays.length === 0) return;
        onGenerate({
          tourId,
          startDate,
          endDate,
          weekdays,
          startTime,
          capacity: Number(capacity) || 12,
        });
      }}
      className="rounded-xl border border-accent/40 bg-surface p-6 space-y-4"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CalendarRange className="w-5 h-5 text-accent" />
          <h2 className="font-display font-bold text-xl text-ink">
            Mở lịch lặp định kỳ hàng loạt
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-xs text-ink-muted hover:text-ink cursor-pointer"
        >
          Đóng
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="md:col-span-2">
          <label
            htmlFor="rec-tour"
            className="block text-xs font-medium text-ink mb-1"
          >
            Chọn trải nghiệm
          </label>
          <select
            id="rec-tour"
            value={tourId}
            onChange={(e) => setTourId(e.target.value)}
            className="w-full h-11 px-3 rounded-lg bg-canvas border border-border text-sm"
          >
            {tours.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="rec-start"
            className="block text-xs font-medium text-ink mb-1"
          >
            Từ ngày
          </label>
          <input
            id="rec-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full h-11 px-3 rounded-lg bg-canvas border border-border font-mono text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="rec-end"
            className="block text-xs font-medium text-ink mb-1"
          >
            Đến ngày
          </label>
          <input
            id="rec-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full h-11 px-3 rounded-lg bg-canvas border border-border font-mono text-sm"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
        <div className="md:col-span-2">
          <span className="block text-xs font-medium text-ink mb-1.5">
            Lặp vào các thứ trong tuần
          </span>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAY_LABELS.map((d) => {
              const active = weekdays.includes(d.val);
              return (
                <button
                  key={d.val}
                  type="button"
                  onClick={() => toggleDay(d.val)}
                  className={`px-3 min-h-11 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    active
                      ? 'border-accent bg-accent text-surface'
                      : 'border-border bg-canvas text-ink'
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label
            htmlFor="rec-time"
            className="block text-xs font-medium text-ink mb-1"
          >
            Giờ bắt đầu
          </label>
          <input
            id="rec-time"
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className="w-full h-11 px-3 rounded-lg bg-canvas border border-border font-mono text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="rec-cap"
            className="block text-xs font-medium text-ink mb-1"
          >
            Số chỗ / suất
          </label>
          <input
            id="rec-cap"
            type="number"
            min={1}
            max={50}
            value={capacity}
            onChange={(e) => setCapacity(Number(e.target.value))}
            className="w-full h-11 px-3 rounded-lg bg-canvas border border-border font-mono text-sm"
          />
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={weekdays.length === 0}
          className="px-5 min-h-11 py-2.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-surface text-xs font-medium cursor-pointer"
        >
          Tạo lịch suất tự động
        </button>
        <button
          type="button"
          onClick={onClose}
          className="px-4 min-h-11 py-2.5 rounded-lg border border-border text-xs font-medium text-ink cursor-pointer"
        >
          Hủy
        </button>
      </div>
    </form>
  );
}
