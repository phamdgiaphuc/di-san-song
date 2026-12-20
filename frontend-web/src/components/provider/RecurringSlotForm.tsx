import { useEffect, useState } from 'react';
import { CalendarRange, X } from 'lucide-react';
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
  submitting = false,
  onGenerate,
  onClose,
}: {
  tours: Tour[];
  initialTourId?: string;
  submitting?: boolean;
  onGenerate: (input: {
    tourId: string;
    startDate: string;
    endDate: string;
    weekdays: number[];
    startTime: string;
    capacity: number;
  }) => void | Promise<void>;
  onClose: () => void;
}) {
  const [tourId, setTourId] = useState(initialTourId || tours[0]?.id || '');
  const [startDate, setStartDate] = useState(() => getVnDateString(1));
  const [endDate, setEndDate] = useState(() => getVnDateString(14));
  const [weekdays, setWeekdays] = useState<number[]>([6, 0]);
  const [startTime, setStartTime] = useState('09:00');
  const [capacity, setCapacity] = useState('12');
  const [formError, setFormError] = useState<string | null>(null);

  const selectedTour = tours.find((t) => t.id === tourId) || tours[0];
  const maxCap = selectedTour?.maxCapacity || 100;

  useEffect(() => {
    if (tours.length > 0 && !tours.some((t) => t.id === tourId)) {
      setTourId(tours[0].id);
    }
  }, [tours, tourId]);

  useEffect(() => {
    if (!selectedTour) return;
    setCapacity((prev) => {
      const n = Number(prev);
      if (!Number.isFinite(n) || n < 1) {
        return String(Math.min(12, selectedTour.maxCapacity));
      }
      if (n > selectedTour.maxCapacity) {
        return String(selectedTour.maxCapacity);
      }
      return prev;
    });
  }, [selectedTour?.id, selectedTour?.maxCapacity]);

  const toggleDay = (d: number) => {
    setWeekdays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d]
    );
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (submitting) return;
        setFormError(null);
        if (!selectedTour) {
          setFormError('Vui lòng chọn trải nghiệm.');
          return;
        }
        if (!startDate || !endDate) {
          setFormError('Vui lòng chọn đầy đủ ngày bắt đầu và ngày kết thúc.');
          return;
        }
        if (endDate < startDate) {
          setFormError('Ngày kết thúc phải sau hoặc bằng ngày bắt đầu.');
          return;
        }
        if (weekdays.length === 0) {
          setFormError('Vui lòng chọn ít nhất một thứ trong tuần.');
          return;
        }
        if (!startTime) {
          setFormError('Vui lòng chọn giờ bắt đầu.');
          return;
        }
        const rawCap = capacity.trim();
        const parsedCap = Number(rawCap);
        if (!rawCap || !Number.isInteger(parsedCap) || parsedCap < 1 || parsedCap > maxCap) {
          setFormError(`Số chỗ mỗi suất phải là số nguyên từ 1 đến ${maxCap}.`);
          return;
        }
        void onGenerate({
          tourId: selectedTour.id,
          startDate,
          endDate,
          weekdays,
          startTime,
          capacity: parsedCap,
        });
      }}
      className="rounded-2xl border border-accent-border bg-accent-soft/35 p-5 space-y-4"
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <CalendarRange className="w-5 h-5 text-accent" />
          <h4 className="font-display font-bold text-lg text-ink">
            Sinh tự động lịch mở xưởng hàng tuần
          </h4>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng biểu mẫu lịch lặp"
          className="w-8 h-8 rounded-lg border border-border bg-surface inline-flex items-center justify-center text-ink-muted hover:text-ink cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5">
        <div className="md:col-span-2">
          <label htmlFor="rec-tour" className="block text-xs font-semibold text-ink mb-1">
            Chọn trải nghiệm
          </label>
          <select
            id="rec-tour"
            value={tourId}
            onChange={(e) => setTourId(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-surface border border-border text-xs text-ink"
          >
            {tours.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="rec-start" className="block text-xs font-semibold text-ink mb-1">
            Từ ngày
          </label>
          <input
            id="rec-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-surface border border-border font-mono text-xs text-ink"
          />
        </div>

        <div>
          <label htmlFor="rec-end" className="block text-xs font-semibold text-ink mb-1">
            Đến ngày
          </label>
          <input
            id="rec-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-surface border border-border font-mono text-xs text-ink"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-3.5 items-end">
        <div className="md:col-span-2">
          <span className="block text-xs font-semibold text-ink mb-1.5">
            Các thứ mở cửa trong tuần
          </span>
          <div className="flex flex-wrap gap-1.5">
            {WEEKDAY_LABELS.map((d) => {
              const active = weekdays.includes(d.val);
              return (
                <button
                  key={d.val}
                  type="button"
                  onClick={() => toggleDay(d.val)}
                  className={`px-3 min-h-10 py-1.5 rounded-xl text-xs font-semibold border transition-colors cursor-pointer ${
                    active
                      ? 'border-accent bg-accent text-white'
                      : 'border-border bg-surface text-ink hover:border-accent'
                  }`}
                >
                  {d.label}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label htmlFor="rec-time" className="block text-xs font-semibold text-ink mb-1">
            Giờ bắt đầu
          </label>
          <input
            id="rec-time"
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-surface border border-border font-mono text-xs text-ink"
          />
        </div>

        <div>
          <label htmlFor="rec-cap" className="block text-xs font-semibold text-ink mb-1">
            Số chỗ / suất (tối đa {maxCap})
          </label>
          <input
            id="rec-cap"
            type="number"
            min={1}
            max={maxCap}
            value={capacity}
            onChange={(e) => setCapacity(e.target.value)}
            className="w-full h-10 px-3 rounded-xl bg-surface border border-border font-mono text-xs text-ink"
          />
        </div>
      </div>

      {formError && (
        <p
          role="alert"
          className="text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-2 rounded-xl"
        >
          {formError}
        </p>
      )}

      <div className="flex items-center gap-2.5">
        <button
          type="submit"
          disabled={submitting || weekdays.length === 0 || !tourId}
          className="px-5 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
        >
          {submitting ? 'Đang sinh lịch...' : 'Sinh lịch suất tự động'}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="px-4 min-h-10 py-2 rounded-xl border border-border bg-surface text-xs font-medium text-ink cursor-pointer"
        >
          Hủy
        </button>
      </div>
    </form>
  );
}
