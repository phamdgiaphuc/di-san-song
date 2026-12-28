import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  Eye,
  EyeOff,
  Info,
  Lock,
  Pencil,
  Plus,
  Send,
  Sparkles,
  Unlock,
  Upload,
} from 'lucide-react';
import { aiTourDraft } from '../../api/client';
import { useApp } from '../../context/AppContext';
import type { CreateRecurringSlotsInput, CreateSlotInput } from '../../context/appTypes';
import { CRAFT_CATEGORIES, type CraftCategory, type Tour, type TourSlot } from '../../types/domain';
import { formatDuration, formatSlotDate, formatVND } from '../../utils/business';
import { parseTourHighlights } from '../../utils/tourHelpers';
import {
  PROVIDER_OPEN_SLOT_POLICY_NOTICE,
  canProviderEditExpiredSlot,
  canProviderToggleSlotLock,
  formatVnDateTimeParts,
  getDefaultRescheduleSlotDateTime,
  getMinRescheduleSlotDate,
  getVnDateString,
  isSlotCompleted,
  isSlotExpired,
  parseSlotStartDate,
  validateProviderSlotReschedule,
} from '../../utils/workflow';
import { CraftImage } from '../HeritageVisuals';
import { RecurringSlotForm } from './RecurringSlotForm';
import { FilterTabs, Modal, ScrollableArea, StatusBadge } from '../ui/DesignSystem';

type SlotStatusFilter = 'all' | 'upcoming' | 'past';

const WEEKDAY_SHORT: Record<number, string> = {
  0: 'CN',
  1: 'T2',
  2: 'T3',
  3: 'T4',
  4: 'T5',
  5: 'T6',
  6: 'T7',
};

type PendingOpenSlot =
  | { kind: 'single'; tourTitle: string; payload: CreateSlotInput }
  | { kind: 'recurring'; tourTitle: string; payload: CreateRecurringSlotsInput };

