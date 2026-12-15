import React, { useState } from 'react';
import { Calendar, Lock, Plus, Send, Unlock, Upload } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import { CRAFT_CATEGORIES, type CraftCategory, type Tour, type TourSlot } from '../../types/domain';
import { formatDuration, formatSlotDate, formatVND } from '../../utils/business';
import { parseTourHighlights } from '../../utils/tourHelpers';
import { getVnDateString } from '../../utils/workflow';
import { RecurringSlotForm } from './RecurringSlotForm';

const TOUR_STATUS_BADGE: Record<Tour['status'], { label: string; cls: string }> = {
  draft: { label: 'Bản nháp', cls: 'bg-parchment text-ink-muted' },
  pending_review: { label: 'Chờ Admin duyệt', cls: 'bg-warning-soft text-warning-strong' },
  published: { label: 'Đang phát hành', cls: 'bg-success-soft text-success-strong' },
  suspended: { label: 'Đang tạm đình chỉ', cls: 'bg-danger-soft text-danger' },
  archived: { label: 'Đã lưu trữ', cls: 'bg-[#E5E7EB] text-[#4B5563]' },
};

export function ProviderToursTab({
  tours,
  slots,
}: {
  tours: Tour[];
  slots: TourSlot[];
}) {
  const {
    currentProvider,
    createProviderTour,
    updateProviderTour,
    submitTourForReview,
    toggleTourActive,
    uploadTourImage,
    createProviderSlot,
    createRecurringProviderSlots,
    toggleSlotLocked,
    updateSlotCapacity,
  } = useApp();

  const [showTourForm, setShowTourForm] = useState(false);
  const [editingTourId, setEditingTourId] = useState<string | null>(null);
  const [title, setTitle] = useState('');
  const [craft, setCraft] = useState<CraftCategory>('Gốm');
  const [duration, setDuration] = useState('120');
  const [price, setPrice] = useState('250000');
  const [capacity, setCapacity] = useState('12');
  const [desc, setDesc] = useState('');
  const [highlightsText, setHighlightsText] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [uploading, setUploading] = useState(false);
  const [tourError, setTourError] = useState<string | null>(null);

  const [slotTourId, setSlotTourId] = useState(tours[0]?.id || '');
  const [slotDate, setSlotDate] = useState(() => getVnDateString(1)); // Tomorrow VN time!
  const [slotTime, setSlotTime] = useState('09:00');
  const [slotCapacity, setSlotCapacity] = useState(12);
  const [showRecurring, setShowRecurring] = useState(false);
  const [slotError, setSlotError] = useState<string | null>(null);

  const startCreate = () => {
    setEditingTourId(null);
    setTitle('');
    setCraft((currentProvider?.craft as CraftCategory) || 'Gốm');
    setDuration('120');
    setPrice('250000');
    setCapacity('12');
    setDesc('');
    setHighlightsText('');
    setImageUrl('');
    setTourError(null);
    setShowTourForm(true);
  };

  const startEdit = (t: Tour) => {
    setEditingTourId(t.id);
    setTitle(t.title);
    setCraft(t.craft as CraftCategory);
    setDuration(String(t.durationMinutes));
    setPrice(String(t.pricePerPerson));
    setCapacity(String(t.maxCapacity));
    setDesc(t.description);
    setHighlightsText(t.highlights.join('\n'));
    setImageUrl(t.imageUrl || '');
    setTourError(null);
    setShowTourForm(true);
  };

  const handleImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setTourError(null);
    try {
      const url = await uploadTourImage(file);
      setImageUrl(url);
    } catch (err) {
      setTourError(err instanceof Error ? err.message : 'Tải ảnh thất bại.');
    } finally {
      setUploading(false);
    }
  };

  const handleSaveTour = async (e: React.FormEvent) => {
    e.preventDefault();
    setTourError(null);
    const parsedPrice = Number(price);
    const parsedDuration = Number(duration);
    const parsedCapacity = Number(capacity);

    // Fix Review.md: strictly reject invalid price rather than silently defaulting to 200,000!
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0 || !Number.isInteger(parsedPrice)) {
      setTourError('Giá trải nghiệm phải là số nguyên dương (VND), lớn hơn 0.');
      return;
    }
    if (!Number.isFinite(parsedDuration) || parsedDuration <= 0) {
      setTourError('Thời lượng phải lớn hơn 0 phút.');
      return;
    }
    if (!Number.isFinite(parsedCapacity) || parsedCapacity <= 0) {
      setTourError('Sức chứa tối đa phải lớn hơn 0.');
      return;
    }

    const payload = {
      title,
      craft,
      durationMinutes: parsedDuration,
      pricePerPerson: parsedPrice,
      maxCapacity: parsedCapacity,
      description: desc,
      highlights: parseTourHighlights(highlightsText),
      imageUrl: imageUrl || undefined,
      submitForReview: currentProvider?.verificationStatus === 'approved',
    };

    const res = editingTourId
      ? await updateProviderTour({ ...payload, tourId: editingTourId })
      : await createProviderTour(payload);

    if (res.ok === false && 'error' in res) {
      setTourError(res.error);
      return;
    }
    setShowTourForm(false);
  };

  const handleCreateSlot = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetTourId = slotTourId || tours[0]?.id;
    if (!targetTourId) return;
    setSlotError(null);
    try {
      await createProviderSlot({
        tourId: targetTourId,
        date: slotDate,
        startTime: slotTime,
        capacity: slotCapacity,
      });
    } catch (err) {
      setSlotError(err instanceof Error ? err.message : 'Không thể mở suất.');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display font-bold text-xl text-ink">
          Danh sách trải nghiệm ({tours.length})
        </h2>
        <button
          type="button"
          onClick={startCreate}
          className="px-4 min-h-11 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Tạo trải nghiệm mới</span>
        </button>
      </div>

      {showTourForm && (
        <form
          onSubmit={handleSaveTour}
          className="rounded-xl border border-accent bg-surface p-5 space-y-4"
        >
          <h3 className="font-display font-bold text-lg text-ink">
            {editingTourId ? 'Chỉnh sửa trải nghiệm' : 'Thêm trải nghiệm mới'}
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Tên trải nghiệm..."
              className="sm:col-span-2 h-11 px-3 rounded-lg bg-canvas border border-border text-sm"
            />
            <select
              value={craft}
              onChange={(e) => setCraft(e.target.value as CraftCategory)}
              className="h-11 px-3 rounded-lg bg-canvas border border-border text-sm"
            >
              {CRAFT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1000}
              step={1000}
              required
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="Giá / khách (VND)"
              className="h-11 px-3 rounded-lg bg-canvas border border-border font-mono text-sm"
            />
            <input
              type="number"
              min={15}
              required
              value={duration}
              onChange={(e) => setDuration(e.target.value)}
              placeholder="Thời lượng (phút)"
              className="h-11 px-3 rounded-lg bg-canvas border border-border font-mono text-sm"
            />
            <input
              type="number"
              min={1}
              required
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder="Sức chứa tối đa"
              className="h-11 px-3 rounded-lg bg-canvas border border-border font-mono text-sm"
            />
            <textarea
              rows={3}
              required
              value={desc}
              onChange={(e) => setDesc(e.target.value)}
              placeholder="Mô tả chi tiết buổi trải nghiệm..."
              className="sm:col-span-2 p-3 rounded-lg bg-canvas border border-border text-sm"
            />
            <textarea
              rows={2}
              value={highlightsText}
              onChange={(e) => setHighlightsText(e.target.value)}
              placeholder="Điểm nổi bật (mỗi dòng 1 ý)"
              className="sm:col-span-2 p-3 rounded-lg bg-canvas border border-border text-xs"
            />
            <div className="sm:col-span-2 flex flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 px-3.5 min-h-11 py-2 rounded-lg border border-border bg-canvas text-xs font-medium cursor-pointer">
                <Upload className="w-4 h-4 text-accent" />
                <span>{uploading ? 'Đang tải ảnh lên server...' : 'Tải ảnh lên server (/uploads)'}</span>
                <input type="file" accept="image/*" onChange={handleImageFile} className="hidden" />
              </label>
              {imageUrl && (
                <span className="font-mono text-xs text-success-strong truncate max-w-xs">
                  Ảnh: {imageUrl}
                </span>
              )}
            </div>
          </div>

          {tourError && (
            <p role="alert" className="text-xs text-danger-strong bg-danger-soft px-3 py-2 rounded-lg">
              {tourError}
            </p>
          )}

          <div className="flex gap-2">
            <button
              type="submit"
              className="px-4 min-h-11 py-2 rounded-lg bg-accent text-white text-xs font-medium cursor-pointer"
            >
              Lưu trải nghiệm
            </button>
            <button
              type="button"
              onClick={() => setShowTourForm(false)}
              className="px-4 min-h-11 py-2 rounded-lg border border-border text-xs text-ink-muted cursor-pointer"
            >
              Hủy
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {tours.map((t) => {
          const badge = TOUR_STATUS_BADGE[t.status];
          return (
            <div
              key={t.id}
              className="rounded-xl border border-border-warm bg-surface p-5 space-y-3"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${badge.cls}`}>
                    {badge.label}
                  </span>
                  {!t.isActive && (
                    <span className="ml-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-danger-soft text-danger">
                      Đang ẩn khỏi trang khách
                    </span>
                  )}
                  {t.hasPendingRevision && (
                    <span className="ml-1.5 px-2 py-0.5 rounded-full text-[11px] font-medium bg-warning-soft text-warning-strong">
                      Bản sửa chờ duyệt
                    </span>
                  )}
                  <h3 className="mt-1.5 font-display font-bold text-lg text-ink">
                    {t.title}
                  </h3>
                  <p className="text-xs text-ink-muted">
                    {t.craft} · {formatDuration(t.durationMinutes)} · {formatVND(t.pricePerPerson)}
                  </p>
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(t)}
                    className="px-2.5 min-h-11 py-1 rounded border border-border text-xs cursor-pointer"
                  >
                    Sửa
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleTourActive(t.id)}
                    className="px-2.5 min-h-11 py-1 rounded border border-border text-xs cursor-pointer"
                  >
                    {t.isActive ? 'Ẩn tour' : 'Hiện lại'}
                  </button>
                </div>
              </div>
              {t.reviewNotes && (
                <p className="text-xs text-warning-strong bg-warning-soft px-3 py-1.5 rounded-lg">
                  Ghi chú kiểm duyệt: {t.reviewNotes}
                </p>
              )}
              {t.status === 'draft' && currentProvider?.verificationStatus === 'approved' && (
                <button
                  type="button"
                  onClick={() => submitTourForReview(t.id)}
                  className="inline-flex items-center gap-1.5 px-3 min-h-11 py-1.5 rounded-lg bg-accent text-white text-xs cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Gửi Admin duyệt xuất bản</span>
                </button>
              )}
            </div>
          );
        })}
      </div>

      {/* Slots Management */}
      <div className="rounded-xl border border-border-warm bg-surface p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-display font-bold text-lg text-ink flex items-center gap-2">
            <Calendar className="w-5 h-5 text-accent" />
            <span>Quản lý khung giờ (Suất trải nghiệm)</span>
          </h3>
          <button
            type="button"
            onClick={() => setShowRecurring((v) => !v)}
            className="text-xs font-medium text-accent underline cursor-pointer"
          >
            {showRecurring ? 'Đóng lịch định kỳ' : '+ Tạo lịch lặp theo tuần'}
          </button>
        </div>

        <form onSubmit={handleCreateSlot} className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
          <select
            value={slotTourId || tours[0]?.id || ''}
            onChange={(e) => setSlotTourId(e.target.value)}
            className="sm:col-span-2 h-11 px-3 rounded-lg bg-canvas border border-border text-xs"
          >
            {tours.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </select>
          <input
            type="date"
            value={slotDate}
            onChange={(e) => setSlotDate(e.target.value)}
            className="h-11 px-3 rounded-lg bg-canvas border border-border text-xs"
          />
          <input
            type="time"
            value={slotTime}
            onChange={(e) => setSlotTime(e.target.value)}
            className="h-11 px-3 rounded-lg bg-canvas border border-border text-xs"
          />
          <div className="flex gap-2">
            <input
              type="number"
              min={1}
              max={100}
              value={slotCapacity}
              onChange={(e) => setSlotCapacity(Number(e.target.value) || 1)}
              className="w-16 h-11 px-2 rounded-lg bg-canvas border border-border font-mono text-xs"
            />
            <button
              type="submit"
              className="flex-1 h-11 rounded-lg bg-accent text-white text-xs font-medium cursor-pointer"
            >
              Mở suất
            </button>
          </div>
        </form>

        {showRecurring && (
          <RecurringSlotForm
            tours={tours}
            onGenerate={async (inp) => {
              setSlotError(null);
              try {
                await createRecurringProviderSlots(inp);
                setShowRecurring(false);
              } catch (err) {
                setSlotError(err instanceof Error ? err.message : 'Không thể tạo lịch suất.');
              }
            }}
            onClose={() => setShowRecurring(false)}
          />
        )}

        {slotError && (
          <p role="alert" className="text-xs text-danger-strong bg-danger-soft px-3 py-2 rounded-lg">
            {slotError}
          </p>
        )}

        <div className="divide-y divide-parchment text-xs">
          {slots.map((s) => {
            const tour = tours.find((t) => t.id === s.tourId);
            return (
              <div key={s.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold text-ink">{tour?.title}</span>
                  <span className="text-ink-muted ml-2">
                    {formatSlotDate(s.date)} · {s.startTime} · Đã đặt {s.bookedSeats}/{s.capacity}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => updateSlotCapacity(s.id, -1)}
                    className="px-2 min-h-11 py-1 rounded border border-border cursor-pointer"
                  >
                    -1 chỗ
                  </button>
                  <button
                    type="button"
                    onClick={() => updateSlotCapacity(s.id, 1)}
                    className="px-2 min-h-11 py-1 rounded border border-border cursor-pointer"
                  >
                    +1 chỗ
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleSlotLocked(s.id)}
                    className="inline-flex items-center gap-1 px-2.5 min-h-11 py-1 rounded border border-border cursor-pointer"
                  >
                    {s.isLocked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                    <span>{s.isLocked ? 'Mở khóa' : 'Khóa suất'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
