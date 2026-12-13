import React, { useEffect, useRef, useState } from 'react';
import {
  CalendarRange,
  Camera,
  CheckCircle2,
  PackageCheck,
  QrCode,
  Users,
} from 'lucide-react';
import type {
  Booking,
  CraftDeliveryStatus,
  Tour,
  TourSlot,
} from '../types/domain';
import { formatSlotDate } from '../utils/business';
import { CRAFT_DELIVERY_LABELS, getVnDateString } from '../utils/workflow';

export function QrCameraScannerButton({
  onDetected,
}: {
  onDetected: (code: string) => void;
}) {
  const [scanning, setScanning] = useState(false);
  const [camMessage, setCamMessage] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanning(false);
  };

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  const startScan = async () => {
    setCamMessage(null);
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setCamMessage(
        'Thiết bị hiện tại chưa hỗ trợ truy cập camera. Vui lòng nhập mã DSS-XXXX hoặc chọn khách trong danh sách bên dưới.'
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setScanning(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => undefined);
        }
      });

      const DetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => {
            detect: (src: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
          };
        }
      ).BarcodeDetector;

      if (!DetectorCtor) {
        setCamMessage(
          'Camera đã bật. Trình duyệt chưa hỗ trợ giải mã QR tự động, hãy đối chiếu mã DSS-XXXX trên màn hình khách.'
        );
        return;
      }

      const detector = new DetectorCtor({ formats: ['qr_code'] });
      const tick = async () => {
        if (!streamRef.current || !videoRef.current) return;
        try {
          const codes = await detector.detect(videoRef.current);
          const found = codes[0]?.rawValue?.trim();
          if (found) {
            onDetected(found);
            stopCamera();
            return;
          }
        } catch {
          // ignore frame detection error
        }
        if (streamRef.current) {
          setTimeout(tick, 450);
        }
      };
      setTimeout(tick, 500);
    } catch {
      setCamMessage(
        'Không tìm thấy camera hoặc chưa cấp quyền. Bạn có thể điểm danh nhanh theo phiên hoặc nhập mã DSS-XXXX.'
      );
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        {!scanning ? (
          <button
            type="button"
            onClick={startScan}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#DDD1BE] bg-[#FBF7EE] hover:border-[#AD421E] text-xs font-medium text-[#2C221A] cursor-pointer"
          >
            <Camera className="w-3.5 h-3.5 text-[#AD421E]" />
            <span>Mở camera quét QR</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={stopCamera}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#B91C1C]/40 bg-[#FEE2E2] text-xs font-medium text-[#B91C1C] cursor-pointer"
          >
            <span>Tắt camera</span>
          </button>
        )}
      </div>

      {scanning && (
        <div className="rounded-xl overflow-hidden border border-[#E4DAC9] bg-[#1C1611] max-w-xs">
          <video
            ref={videoRef}
            muted
            playsInline
            className="w-full aspect-video object-cover"
          />
        </div>
      )}

      {camMessage && (
        <p className="text-xs text-[#6C5E52] bg-[#FBF7EE] border border-[#E4DAC9] px-3 py-2 rounded-lg">
          {camMessage}
        </p>
      )}
    </div>
  );
}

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
    <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display font-bold text-xl text-[#2C221A]">
            Đoàn khách theo phiên (Điểm danh nhanh tại xưởng)
          </h2>
          <p className="text-xs text-[#6C5E52] mt-0.5">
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
              className="rounded-xl border border-[#E4DAC9] bg-[#FBF7EE] p-4 space-y-3"
            >
              <div className="flex items-start justify-between gap-2 pb-2.5 border-b border-[#E4DAC9]">
                <div>
                  <p className="text-xs font-mono font-semibold text-[#AD421E] tabular-nums">
                    {slot.startTime} · {formatSlotDate(slot.date)}
                  </p>
                  <h3 className="font-display font-bold text-sm text-[#2C221A] mt-0.5">
                    {tour?.title || 'Buổi trải nghiệm'}
                  </h3>
                </div>
                <span className="inline-flex items-center gap-1 text-xs font-mono text-[#6C5E52] tabular-nums shrink-0">
                  <Users className="w-3.5 h-3.5" />
                  {checkedCount}/{slotBookings.length} đơn
                </span>
              </div>

              <div className="space-y-2">
                {slotBookings.map((bk) => (
                  <div
                    key={bk.id}
                    className="flex items-center justify-between gap-2 text-xs bg-[#FFFDF8] border border-[#E4DAC9] rounded-lg px-3 py-2"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#2C221A] truncate">
                        {bk.visitorName}{' '}
                        <span className="font-mono text-[#6C5E52]">
                          ({bk.code} · {bk.guests} khách)
                        </span>
                      </p>
                    </div>
                    {bk.status === 'confirmed' && (
                      <button
                        type="button"
                        onClick={() => onCheckIn(bk.id)}
                        className="px-2.5 py-1 rounded bg-[#2C221A] text-[#FFFDF8] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <QrCode className="w-3 h-3 inline mr-1" />
                        Check-in
                      </button>
                    )}
                    {bk.status === 'checked_in' && (
                      <button
                        type="button"
                        onClick={() => onStamp(bk.id)}
                        className="px-2.5 py-1 rounded bg-[#AD421E] text-[#FFFDF8] font-medium whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Đóng dấu
                      </button>
                    )}
                    {bk.status === 'completed' && (
                      <span className="inline-flex items-center gap-1 text-[#166534] font-medium shrink-0">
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
    <div className="rounded-xl border border-[#E4DAC9] bg-[#FFFDF8] p-6 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <PackageCheck className="w-5 h-5 text-[#AD421E]" />
          <div>
            <h2 className="font-display font-bold text-xl text-[#2C221A]">
              Hàng đợi thành phẩm trả khách (Nung / Sơn / Gửi ship)
            </h2>
            <p className="text-xs text-[#6C5E52] mt-0.5">
              Cập nhật tiến độ hoàn thiện sản phẩm để khách theo dõi trực tiếp
              trong mục Hành trình.
            </p>
          </div>
        </div>
      </div>

      {eligible.length === 0 ? (
        <p className="text-sm text-[#6C5E52] py-4">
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
                className="rounded-xl border border-[#E4DAC9] bg-[#FBF7EE] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs">
                    <span className="font-mono font-semibold text-[#2C221A]">
                      {bk.code}
                    </span>
                    <span className="mx-1.5 text-[#6C5E52]">·</span>
                    <span className="font-medium text-[#2C221A]">
                      {bk.visitorName}
                    </span>
                    <span className="mx-1.5 text-[#6C5E52]">·</span>
                    <span className="text-[#6C5E52]">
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
                    className="md:col-span-4 h-9 px-2.5 rounded-lg bg-[#FFFDF8] border border-[#DDD1BE] text-xs"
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
                    className="md:col-span-6 h-9 px-3 rounded-lg bg-[#FFFDF8] border border-[#DDD1BE] text-xs"
                  />

                  <button
                    type="button"
                    onClick={() => {
                      onUpdateCraftStatus(bk.id, currentStatus, currentNote);
                      setSavedId(bk.id);
                    }}
                    className="md:col-span-2 h-9 px-3 rounded-lg bg-[#AD421E] hover:bg-[#913415] text-[#FFFDF8] text-xs font-medium cursor-pointer"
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
      className="rounded-xl border border-[#AD421E]/40 bg-[#FFFDF8] p-6 space-y-4"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <CalendarRange className="w-5 h-5 text-[#AD421E]" />
          <h2 className="font-display font-bold text-xl text-[#2C221A]">
            Mở lịch lặp định kỳ hàng loạt
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="text-xs text-[#6C5E52] hover:text-[#2C221A] cursor-pointer"
        >
          Đóng
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
        <div className="md:col-span-2">
          <label
            htmlFor="rec-tour"
            className="block text-xs font-medium text-[#2C221A] mb-1"
          >
            Chọn trải nghiệm
          </label>
          <select
            id="rec-tour"
            value={tourId}
            onChange={(e) => setTourId(e.target.value)}
            className="w-full h-10 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] text-sm"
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
            className="block text-xs font-medium text-[#2C221A] mb-1"
          >
            Từ ngày
          </label>
          <input
            id="rec-start"
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className="w-full h-10 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] font-mono text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="rec-end"
            className="block text-xs font-medium text-[#2C221A] mb-1"
          >
            Đến ngày
          </label>
          <input
            id="rec-end"
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className="w-full h-10 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] font-mono text-sm"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-4 gap-4 items-end">
        <div className="md:col-span-2">
          <span className="block text-xs font-medium text-[#2C221A] mb-1.5">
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
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium border cursor-pointer ${
                    active
                      ? 'border-[#AD421E] bg-[#AD421E] text-[#FFFDF8]'
                      : 'border-[#DDD1BE] bg-[#FBF7EE] text-[#2C221A]'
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
            className="block text-xs font-medium text-[#2C221A] mb-1"
          >
            Giờ bắt đầu
          </label>
          <input
            id="rec-time"
            type="time"
            value={startTime}
            onChange={(e) => setStartTime(e.target.value)}
            className="w-full h-10 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] font-mono text-sm"
          />
        </div>

        <div>
          <label
            htmlFor="rec-cap"
            className="block text-xs font-medium text-[#2C221A] mb-1"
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
            className="w-full h-10 px-3 rounded-lg bg-[#FBF7EE] border border-[#DDD1BE] font-mono text-sm"
          />
        </div>
      </div>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={weekdays.length === 0}
          className="px-5 py-2.5 rounded-lg bg-[#AD421E] hover:bg-[#913415] disabled:opacity-50 text-[#FFFDF8] text-xs font-medium cursor-pointer"
        >
          Tạo lịch suất tự động
        </button>
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2.5 rounded-lg border border-[#DDD1BE] text-xs font-medium text-[#2C221A] cursor-pointer"
        >
          Hủy
        </button>
      </div>
    </form>
  );
}