const TOUR_STATUS_BADGE: Record<Tour['status'], { label: string; cls: string }> = {
  draft: { label: 'Bản nháp', cls: 'bg-parchment text-ink-muted' },
  pending_review: { label: 'Chờ Hội đồng duyệt', cls: 'bg-warning-soft text-warning-strong' },
  published: { label: 'Đang phát hành', cls: 'bg-success-soft text-success-strong' },
  suspended: { label: 'Tạm đình chỉ', cls: 'bg-danger-soft text-danger' },
  archived: { label: 'Đã lưu trữ', cls: 'bg-neutral-soft text-neutral' },
  rejected: { label: 'Bị từ chối (chờ xóa)', cls: 'bg-danger-soft text-danger' },
  deleted: { label: 'Đã xóa', cls: 'bg-danger-soft text-danger' },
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
    aiStatus,
    createProviderTour,
    updateProviderTour,
    submitTourForReview,
    toggleTourActive,
    uploadTourImage,
    createProviderSlot,
    createRecurringProviderSlots,
    toggleSlotLocked,
    updateSlotCapacity,
    rescheduleProviderSlot,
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
  const [savingTour, setSavingTour] = useState(false);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);
  const [tourError, setTourError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showAiDraftBox, setShowAiDraftBox] = useState(false);
  const [aiNotes, setAiNotes] = useState('');
  const [aiDrafting, setAiDrafting] = useState(false);
  const [aiNotice, setAiNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const slotEligibleTours = useMemo(
    () =>
      tours.filter(
        (t) =>
          t.status !== 'archived' &&
          t.status !== 'suspended' &&
          t.status !== 'rejected' &&
          t.status !== 'deleted'
      ),
    [tours]
  );

  const [slotTourId, setSlotTourId] = useState(slotEligibleTours[0]?.id || '');
  const [slotDate, setSlotDate] = useState(() => getVnDateString(1));
  const [slotTime, setSlotTime] = useState('09:00');
  const [slotCapacity, setSlotCapacity] = useState('12');
  const [showRecurring, setShowRecurring] = useState(false);
  const [creatingSlot, setCreatingSlot] = useState(false);
  const [creatingRecurring, setCreatingRecurring] = useState(false);
  const [slotError, setSlotError] = useState<string | null>(null);
  const [pendingOpenSlot, setPendingOpenSlot] = useState<PendingOpenSlot | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [rescheduleTarget, setRescheduleTarget] = useState<TourSlot | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleTime, setRescheduleTime] = useState('');
  const [rescheduleCapacity, setRescheduleCapacity] = useState('');
  const [rescheduleError, setRescheduleError] = useState<string | null>(null);
  const [reschedulingSlot, setReschedulingSlot] = useState(false);
  const [slotFilter, setSlotFilter] = useState<SlotStatusFilter>('all');

  const savingTourRef = useRef(false);
  const creatingSlotRef = useRef(false);
  const tourCreateIdemRef = useRef<{ sig: string; key: string } | null>(null);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const selectedSlotTour =
    slotEligibleTours.find((t) => t.id === slotTourId) || slotEligibleTours[0];

  useEffect(() => {
    if (
      slotEligibleTours.length > 0 &&
      !slotEligibleTours.some((t) => t.id === slotTourId)
    ) {
      setSlotTourId(slotEligibleTours[0].id);
    }
  }, [slotEligibleTours, slotTourId]);

  useEffect(() => {
    if (!selectedSlotTour) return;
    setSlotCapacity((prev) => {
      const n = Number(prev);
      if (!Number.isFinite(n) || n < 1) {
        return String(Math.min(12, selectedSlotTour.maxCapacity));
      }
      if (n > selectedSlotTour.maxCapacity) {
        return String(selectedSlotTour.maxCapacity);
      }
      return prev;
    });
  }, [selectedSlotTour?.id, selectedSlotTour?.maxCapacity]);

  const editingTour = editingTourId ? tours.find((t) => t.id === editingTourId) || null : null;
  const isProviderApproved = currentProvider?.verificationStatus === 'approved';

  const slotStatusCounts = useMemo(() => {
    const nowDate = new Date(nowMs);
    let upcoming = 0;
    let past = 0;
    for (const s of slots) {
      if (isSlotExpired(s, nowDate)) past += 1;
      else upcoming += 1;
    }
    return { all: slots.length, upcoming, past };
  }, [slots, nowMs]);

  const filteredSlots = useMemo(() => {
    if (slotFilter === 'all') return slots;
    const nowDate = new Date(nowMs);
    return slots.filter((s) => {
      const expired = isSlotExpired(s, nowDate);
      return slotFilter === 'past' ? expired : !expired;
    });
  }, [slots, slotFilter, nowMs]);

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
    setShowAiDraftBox(false);
    setAiNotes('');
    setAiNotice(null);
    tourCreateIdemRef.current = null;
    setShowTourForm(true);
  };

  const handleAiGenerateDraft = async () => {
    const cleanNotes = aiNotes.trim();
    if (!cleanNotes) {
      setAiNotice({ ok: false, text: 'Vui lòng nhập vài dòng ghi chú về trải nghiệm để AI gợi ý.' });
      return;
    }
    setAiDrafting(true);
    setAiNotice(null);
    try {
      const parsedDur = Number(duration);
      const parsedCap = Number(capacity);
      const draft = await aiTourDraft({
        notes: cleanNotes,
        craft,
        duration_minutes:
          Number.isInteger(parsedDur) && parsedDur >= 15 && parsedDur <= 1440
            ? parsedDur
            : undefined,
        max_guests:
          Number.isInteger(parsedCap) && parsedCap >= 1 && parsedCap <= 200
            ? parsedCap
            : undefined,
      });
      if (draft.title) setTitle(draft.title);
      const parts: string[] = [];
      if (draft.short_description) parts.push(draft.short_description);
      if (draft.description) parts.push(draft.description);
      if (draft.itinerary && draft.itinerary.length > 0) {
        parts.push(
          'Lịch trình gợi ý:\n' +
            draft.itinerary.map((it) => `- ${it.time}: ${it.activity}`).join('\n')
        );
      }
      if (draft.what_to_bring && draft.what_to_bring.length > 0) {
        parts.push('Nên mang theo:\n' + draft.what_to_bring.map((w) => `- ${w}`).join('\n'));
      }
      if (parts.length > 0) setDesc(parts.join('\n\n'));
      if (draft.highlights && draft.highlights.length > 0) {
        setHighlightsText(draft.highlights.join('\n'));
      }
      setAiNotice({
        ok: true,
        text: 'Đã điền bản nháp gợi ý từ AI. Bạn hãy kiểm tra, chỉnh sửa trước khi lưu và gửi duyệt.',
      });
      setShowAiDraftBox(false);
    } catch (err) {
      setAiNotice({
        ok: false,
        text: err instanceof Error ? err.message : 'Trợ lý AI tạm hết lượt, vui lòng thử lại sau.',
      });
    } finally {
      setAiDrafting(false);
    }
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
    if (savingTourRef.current || uploading) return;
    setTourError(null);
    setActionMsg(null);
    const cleanTitle = title.trim();
    const cleanDesc = desc.trim();
    const parsedPrice = Number(price);
    const parsedDuration = Number(duration);
    const parsedCapacity = Number(capacity);

    if (cleanTitle.length < 3) {
      setTourError('Tên trải nghiệm cần có ít nhất 3 ký tự.');
      return;
    }
    if (cleanDesc.length < 5) {
      setTourError('Mô tả chi tiết cần có ít nhất 5 ký tự.');
      return;
    }
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0 || !Number.isInteger(parsedPrice)) {
      setTourError('Giá trải nghiệm phải là số nguyên dương (VND), lớn hơn 0.');
      return;
    }
    if (!Number.isInteger(parsedDuration) || parsedDuration < 1 || parsedDuration > 720) {
      setTourError('Thời lượng phải là số nguyên từ 1 đến 720 phút.');
      return;
    }
    if (!Number.isInteger(parsedCapacity) || parsedCapacity < 1 || parsedCapacity > 100) {
      setTourError('Sức chứa tối đa phải là số nguyên từ 1 đến 100 khách.');
      return;
    }

    const highlights = parseTourHighlights(highlightsText);
    const payload = {
      title: cleanTitle,
      craft,
      durationMinutes: parsedDuration,
      pricePerPerson: parsedPrice,
      maxCapacity: parsedCapacity,
      description: cleanDesc,
      highlights,
      imageUrl: imageUrl || undefined,
      submitForReview: isProviderApproved,
    };

    let idemKey: string | undefined;
    if (!editingTourId) {
      const sig = JSON.stringify(payload);
      if (!tourCreateIdemRef.current || tourCreateIdemRef.current.sig !== sig) {
        const rand =
          typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
            : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
        tourCreateIdemRef.current = { sig, key: `tour-${rand}` };
      }
      idemKey = tourCreateIdemRef.current.key;
    }

    savingTourRef.current = true;
    setSavingTour(true);
    try {
      const res = editingTourId
        ? await updateProviderTour({ ...payload, tourId: editingTourId })
        : await createProviderTour({ ...payload, idempotencyKey: idemKey });

      if (res.ok === false && 'error' in res) {
        setTourError(res.error);
        return;
      }
      tourCreateIdemRef.current = null;
      setShowTourForm(false);
      setActionMsg({
        ok: true,
        text: editingTourId
          ? editingTour &&
            (editingTour.status === 'published' || editingTour.status === 'suspended')
            ? 'Đã gửi bản cập nhật tour. Tour đang ở trạng thái chờ Admin duyệt và tạm ẩn khỏi khách hàng.'
            : 'Đã lưu thay đổi bản nháp trải nghiệm.'
          : isProviderApproved
            ? 'Đã tạo tour mới và gửi Hội đồng kiểm duyệt.'
            : 'Đã lưu bản nháp trải nghiệm mới.',
      });
    } finally {
      savingTourRef.current = false;
      setSavingTour(false);
    }
  };

  const handleToggleTourActive = async (tourId: string) => {
    if (busyActionId) return;
    setBusyActionId(`toggle-${tourId}`);
    setActionMsg(null);
    try {
      await toggleTourActive(tourId);
    } catch (err) {
      setActionMsg({
        ok: false,
        text: err instanceof Error ? err.message : 'Không thể thay đổi trạng thái hiển thị tour.',
      });
    } finally {
      setBusyActionId(null);
    }
  };

  const handleSubmitTourForReview = async (tourId: string) => {
    if (busyActionId) return;
    setBusyActionId(`submit-${tourId}`);
    setActionMsg(null);
    try {
      const res = await submitTourForReview(tourId);
      if (!res.ok) {
        setActionMsg({ ok: false, text: res.error || 'Không thể gửi duyệt tour.' });
      } else {
        setActionMsg({ ok: true, text: 'Đã gửi tour cho Admin kiểm duyệt.' });
      }
    } finally {
      setBusyActionId(null);
    }
  };

  const handleCreateSlot = (e: React.FormEvent) => {
    e.preventDefault();
    if (creatingSlotRef.current) return;
    const targetTour = selectedSlotTour;
    if (!targetTour) return;
    setSlotError(null);
    setActionMsg(null);
    if (!slotDate.trim()) {
      setSlotError('Vui lòng chọn ngày mở suất.');
      return;
    }
    if (!slotTime.trim()) {
      setSlotError('Vui lòng chọn giờ bắt đầu.');
      return;
    }
    const plannedStart = parseSlotStartDate({ date: slotDate, startTime: slotTime });
    if (Number.isNaN(plannedStart.getTime())) {
      setSlotError('Ngày hoặc giờ của suất không hợp lệ.');
      return;
    }
    if (plannedStart.getTime() <= Date.now()) {
      setSlotError('Không thể tạo suất trong quá khứ.');
      return;
    }
    const rawCap = slotCapacity.trim();
    const parsedCap = Number(rawCap);
    const maxCap = targetTour.maxCapacity || 100;
    if (!rawCap || !Number.isInteger(parsedCap) || parsedCap < 1 || parsedCap > maxCap) {
      setSlotError(`Số chỗ mỗi suất phải là số nguyên từ 1 đến ${maxCap}.`);
      return;
    }
    setPendingOpenSlot({
      kind: 'single',
      tourTitle: targetTour.title,
      payload: {
        tourId: targetTour.id,
        date: slotDate,
        startTime: slotTime,
        capacity: parsedCap,
      },
    });
  };

  const handleConfirmOpenSlot = async () => {
    if (!pendingOpenSlot || creatingSlotRef.current) return;
    creatingSlotRef.current = true;
    setSlotError(null);
    setActionMsg(null);
    if (pendingOpenSlot.kind === 'single') {
      setCreatingSlot(true);
      try {
        const { date, startTime, capacity: cap } = pendingOpenSlot.payload;
        await createProviderSlot(pendingOpenSlot.payload);
        setPendingOpenSlot(null);
        setActionMsg({
          ok: true,
          text: `Đã mở suất mới (${formatSlotDate(date)} · ${startTime}, ${cap} chỗ).`,
        });
      } catch (err) {
        setPendingOpenSlot(null);
        setSlotError(err instanceof Error ? err.message : 'Không thể mở suất.');
      } finally {
        creatingSlotRef.current = false;
        setCreatingSlot(false);
      }
      return;
    }

    setCreatingRecurring(true);
    try {
      const created = await createRecurringProviderSlots(pendingOpenSlot.payload);
      setPendingOpenSlot(null);
      if (created.length === 0) {
        setSlotError(
          'Không có suất mới nào được tạo (các ngày đã chọn trùng lịch cũ, đã qua hoặc không rơi vào thứ đã chọn).'
        );
        return;
      }
      setShowRecurring(false);
      setActionMsg({
        ok: true,
        text: `Đã tạo thành công ${created.length} suất trải nghiệm mới.`,
      });
    } catch (err) {
      setPendingOpenSlot(null);
      setSlotError(err instanceof Error ? err.message : 'Không thể tạo lịch suất.');
    } finally {
      creatingSlotRef.current = false;
      setCreatingRecurring(false);
    }
  };

  const openRescheduleModal = (slot: TourSlot) => {
    const nowDate = new Date();
    setNowMs(nowDate.getTime());
    const defaults = getDefaultRescheduleSlotDateTime(slot, nowDate);
    setRescheduleTarget(slot);
    setRescheduleDate(defaults.date);
    setRescheduleTime(defaults.startTime);
    setRescheduleCapacity(String(slot.capacity));
    setRescheduleError(null);
  };

  const handleConfirmReschedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rescheduleTarget || reschedulingSlot) return;
    setRescheduleError(null);
    setSlotError(null);
    setActionMsg(null);

    const targetTour = tours.find((t) => t.id === rescheduleTarget.tourId);
    const nowDate = new Date();
    const check = validateProviderSlotReschedule(
      rescheduleTarget,
      rescheduleDate.trim(),
      rescheduleTime.trim(),
      nowDate,
      targetTour?.durationMinutes ?? 120
    );
    if (!check.valid) {
      setRescheduleError(check.error || 'Thời gian dời lịch không hợp lệ.');
      return;
    }

    const maxCap = targetTour?.maxCapacity || 100;
    const rawCap = rescheduleCapacity.trim();
    const parsedCap = Number(rawCap);
    if (!rawCap || !Number.isInteger(parsedCap) || parsedCap < 1 || parsedCap > maxCap) {
      setRescheduleError(`Số chỗ mỗi suất phải là số nguyên từ 1 đến ${maxCap}.`);
      return;
    }

    setReschedulingSlot(true);
    try {
      await rescheduleProviderSlot({
        slotId: rescheduleTarget.id,
        date: rescheduleDate.trim(),
        startTime: rescheduleTime.trim(),
        capacity: parsedCap,
      });
      setRescheduleTarget(null);
      setActionMsg({
        ok: true,
        text: `Đã dời lịch suất sang ${formatSlotDate(rescheduleDate.trim())} · ${rescheduleTime.trim()} (${parsedCap} chỗ).`,
      });
    } catch (err) {
      setRescheduleError(err instanceof Error ? err.message : 'Không thể dời lịch suất.');
    } finally {
      setReschedulingSlot(false);
    }
  };

  const handleUpdateSlotCapacity = async (slotId: string, delta: number) => {
    if (busyActionId) return;
    setBusyActionId(`slot-${slotId}`);
    setSlotError(null);
    try {
      await updateSlotCapacity(slotId, delta);
    } catch (err) {
      setSlotError(err instanceof Error ? err.message : 'Không thể điều chỉnh sức chứa suất.');
    } finally {
      setBusyActionId(null);
    }
  };

  const handleToggleSlotLocked = async (slotId: string) => {
    if (busyActionId) return;
    setBusyActionId(`slot-${slotId}`);
    setSlotError(null);
    try {
      await toggleSlotLocked(slotId);
    } catch (err) {
      setSlotError(err instanceof Error ? err.message : 'Không thể khóa/mở khóa suất.');
    } finally {
      setBusyActionId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-xl text-ink">
            Danh mục trải nghiệm tại xưởng ({tours.length})
          </h2>
          <p className="text-xs text-ink-muted mt-0.5">
            Thiết kế nội dung buổi thực hành và gửi Hội đồng kiểm duyệt xuất bản.
          </p>
        </div>
        <button
          type="button"
          disabled={!isProviderApproved}
          onClick={startCreate}
          title={!isProviderApproved ? 'Hồ sơ làng nghề cần được Admin duyệt trước khi tạo tour' : undefined}
          className="px-4 min-h-11 py-2 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
        >
          <Plus className="w-4 h-4" />
          <span>Thiết kế trải nghiệm mới</span>
        </button>
      </div>

      {actionMsg && (
        <p
          role="status"
          className={`text-xs font-medium px-3.5 py-2.5 rounded-xl border ${
            actionMsg.ok
              ? 'text-success-strong bg-success-soft border-success-border'
              : 'text-danger bg-danger-soft border-danger-border'
          }`}
        >
          {actionMsg.text}
        </p>
      )}

      {/* Tour Authoring Form */}
      {showTourForm && (
        <form
          onSubmit={handleSaveTour}
          className="rounded-3xl border border-accent bg-surface p-6 space-y-4 shadow-[var(--shadow-card)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-border-warm">
            <h3 className="font-display font-bold text-lg text-ink">
              {editingTourId ? 'Chỉnh sửa nội dung trải nghiệm' : 'Thêm trải nghiệm thủ công mới'}
            </h3>
            <div className="flex items-center gap-3">
              {aiStatus.enabled && currentProvider?.verificationStatus === 'approved' && (
                <button
                  type="button"
                  onClick={() => setShowAiDraftBox((v) => !v)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-accent-soft border border-accent-border text-accent text-xs font-semibold hover:bg-accent/15 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Gợi ý bằng AI</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowTourForm(false)}
                className="text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
              >
                Đóng
              </button>
            </div>
          </div>

          {editingTour && (editingTour.status === 'published' || editingTour.status === 'suspended') && (
            <div className="rounded-2xl border border-warning-border bg-warning-soft p-3.5 text-xs text-warning-strong flex items-start gap-2">
              <Info className="w-4 h-4 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Khi lưu cập nhật, tour sẽ chuyển về trạng thái <strong>Chờ duyệt</strong> và tạm ẩn
                khỏi giao diện khách hàng cho đến khi Admin phê duyệt (nếu bị từ chối, tour giữ
                nguyên thông tin ban đầu).
              </p>
            </div>
          )}

          {aiNotice && (
            <p
              role="status"
              className={`text-xs font-medium px-3.5 py-2.5 rounded-xl border ${
                aiNotice.ok
                  ? 'text-success-strong bg-success-soft border-success/30'
                  : 'text-warning-strong bg-warning-soft border-warning-border'
              }`}
            >
              {aiNotice.text}
            </p>
          )}

          {showAiDraftBox && (
            <div className="rounded-2xl border border-accent-border bg-cream/80 p-4 space-y-2.5">
              <label className="block text-xs font-semibold text-ink">
                Ghi chú nhanh về buổi trải nghiệm (sản phẩm, độ tuổi, hoạt động chính...)
              </label>
              <textarea
                rows={2}
                maxLength={1000}
                value={aiNotes}
                onChange={(e) => setAiNotes(e.target.value)}
                placeholder="VD: Buổi học làm gốm men lam 2 tiếng cho gia đình có trẻ em, nặn tay và vẽ hoa văn, tặng 1 chén nung gửi sau..."
                className="w-full p-2.5 rounded-xl bg-surface border border-border text-xs text-ink"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={aiDrafting}
                  onClick={() => void handleAiGenerateDraft()}
                  className="px-3.5 h-9 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-60 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>{aiDrafting ? 'Đang soạn bản nháp...' : 'Tạo bản nháp vào biểu mẫu'}</span>
                </button>
                <span className="text-[11px] text-ink-muted">
                  Nội dung vẫn phải qua Admin duyệt trước khi hiển thị.
                </span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-ink mb-1">
                Tên buổi trải nghiệm *
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="VD: Tự tay chuốt bình gốm men lam cổ truyền"
                className="w-full h-11 px-3.5 rounded-xl bg-canvas border border-border text-sm text-ink"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                Nhóm nghề *
              </label>
              <select
                value={craft}
                onChange={(e) => setCraft(e.target.value as CraftCategory)}
                className="w-full h-11 px-3 rounded-xl bg-canvas border border-border text-sm text-ink"
              >
                {CRAFT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                Học phí / khách (VND) *
              </label>
              <input
                type="number"
                min={1}
                step={1}
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="250000"
                className="w-full h-11 px-3 rounded-xl bg-canvas border border-border font-mono text-sm text-ink"
              />
              {Number.isFinite(Number(price)) && Number(price) > 0 ? (
                <p
                  className="mt-1 text-[11px] font-mono font-semibold text-moss tabular-nums"
                  aria-live="polite"
                >
                  = {formatVND(Number(price))} / khách
                </p>
              ) : (
                <p className="mt-1 text-[11px] text-ink-muted">Nhập giá hiển thị theo VND.</p>
              )}
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                Thời lượng (phút) *
              </label>
              <input
                type="number"
                min={1}
                max={720}
                required
                value={duration}
                onChange={(e) => setDuration(e.target.value)}
                placeholder="120"
                className="w-full h-11 px-3 rounded-xl bg-canvas border border-border font-mono text-sm text-ink"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink mb-1">
                Sĩ số tối đa / suất *
              </label>
              <input
                type="number"
                min={1}
                max={100}
                required
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                placeholder="12"
                className="w-full h-11 px-3 rounded-xl bg-canvas border border-border font-mono text-sm text-ink"
              />
            </div>

            <div className="flex items-end">
              <label className="w-full h-11 inline-flex items-center justify-center gap-2 px-3 rounded-xl border border-border bg-canvas hover:border-accent text-xs font-semibold text-ink cursor-pointer">
                <Upload className="w-4 h-4 text-accent" />
                <span>{uploading ? 'Đang tải ảnh...' : 'Tải ảnh đại diện'}</span>
                <input type="file" accept="image/*" onChange={handleImageFile} className="hidden" />
              </label>
            </div>

            <div className="sm:col-span-2 lg:col-span-4">
              <label className="block text-xs font-semibold text-ink mb-1">
                Mô tả chi tiết câu chuyện &amp; hoạt động *
              </label>
              <textarea
                rows={3}
                required
                value={desc}
                onChange={(e) => setDesc(e.target.value)}
                placeholder="Giới thiệu quy trình thực hành cùng nghệ nhân..."
                className="w-full p-3 rounded-xl bg-canvas border border-border text-sm text-ink"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-3">
              <label className="block text-xs font-semibold text-ink mb-1">
                Điểm nổi bật (mỗi dòng 1 hoạt động chính)
              </label>
              <textarea
                rows={3}
                value={highlightsText}
                onChange={(e) => setHighlightsText(e.target.value)}
                placeholder="Nghệ nhân hướng dẫn 1-1 trên bàn xoay&#10;Tặng 1 sản phẩm nung men mang về"
                className="w-full p-3 rounded-xl bg-canvas border border-border text-xs text-ink"
              />
            </div>

            <div className="rounded-2xl overflow-hidden border border-border-warm bg-parchment aspect-[4/3]">
              <CraftImage src={imageUrl} alt={title || craft} craft={craft} className="w-full h-full object-cover" />
            </div>
          </div>

          {tourError && (
            <p
              role="alert"
              className="text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-2.5 rounded-xl"
            >
              {tourError}
            </p>
          )}

          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="submit"
              disabled={savingTour || uploading}
              className="px-5 min-h-11 py-2.5 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {savingTour ? 'Đang lưu...' : 'Lưu trải nghiệm'}
            </button>
            <button
              type="button"
              disabled={savingTour}
              onClick={() => setShowTourForm(false)}
              className="px-4 min-h-11 py-2.5 rounded-xl border border-border text-xs font-medium text-ink-muted hover:text-ink cursor-pointer"
            >
              Hủy bỏ
            </button>
          </div>
        </form>
      )}

      {/* Tours Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {tours.map((t) => {
          const badge = TOUR_STATUS_BADGE[t.status];
          return (
            <div
              key={t.id}
              className="rounded-2xl border border-border-warm bg-surface overflow-hidden shadow-[var(--shadow-soft)] flex flex-col"
            >
              <div className="flex gap-4 p-4 sm:p-5">
                <div className="w-24 h-24 rounded-xl overflow-hidden border border-border-warm bg-parchment shrink-0">
                  <CraftImage
                    src={t.imageUrl}
                    alt={t.title}
                    craft={t.craft}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${badge.cls}`}>
                      {badge.label}
                    </span>
                    {!t.isActive && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-danger-soft text-danger">
                        Đang ẩn
                      </span>
                    )}
                    {t.hasPendingRevision && (
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-warning-soft text-warning-strong">
                        Bản sửa chờ duyệt
                      </span>
                    )}
                  </div>

                  <h3 className="mt-1.5 font-display font-bold text-lg text-ink leading-snug line-clamp-2">
                    {t.title}
                  </h3>
                  <p className="mt-1 text-xs text-ink-muted">
                    {t.craft} · {formatDuration(t.durationMinutes)} · Tối đa {t.maxCapacity} khách ·{' '}
                    <strong className="font-mono text-accent">{formatVND(t.pricePerPerson)}</strong>
                  </p>
                </div>
              </div>

              {t.reviewNotes && (
                <div className="mx-5 mb-3 text-xs text-warning-strong bg-warning-soft border border-warning-border px-3 py-2 rounded-xl">
                  Ghi chú kiểm duyệt: {t.reviewNotes}
                </div>
              )}

              <div className="mt-auto px-5 py-3 bg-cream/60 border-t border-border-warm flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {t.status !== 'pending_review' &&
                    t.status !== 'rejected' &&
                    t.status !== 'archived' && (
                      <button
                        type="button"
                        onClick={() => startEdit(t)}
                        className="inline-flex items-center gap-1 px-3 min-h-9 py-1.5 rounded-lg border border-border bg-surface hover:border-accent text-xs font-medium text-ink cursor-pointer"
                      >
                        <Pencil className="w-3 h-3 text-accent" />
                        <span>Chỉnh sửa</span>
                      </button>
                    )}
                  {t.status !== 'suspended' &&
                    t.status !== 'archived' &&
                    t.status !== 'rejected' && (
                      <button
                        type="button"
                        disabled={busyActionId === `toggle-${t.id}`}
                        onClick={() => void handleToggleTourActive(t.id)}
                        className="inline-flex items-center gap-1 px-3 min-h-9 py-1.5 rounded-lg border border-border bg-surface hover:border-accent disabled:opacity-50 text-xs font-medium text-ink cursor-pointer"
                      >
                        {t.isActive ? (
                          <>
                            <EyeOff className="w-3 h-3" /> Ẩn tạm
                          </>
                        ) : (
                          <>
                            <Eye className="w-3 h-3 text-success" /> Hiện lại
                          </>
                        )}
                      </button>
                    )}
                </div>

                {t.status === 'draft' && isProviderApproved && (
                  <button
                    type="button"
                    disabled={busyActionId === `submit-${t.id}`}
                    onClick={() => void handleSubmitTourForReview(t.id)}
                    className="inline-flex items-center gap-1.5 px-3 min-h-9 py-1.5 rounded-lg bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Gửi duyệt xuất bản</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Slots Schedule Management */}
      <div className="rounded-2xl border border-border-warm bg-surface p-5 sm:p-6 space-y-5 shadow-[var(--shadow-soft)]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-bold text-lg text-ink flex items-center gap-2">
              <Calendar className="w-5 h-5 text-accent" />
              <span>Quản lý lịch mở xưởng ({slots.length} suất)</span>
            </h3>
            <p className="text-xs text-ink-muted mt-0.5">
              Mở từng suất lẻ hoặc sinh tự động lịch lặp hàng tuần theo múi giờ Việt Nam (UTC+7).
            </p>
          </div>
          <button
            type="button"
            onClick={() => setShowRecurring((v) => !v)}
            className="px-3.5 py-2 rounded-xl border border-moss-border bg-moss-soft text-xs font-semibold text-moss hover:bg-moss hover:text-white transition-colors cursor-pointer"
          >
            {showRecurring ? 'Đóng lịch định kỳ' : '+ Tạo lịch lặp theo tuần'}
          </button>
        </div>

        <form onSubmit={handleCreateSlot} className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end p-4 rounded-2xl bg-canvas border border-border-warm">
          <div className="sm:col-span-5">
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">
              Trải nghiệm
            </label>
            <select
              value={slotTourId || slotEligibleTours[0]?.id || ''}
              onChange={(e) => setSlotTourId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-surface border border-border text-xs text-ink"
            >
              {slotEligibleTours.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>
          <div className="sm:col-span-3">
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">
              Ngày mở suất
            </label>
            <input
              type="date"
              value={slotDate}
              onChange={(e) => setSlotDate(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-surface border border-border font-mono text-xs text-ink"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold text-ink-muted mb-1">
              Giờ bắt đầu
            </label>
            <input
              type="time"
              value={slotTime}
              onChange={(e) => setSlotTime(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-surface border border-border font-mono text-xs text-ink"
            />
          </div>
          <div className="sm:col-span-2 flex gap-2">
            <div className="w-20">
              <label className="block text-[11px] font-semibold text-ink-muted mb-1">
                Số chỗ
              </label>
              <input
                type="number"
                min={1}
                max={selectedSlotTour?.maxCapacity || 100}
                value={slotCapacity}
                onChange={(e) => setSlotCapacity(e.target.value)}
                className="w-full h-10 px-2 rounded-xl bg-surface border border-border font-mono text-xs text-ink text-center"
              />
            </div>
            <button
              type="submit"
              disabled={creatingSlot || slotEligibleTours.length === 0}
              className="flex-1 h-10 self-end rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {creatingSlot ? '...' : 'Mở'}
            </button>
          </div>
        </form>

        {showRecurring && (
          <RecurringSlotForm
            tours={slotEligibleTours}
            initialTourId={selectedSlotTour?.id}
            submitting={creatingRecurring}
            onGenerate={(inp) => {
              if (creatingRecurring || creatingSlotRef.current) return;
              const targetTour = slotEligibleTours.find((t) => t.id === inp.tourId);
              setSlotError(null);
              setActionMsg(null);
              setPendingOpenSlot({
                kind: 'recurring',
                tourTitle: targetTour?.title || 'Trải nghiệm tại xưởng',
                payload: inp,
              });
            }}
            onClose={() => setShowRecurring(false)}
          />
        )}

        {slotError && (
          <p
            role="alert"
            className="text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-2.5 rounded-xl"
          >
            {slotError}
          </p>
        )}

        <FilterTabs<SlotStatusFilter>
          items={[
            { id: 'all', label: 'Tất cả', count: slotStatusCounts.all },
            { id: 'upcoming', label: 'Sắp mở', count: slotStatusCounts.upcoming },
            { id: 'past', label: 'Đã qua', count: slotStatusCounts.past },
          ]}
          value={slotFilter}
          onChange={setSlotFilter}
          variant="moss"
          tone="surface"
          ariaLabel="Lọc lịch mở xưởng theo thời gian"
        />

        <ScrollableArea
          maxHeightClass="max-h-[440px]"
          tone="surface"
          ariaLabel="Danh sách lịch mở xưởng"
        >
          {filteredSlots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-canvas py-8 text-center text-xs text-ink-muted">
              Không có suất nào trong nhóm này.
            </div>
          ) : (
            <div className="space-y-2.5 text-xs">
              {filteredSlots.map((s) => {
                const nowDate = new Date(nowMs);
                const tour = tours.find((t) => t.id === s.tourId);
                const fillPct = Math.min(100, Math.round((s.bookedSeats / Math.max(1, s.capacity)) * 100));
                const remainingSeats = Math.max(0, s.capacity - s.bookedSeats);
                const durationMin = tour?.durationMinutes ?? 120;
                const expired = isSlotExpired(s, nowDate);
                const completed = isSlotCompleted(s, nowDate, durationMin);
                const tourAllowsSlotEdit =
                  !tour ||
                  (tour.status !== 'archived' &&
                    tour.status !== 'suspended' &&
                    tour.status !== 'rejected' &&
                    tour.status !== 'deleted');
                const canEditExpired =
                  tourAllowsSlotEdit && canProviderEditExpiredSlot(s, nowDate, durationMin);
                const canLock = canProviderToggleSlotLock(s, nowDate);
                return (
                  <div
                    key={s.id}
                    className="rounded-2xl border border-border-warm bg-canvas p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-border-strong/80 transition-colors"
                  >
                    <div className="space-y-2 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-ink">{tour?.title}</span>
                        {s.status === 'cancelled' ? (
                          <StatusBadge tone="danger">Đã hủy</StatusBadge>
                        ) : completed ? (
                          <StatusBadge tone="success">Đã hoàn thành</StatusBadge>
                        ) : expired && s.bookedSeats === 0 ? (
                          <StatusBadge tone="crimson">Hết hạn · Chưa có khách</StatusBadge>
                        ) : expired ? (
                          <StatusBadge tone="neutral">Đã bắt đầu</StatusBadge>
                        ) : s.isLocked ? (
                          <StatusBadge tone="warning">Tạm khóa</StatusBadge>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-muted">
                        <span className="font-mono">
                          {formatSlotDate(s.date)} · {s.startTime}
                        </span>
                        <span className="font-mono font-semibold text-ink tabular-nums">
                          Đã đặt {s.bookedSeats}/{s.capacity}
                        </span>
                        <span
                          className={`font-mono font-semibold tabular-nums ${
                            remainingSeats === 0 ? 'text-danger' : 'text-moss'
                          }`}
                        >
                          {remainingSeats === 0 ? 'Hết chỗ' : `Còn ${remainingSeats} chỗ`}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 max-w-xs">
                        <div
                          className="h-2 flex-1 rounded-full bg-surface-muted overflow-hidden border border-border-warm"
                          role="progressbar"
                          aria-valuenow={fillPct}
                          aria-valuemin={0}
                          aria-valuemax={100}
                          aria-label={`Tỷ lệ lấp đầy suất ${s.startTime}: ${s.bookedSeats}/${s.capacity} chỗ`}
                        >
                          <div
                            className={`h-full rounded-full transition-all duration-300 ${
                              fillPct >= 100 ? 'bg-accent' : 'bg-moss'
                            }`}
                            style={{ width: `${fillPct}%` }}
                          />
                        </div>
                        <span className="text-[11px] font-mono text-ink-muted tabular-nums">
                          {fillPct}%
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      {canEditExpired ? (
                        <>
                          <button
                            type="button"
                            disabled={
                              busyActionId === `slot-${s.id}` ||
                              s.capacity <= Math.max(1, s.bookedSeats)
                            }
                            onClick={() => void handleUpdateSlotCapacity(s.id, -1)}
                            aria-label={`Giảm 1 chỗ suất ${s.startTime} ngày ${s.date}`}
                            className="px-2.5 min-h-[40px] py-1 rounded-lg border border-border bg-surface hover:border-accent disabled:opacity-50 font-mono cursor-pointer"
                          >
                            -1 chỗ
                          </button>
                          <button
                            type="button"
                            disabled={
                              busyActionId === `slot-${s.id}` ||
                              s.capacity >= (tour ? tour.maxCapacity : 100)
                            }
                            onClick={() => void handleUpdateSlotCapacity(s.id, 1)}
                            aria-label={`Tăng 1 chỗ suất ${s.startTime} ngày ${s.date}`}
                            className="px-2.5 min-h-[40px] py-1 rounded-lg border border-border bg-surface hover:border-accent disabled:opacity-50 font-mono cursor-pointer"
                          >
                            +1 chỗ
                          </button>
                          <button
                            type="button"
                            disabled={busyActionId === `slot-${s.id}`}
                            onClick={() => openRescheduleModal(s)}
                            aria-label={`Dời lịch suất ${s.startTime} ngày ${s.date}`}
                            className="inline-flex items-center gap-1.5 px-3 min-h-[40px] py-1 rounded-lg border border-accent-border bg-accent-soft text-accent hover:bg-accent hover:text-white text-xs font-semibold disabled:opacity-50 transition-colors cursor-pointer"
                          >
                            <CalendarClock className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>Dời lịch</span>
                          </button>
                        </>
                      ) : canLock ? (
                        <button
                          type="button"
                          disabled={busyActionId === `slot-${s.id}`}
                          onClick={() => void handleToggleSlotLocked(s.id)}
                          aria-label={
                            s.isLocked
                              ? `Mở lại nhận khách cho suất ${s.startTime} ngày ${s.date}`
                              : `Khóa suất ${s.startTime} ngày ${s.date}`
                          }
                          className={`inline-flex items-center gap-1 px-3 min-h-[40px] py-1 rounded-lg border text-xs font-medium disabled:opacity-50 cursor-pointer ${
                            s.isLocked
                              ? 'border-success-border bg-success-soft text-success-strong'
                              : 'border-border bg-surface text-ink hover:border-accent'
                          }`}
                        >
                          {s.isLocked ? (
                            <Unlock className="w-3 h-3" aria-hidden="true" />
                          ) : (
                            <Lock className="w-3 h-3" aria-hidden="true" />
                          )}
                          <span>{s.isLocked ? 'Mở nhận khách' : 'Khóa suất'}</span>
                        </button>
                      ) : (
                        <span className="px-2.5 py-1.5 rounded-lg bg-surface border border-border-warm text-[11px] font-medium text-ink-muted">
                          {s.status === 'cancelled'
                            ? 'Suất đã hủy'
                            : !tourAllowsSlotEdit
                              ? 'Tour không khả dụng'
                              : 'Đã có khách · Không thể sửa'}
                        </span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollableArea>
      </div>

      {/* Confirmation Modal before opening single or recurring slots */}
      <Modal
        open={Boolean(pendingOpenSlot)}
        onClose={() => {
          if (!creatingSlot && !creatingRecurring) setPendingOpenSlot(null);
        }}
        title="Xác nhận mở suất trải nghiệm"
        size="md"
        footer={
          <>
            <button
              type="button"
              disabled={creatingSlot || creatingRecurring}
              onClick={() => setPendingOpenSlot(null)}
              className="px-4 min-h-10 py-2 rounded-xl border border-border bg-surface text-xs font-medium text-ink hover:border-border-strong disabled:opacity-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="button"
              disabled={creatingSlot || creatingRecurring}
              onClick={() => void handleConfirmOpenSlot()}
              className="px-5 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {creatingSlot || creatingRecurring ? 'Đang mở suất...' : 'Tôi đồng ý'}
            </button>
          </>
        }
      >
        {pendingOpenSlot && (
          <div className="space-y-4 text-xs sm:text-sm">
            <div
              role="note"
              className="rounded-2xl border border-warning-border bg-warning-soft p-4 flex items-start gap-3 text-warning-strong"
            >
              <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <p className="leading-relaxed font-medium">{PROVIDER_OPEN_SLOT_POLICY_NOTICE}</p>
            </div>

            <div className="rounded-2xl border border-border-warm bg-canvas p-4 space-y-1.5 text-xs">
              <p className="font-semibold text-ink">{pendingOpenSlot.tourTitle}</p>
              {pendingOpenSlot.kind === 'single' ? (
                <p className="text-ink-muted font-mono">
                  {formatSlotDate(pendingOpenSlot.payload.date)} · {pendingOpenSlot.payload.startTime} ·{' '}
                  {pendingOpenSlot.payload.capacity} chỗ
                </p>
              ) : (
                <div className="text-ink-muted space-y-1">
                  <p className="font-mono">
                    Từ {formatSlotDate(pendingOpenSlot.payload.startDate)} đến{' '}
                    {formatSlotDate(pendingOpenSlot.payload.endDate)} · Giờ {pendingOpenSlot.payload.startTime}
                  </p>
                  <p>
                    Các thứ:{' '}
                    <strong className="text-ink">
                      {pendingOpenSlot.payload.weekdays
                        .map((d) => WEEKDAY_SHORT[d] ?? String(d))
                        .join(', ')}
                    </strong>{' '}
                    · <span className="font-mono text-ink">{pendingOpenSlot.payload.capacity} chỗ/suất</span>
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Reschedule Modal for expired unbooked slots */}
      <Modal
        open={Boolean(rescheduleTarget)}
        onClose={() => {
          if (!reschedulingSlot) setRescheduleTarget(null);
        }}
        title="Dời lịch suất trải nghiệm"
        description="Áp dụng cho suất hết hạn chưa có khách hoặc suất đã hoàn thành."
        size="md"
        footer={
          <>
            <button
              type="button"
              disabled={reschedulingSlot}
              onClick={() => setRescheduleTarget(null)}
              className="px-4 min-h-10 py-2 rounded-xl border border-border bg-surface text-xs font-medium text-ink hover:border-border-strong disabled:opacity-50 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              form="provider-reschedule-slot-form"
              disabled={reschedulingSlot}
              className="px-5 min-h-10 py-2 rounded-xl bg-accent hover:bg-accent-hover disabled:opacity-50 text-white text-xs font-semibold cursor-pointer"
            >
              {reschedulingSlot ? 'Đang cập nhật...' : 'Tôi đồng ý & Dời lịch'}
            </button>
          </>
        }
      >
        {rescheduleTarget && (() => {
          const targetTour = tours.find((t) => t.id === rescheduleTarget.tourId);
          const minDateObj = getMinRescheduleSlotDate(rescheduleTarget, new Date(nowMs));
          const minParts = formatVnDateTimeParts(minDateObj);
          const maxCap = targetTour?.maxCapacity || 100;
          return (
            <form
              id="provider-reschedule-slot-form"
              onSubmit={handleConfirmReschedule}
              className="space-y-4"
            >
              <div className="rounded-2xl border border-border-warm bg-canvas p-3.5 text-xs space-y-1">
                <p className="font-semibold text-ink">{targetTour?.title}</p>
                <p className="text-ink-muted">
                  Lịch cũ:{' '}
                  <span className="font-mono text-ink">
                    {formatSlotDate(rescheduleTarget.date)} · {rescheduleTarget.startTime}
                  </span>{' '}
                  · Đã đặt{' '}
                  <span className="font-mono text-ink">
                    {rescheduleTarget.bookedSeats}/{rescheduleTarget.capacity}
                  </span>
                </p>
                {rescheduleTarget.bookedSeats > 0 && (
                  <p className="text-[11px] text-success-strong pt-0.5">
                    Suất đã hoàn thành. Khi dời sang lịch mới, suất sẽ mở lại với 0 khách đặt và
                    toàn bộ đơn cũ vẫn giữ nguyên lịch sử gốc.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="reschedule-date" className="block text-xs font-semibold text-ink mb-1">
                    Ngày mới *
                  </label>
                  <input
                    id="reschedule-date"
                    type="date"
                    required
                    min={minParts.date}
                    value={rescheduleDate}
                    onChange={(e) => setRescheduleDate(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-xs text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="reschedule-time" className="block text-xs font-semibold text-ink mb-1">
                    Giờ bắt đầu *
                  </label>
                  <input
                    id="reschedule-time"
                    type="time"
                    required
                    value={rescheduleTime}
                    onChange={(e) => setRescheduleTime(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-xs text-ink"
                  />
                </div>
                <div>
                  <label htmlFor="reschedule-cap" className="block text-xs font-semibold text-ink mb-1">
                    Số chỗ (tối đa {maxCap}) *
                  </label>
                  <input
                    id="reschedule-cap"
                    type="number"
                    min={1}
                    max={maxCap}
                    required
                    value={rescheduleCapacity}
                    onChange={(e) => setRescheduleCapacity(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl bg-canvas border border-border font-mono text-xs text-ink"
                  />
                </div>
              </div>

              <p className="text-[11px] text-ink-muted leading-relaxed">
                Thời gian bắt đầu mới phải từ{' '}
                <strong className="font-mono text-ink">
                  {formatSlotDate(minParts.date)} · {minParts.startTime}
                </strong>{' '}
                trở đi (sau ít nhất 1 ngày so với suất hiện tại và ở trong tương lai).
              </p>

              <div
                role="note"
                className="rounded-2xl border border-warning-border bg-warning-soft p-3.5 flex items-start gap-2.5 text-xs text-warning-strong"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <p className="leading-relaxed">{PROVIDER_OPEN_SLOT_POLICY_NOTICE}</p>
              </div>

              {rescheduleError && (
                <p
                  role="alert"
                  className="text-xs font-medium text-danger bg-danger-soft border border-danger-border px-3.5 py-2.5 rounded-xl"
                >
                  {rescheduleError}
                </p>
              )}
            </form>
          );
        })()}
      </Modal>
    </div>
  );
}
