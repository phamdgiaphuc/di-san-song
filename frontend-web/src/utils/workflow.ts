import type {
  Booking,
  CraftDeliveryStatus,
  PassportStamp,
  Tour,
  TourAddon,
  TourSlot,
  UserRole,
} from '../types/domain';

export interface BookingPriceBreakdown {
  baseSubtotal: number;
  discountAmount: number;
  discountPercent: number;
  addonsTotal: number;
  finalTotal: number;
}

export function calculateBookingTotal(params: {
  pricePerPerson: number;
  guests: number;
  selectedAddons?: TourAddon[];
  groupDiscountMinGuests?: number;
  groupDiscountPercent?: number;
  voucherDiscountPercent?: number;
}): BookingPriceBreakdown {
  const guests = Math.max(1, Math.floor(params.guests));
  const baseSubtotal = params.pricePerPerson * guests;
  const qualifiesGroupDiscount =
    typeof params.groupDiscountMinGuests === 'number' &&
    params.groupDiscountMinGuests >= 2 &&
    typeof params.groupDiscountPercent === 'number' &&
    params.groupDiscountPercent > 0 &&
    guests >= params.groupDiscountMinGuests;

  const discountPercent = qualifiesGroupDiscount
    ? Math.min(50, params.groupDiscountPercent!)
    : 0;
  const groupDiscount = qualifiesGroupDiscount
    ? Math.round((baseSubtotal * discountPercent) / 100)
    : 0;
  const afterGroup = Math.max(0, baseSubtotal - groupDiscount);
  const voucherPct = params.voucherDiscountPercent || 0;
  const voucherDiscount =
    voucherPct > 0 ? Math.round((afterGroup * voucherPct) / 100) : 0;
  const discountAmount = groupDiscount + voucherDiscount;
  const addonsTotal = (params.selectedAddons || []).reduce(
    (sum, a) => sum + Math.max(0, a.price),
    0
  );
  const rawTotal = Math.max(0, baseSubtotal - discountAmount + addonsTotal);
  const finalTotal = rawTotal > 0 ? Math.max(1000, rawTotal) : 0;

  return {
    baseSubtotal,
    discountAmount,
    discountPercent,
    addonsTotal,
    finalTotal,
  };
}

export type SlotRefundTierKind = 'full' | 'partial' | 'non_refundable' | 'started';

export interface SlotRefundTier {
  tier: SlotRefundTierKind;
  refundPercent: number;
  hoursUntilSlot: number;
  isLastMinute: boolean;
  isPartialRefund: boolean;
  shortBadge: string | null;
  footerLabel: string;
}

export function parseSlotStartDate(
  slot: Pick<TourSlot, 'startAt' | 'date' | 'startTime'>
): Date {
  return slot.startAt
    ? new Date(slot.startAt)
    : new Date(`${slot.date}T${slot.startTime}:00+07:00`);
}

export function formatHoursRemainingVi(hours: number): string {
  if (!Number.isFinite(hours) || hours <= 0) return 'đã đến giờ';
  if (hours < 1) {
    const mins = Math.max(1, Math.round(hours * 60));
    return `khoảng ${mins} phút`;
  }
  const rounded = Math.floor(hours);
  return `khoảng ${rounded} giờ`;
}

export function getSlotRefundTier(
  slot: Pick<TourSlot, 'startAt' | 'date' | 'startTime'>,
  now: Date = new Date()
): SlotRefundTier {
  const slotDateTime = parseSlotStartDate(slot);
  const diffHours = (slotDateTime.getTime() - now.getTime()) / (1000 * 60 * 60);

  if (diffHours <= 0) {
    return {
      tier: 'started',
      refundPercent: 0,
      hoursUntilSlot: 0,
      isLastMinute: true,
      isPartialRefund: false,
      shortBadge: 'Đã bắt đầu',
      footerLabel: 'Suất đã bắt đầu',
    };
  }

  if (diffHours < 24) {
    return {
      tier: 'non_refundable',
      refundPercent: 0,
      hoursUntilSlot: diffHours,
      isLastMinute: true,
      isPartialRefund: false,
      shortBadge: 'Sát giờ · Hoàn 0%',
      footerLabel: 'Hủy hoàn 0% (<24h)',
    };
  }

  if (diffHours < 48) {
    return {
      tier: 'partial',
      refundPercent: 50,
      hoursUntilSlot: diffHours,
      isLastMinute: false,
      isPartialRefund: true,
      shortBadge: 'Hủy hoàn 50%',
      footerLabel: 'Hủy hoàn 50% (24–48h)',
    };
  }

  return {
    tier: 'full',
    refundPercent: 100,
    hoursUntilSlot: diffHours,
    isLastMinute: false,
    isPartialRefund: false,
    shortBadge: null,
    footerLabel: 'Hoàn 100% trước ≥48h',
  };
}

export interface ReschedulePolicyResult {
  canReschedule: boolean;
  canCancel: boolean;
  isFreeWindow: boolean;
  refundPercent: number;
  hoursUntilSlot: number;
  policyNote: string;
}

/**
 * Fix Bug #4: Use real current Date() (never hardcoded 2026-12-04) and parse slot time in VN UTC+7 (+07:00).
 * Also align cancellation refund tier with PRD: >=48h 100%, 24-48h 50%, <24h 0%.
 */
export function canUserRescheduleOrCancel(
  booking: Booking,
  slot?: TourSlot,
  now: Date = new Date()
): ReschedulePolicyResult {
  if (booking.status !== 'pending' && booking.status !== 'confirmed') {
    return {
      canReschedule: false,
      canCancel: false,
      isFreeWindow: false,
      refundPercent: 0,
      hoursUntilSlot: 0,
      policyNote: 'Chỉ đơn chưa check-in mới có thể đổi suất hoặc hủy.',
    };
  }

  const rescheduleCount = booking.rescheduleCount || 0;
  const maxReschedules = 2;

  if (booking.status === 'pending') {
    const holdExpired =
      Boolean(booking.holdExpiresAt) &&
      new Date(booking.holdExpiresAt).getTime() <= now.getTime();
    if (holdExpired) {
      return {
        canReschedule: false,
        canCancel: false,
        isFreeWindow: false,
        refundPercent: 0,
        hoursUntilSlot: 0,
        policyNote: 'Đơn đã hết hạn giữ chỗ 15 phút và tự động khóa thao tác. Vui lòng chọn lại suất để đặt mới.',
      };
    }
    const canReschedule = rescheduleCount < maxReschedules;
    return {
      canReschedule,
      canCancel: true,
      isFreeWindow: true,
      refundPercent: 0,
      hoursUntilSlot: 48,
      policyNote: canReschedule
        ? 'Đơn đang chờ thanh toán: có thể hủy miễn phí hoặc đổi suất.'
        : 'Đơn đã đạt giới hạn đổi suất (tối đa 2 lần), bạn vẫn có thể hủy miễn phí.',
    };
  }

  if (!slot) {
    const pct =
      typeof booking.effectiveRefundPercent === 'number'
        ? booking.effectiveRefundPercent
        : 0;
    const tourInactive =
      booking.tourStatus === 'suspended' ||
      booking.tourStatus === 'archived' ||
      booking.tourStatus === 'deleted';
    return {
      canReschedule: !tourInactive && rescheduleCount < maxReschedules,
      canCancel: true,
      isFreeWindow: pct === 100,
      refundPercent: pct,
      hoursUntilSlot: 0,
      policyNote: tourInactive
        ? 'Tour đang tạm đình chỉ/ngưng hoạt động: hủy được hoàn 100%.'
        : pct > 0
          ? `Hủy đơn được hoàn ${pct}% theo chính sách.`
          : 'Không đủ dữ liệu lịch suất để tính mức hoàn tiền.',
    };
  }

  const slotDateTime = parseSlotStartDate(slot);
  const diffHours = (slotDateTime.getTime() - now.getTime()) / (1000 * 60 * 60);

  if (diffHours <= 0) {
    return {
      canReschedule: false,
      canCancel: false,
      isFreeWindow: false,
      refundPercent: 0,
      hoursUntilSlot: 0,
      policyNote: 'Suất trải nghiệm đã bắt đầu nên không thể đổi suất hoặc hủy đơn.',
    };
  }

  const tourInactive =
    booking.tourStatus === 'suspended' ||
    booking.tourStatus === 'archived' ||
    booking.tourStatus === 'deleted';

  const applyServerRefund = (base: ReschedulePolicyResult): ReschedulePolicyResult => {
    if (typeof booking.effectiveRefundPercent !== 'number') return base;
    const pct = booking.effectiveRefundPercent;
    if (tourInactive) {
      return {
        ...base,
        canReschedule: false,
        isFreeWindow: true,
        refundPercent: pct,
        policyNote: `Tour đang tạm đình chỉ/ngưng hoạt động: hủy được hoàn ${pct}%.`,
      };
    }
    if (pct < base.refundPercent) {
      return {
        ...base,
        isFreeWindow: pct === 100,
        refundPercent: pct,
        policyNote: `Do đơn đã từng đổi lịch, mức hoàn khi hủy được giới hạn tối đa ${pct}%.`,
      };
    }
    if (pct !== base.refundPercent) {
      return {
        ...base,
        isFreeWindow: pct === 100,
        refundPercent: pct,
        policyNote: `Mức hoàn tiền hiện tại khi hủy đơn: ${pct}%.`,
      };
    }
    return base;
  };

  if (diffHours >= 48) {
    const canReschedule = rescheduleCount < maxReschedules;
    return applyServerRefund({
      canReschedule,
      canCancel: true,
      isFreeWindow: true,
      refundPercent: 100,
      hoursUntilSlot: Math.round(diffHours),
      policyNote: canReschedule
        ? 'Đổi lịch miễn phí · Hủy trước ≥ 48 giờ được hoàn 100%.'
        : 'Đã đạt giới hạn 2 lần đổi lịch · Hủy trước ≥ 48 giờ được hoàn 100%.',
    });
  }

  if (diffHours >= 24) {
    const canReschedule = rescheduleCount < maxReschedules;
    return applyServerRefund({
      canReschedule,
      canCancel: true,
      isFreeWindow: false,
      refundPercent: 50,
      hoursUntilSlot: Math.round(diffHours),
      policyNote: canReschedule
        ? 'Từ 24 đến dưới 48 giờ: hủy được hoàn 50%, hoặc đổi suất miễn phí.'
        : 'Từ 24 đến dưới 48 giờ: hủy được hoàn 50% (đã đạt giới hạn 2 lần đổi suất).',
    });
  }

  if (rescheduleCount >= 1) {
    return applyServerRefund({
      canReschedule: false,
      canCancel: true,
      isFreeWindow: false,
      refundPercent: 0,
      hoursUntilSlot: Math.max(0, Math.round(diffHours)),
      policyNote:
        'Dưới 24 giờ trước suất học: hủy không hoàn tiền (0%) và đã hết lượt đổi suất.',
    });
  }

  return applyServerRefund({
    canReschedule: true,
    canCancel: true,
    isFreeWindow: false,
    refundPercent: 0,
    hoursUntilSlot: Math.max(0, Math.round(diffHours)),
    policyNote:
      'Dưới 24 giờ trước giờ học: hủy không hoàn tiền (0%), hỗ trợ đổi suất 1 lần.',
  });
}

export function generateRecurringSlots(params: {
  tourId: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  weekdays: number[]; // 0 (CN) .. 6 (T7)
  startTime: string; // HH:mm
  capacity: number;
  existingSlots: TourSlot[];
}): TourSlot[] {
  const start = new Date(`${params.startDate}T00:00:00+07:00`);
  const end = new Date(`${params.endDate}T00:00:00+07:00`);
  if (
    Number.isNaN(start.getTime()) ||
    Number.isNaN(end.getTime()) ||
    end < start ||
    params.weekdays.length === 0
  ) {
    return [];
  }

  const weekdaySet = new Set(params.weekdays);
  const existingKeys = new Set(
    params.existingSlots
      .filter((s) => s.tourId === params.tourId)
      .map((s) => `${s.date}|${s.startTime}`)
  );

  const created: TourSlot[] = [];
  const cursor = new Date(start);
  let safetyCounter = 0;
  while (cursor <= end && safetyCounter < 90) {
    safetyCounter += 1;
    // Shift UTC+7 date representation
    const vnCursor = new Date(cursor.getTime() + 7 * 60 * 60 * 1000);
    if (weekdaySet.has(vnCursor.getUTCDay())) {
      const dateStr = vnCursor.toISOString().slice(0, 10);
      const key = `${dateStr}|${params.startTime}`;
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        created.push({
          id: `slot-${params.tourId.slice(-4)}-${dateStr}-${params.startTime.replace(':', '')}-${safetyCounter}`,
          tourId: params.tourId,
          date: dateStr,
          startTime: params.startTime,
          capacity: Math.max(1, Math.min(50, params.capacity)),
          bookedSeats: 0,
        });
      }
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return created;
}

export interface ProviderCashflowSplit {
  escrowGross: number;
  escrowNet: number;
  escrowCount: number;
  releasableGross: number;
  releasableNet: number;
  releasableCount: number;
}

export function getBookingRetainedAmount(b: Booking): number {
  if (typeof b.retainedAmount === 'number') {
    return Math.max(0, b.retainedAmount);
  }
  if (b.status === 'confirmed' || b.status === 'checked_in' || b.status === 'completed' || b.status === 'no_show') {
    return Math.max(0, b.totalAmount);
  }
  if ((b.status === 'cancelled' || b.status === 'refunded') && b.paymentStatus !== 'unpaid') {
    return Math.max(0, b.totalAmount - (b.refundAmount || 0));
  }
  return 0;
}

export function computeProviderCashflow(
  bookings: Booking[],
  commissionPercent = 10
): ProviderCashflowSplit {
  const feeRate = commissionPercent / 100;
  let escrowGross = 0;
  let escrowCount = 0;
  let releasableGross = 0;
  let releasableCount = 0;

  for (const b of bookings) {
    const retained = getBookingRetainedAmount(b);
    if (retained <= 0) continue;
    if (b.status === 'confirmed') {
      escrowGross += retained;
      escrowCount += 1;
    } else if (
      b.status === 'checked_in' ||
      b.status === 'completed' ||
      b.status === 'no_show' ||
      b.status === 'cancelled' ||
      b.status === 'expired' ||
      b.status === 'refunded'
    ) {
      releasableGross += retained;
      releasableCount += 1;
    }
  }

  return {
    escrowGross,
    escrowNet: Math.round(escrowGross * (1 - feeRate)),
    escrowCount,
    releasableGross,
    releasableNet: Math.round(releasableGross * (1 - feeRate)),
    releasableCount,
  };
}

export interface PassportRewardBadge {
  id: string;
  title: string;
  description: string;
  requirementLabel: string;
  unlocked: boolean;
  progressCurrent: number;
  progressTarget: number;
  rewardCode?: string;
}

export function computePassportRewards(stamps: PassportStamp[]): {
  distinctCrafts: number;
  totalStamps: number;
  badges: PassportRewardBadge[];
} {
  const distinctCrafts = new Set(stamps.map((s) => s.craft)).size;
  const totalStamps = stamps.length;

  const badges: PassportRewardBadge[] = [
    {
      id: 'badge-starter',
      title: 'Khách hành trình đầu tiên',
      description: 'Hoàn tất buổi học đầu tiên và nhận con dấu làng nghề.',
      requirementLabel: '1 con dấu',
      unlocked: totalStamps >= 1,
      progressCurrent: Math.min(1, totalStamps),
      progressTarget: 1,
    },
    {
      id: 'badge-apprentice',
      title: 'Nghệ nhân tập sự',
      description:
        'Khám phá đủ 3 nghề thủ công khác nhau để mở khóa ưu đãi 10% tại mọi xưởng.',
      requirementLabel: '3 nghề khác nhau',
      unlocked: distinctCrafts >= 3,
      progressCurrent: Math.min(3, distinctCrafts),
      progressTarget: 3,
      rewardCode: distinctCrafts >= 3 ? 'DISAN10' : undefined,
    },
    {
      id: 'badge-ambassador',
      title: 'Đại sứ Di sản Sống',
      description:
        'Sưu tầm từ 5 con dấu làng nghề trở lên để nhận ưu đãi 15% và quà tặng nghệ nhân.',
      requirementLabel: '5 con dấu',
      unlocked: totalStamps >= 5,
      progressCurrent: Math.min(5, totalStamps),
      progressTarget: 5,
      rewardCode: totalStamps >= 5 ? 'DISAN15' : undefined,
    },
  ];

  return { distinctCrafts, totalStamps, badges };
}

export const CRAFT_DELIVERY_LABELS: Record<
  CraftDeliveryStatus,
  { label: string; cls: string; stepIndex: number }
> = {
  none: { label: 'Mang về ngay tại xưởng', cls: 'text-ink-muted bg-parchment', stepIndex: 0 },
  crafting: {
    label: 'Đang phơi / nung hoàn thiện',
    cls: 'text-warning-strong bg-warning-soft',
    stepIndex: 1,
  },
  ready_pickup: {
    label: 'Đã xong · Chờ nhận tại xưởng',
    cls: 'text-info bg-info-soft',
    stepIndex: 2,
  },
  shipped: {
    label: 'Đã gửi vận chuyển về nhà',
    cls: 'text-accent bg-accent-soft',
    stepIndex: 3,
  },
  delivered: {
    label: 'Khách đã nhận thành phẩm',
    cls: 'text-success-strong bg-success-soft',
    stepIndex: 4,
  },
};

export const PAYMENT_STATUS_META: Record<
  Booking['paymentStatus'],
  { label: string; cls: string }
> = {
  unpaid: { label: 'Chưa thanh toán', cls: 'text-ink-muted bg-parchment' },
  paid: { label: 'Đã thanh toán', cls: 'text-success-strong bg-success-soft' },
  non_refundable: { label: 'Không hoàn tiền (0%)', cls: 'text-warning-strong bg-warning-soft' },
  refund_pending: { label: 'Chờ hoàn tiền', cls: 'text-warning-strong bg-warning-soft' },
  partially_refunded: { label: 'Đã hoàn một phần', cls: 'text-info bg-info-soft' },
  refunded: { label: 'Đã hoàn tiền', cls: 'text-teal bg-teal-soft' },
  refund_failed: { label: 'Hoàn tiền thất bại', cls: 'text-danger bg-danger-soft' },
  refund_rejected: { label: 'Từ chối hoàn tiền', cls: 'text-danger bg-danger-soft' },
};

export const CANCEL_REASON_META: Record<string, string> = {
  customer: 'Khách hủy',
  tour_deleted: 'Tour đã bị xóa',
  tour_archived: 'Tour đã lưu trữ',
  tour_suspended: 'Tour tạm đình chỉ',
  provider_locked: 'Làng nghề bị khóa tài khoản',
  provider_cancel: 'Hủy từ làng nghề',
  user_deleted: 'Tài khoản đã xóa',
};

export function resolveBookingSlotSnapshot(
  booking: Pick<
    Booking,
    'slotId' | 'tourId' | 'guests' | 'slotDate' | 'slotStartTime' | 'slotStartAt' | 'slotEndAt'
  >,
  liveSlot?: TourSlot
): TourSlot | undefined {
  if (booking.slotDate && booking.slotStartTime) {
    const liveMatchesSnapshot =
      Boolean(liveSlot) &&
      liveSlot!.date === booking.slotDate &&
      liveSlot!.startTime === booking.slotStartTime;
    return {
      ...(liveSlot || {
        id: booking.slotId,
        tourId: booking.tourId,
        capacity: booking.guests,
        bookedSeats: booking.guests,
      }),
      date: booking.slotDate,
      startTime: booking.slotStartTime,
      startAt: booking.slotStartAt || (liveMatchesSnapshot ? liveSlot?.startAt : undefined),
      endAt: booking.slotEndAt || (liveMatchesSnapshot ? liveSlot?.endAt : undefined),
    };
  }
  return liveSlot;
}

export const BOOKING_STATUS_META: Record<
  Booking['status'],
  { label: string; cls: string }
> = {
  pending: { label: 'Chờ thanh toán (giữ chỗ 15p)', cls: 'text-warning-strong bg-warning-soft' },
  confirmed: { label: 'Đã xác nhận · Có mã QR', cls: 'text-info bg-info-soft' },
  checked_in: { label: 'Đã check-in tại xưởng', cls: 'text-accent bg-accent-soft' },
  completed: { label: 'Đã hoàn tất · Đã đóng dấu', cls: 'text-success-strong bg-success-soft' },
  cancelled: { label: 'Đã hủy', cls: 'text-ink-muted bg-parchment' },
  expired: { label: 'Hết hạn giữ chỗ', cls: 'text-danger bg-danger-soft' },
  no_show: { label: 'Vắng mặt', cls: 'text-neutral bg-neutral-soft' },
  refunded: { label: 'Đã hoàn tiền', cls: 'text-teal bg-teal-soft' },
};

export interface LeaderboardProviderRef {
  rank?: number;
  provider: { id: string };
}

export function isSlotBookableNow(
  slot: TourSlot,
  now: Date = new Date()
): boolean {
  if (slot.isLocked) return false;
  if (slot.status && slot.status !== 'open') return false;
  if (Math.max(0, slot.capacity - slot.bookedSeats) <= 0) return false;
  return parseSlotStartDate(slot).getTime() > now.getTime();
}

export function hasBookableOpenSlot(
  tourId: string,
  slots: readonly TourSlot[],
  now: Date = new Date()
): boolean {
  return slots.some((s) => s.tourId === tourId && isSlotBookableNow(s, now));
}

export function filterUserVisibleTours(
  tours: readonly Tour[],
  slots: readonly TourSlot[],
  now: Date = new Date()
): Tour[] {
  const bookableTourIds = new Set<string>();
  for (const s of slots) {
    if (isSlotBookableNow(s, now)) {
      bookableTourIds.add(s.tourId);
    }
  }
  return tours.filter(
    (t) => t.isActive && t.status === 'published' && bookableTourIds.has(t.id)
  );
}

export function selectFeaturedLeaderboardTour(
  tours: readonly Tour[],
  slots: readonly TourSlot[],
  leaderboard: readonly LeaderboardProviderRef[],
  now: Date = new Date()
): { tour: Tour; rank: number | null } | null {
  const visibleTours = filterUserVisibleTours(tours, slots, now);
  if (visibleTours.length === 0) return null;

  const earliestSlotMsByTour = new Map<string, number>();
  for (const s of slots) {
    if (!isSlotBookableNow(s, now)) continue;
    const ms = parseSlotStartDate(s).getTime();
    const prev = earliestSlotMsByTour.get(s.tourId);
    if (prev === undefined || ms < prev) {
      earliestSlotMsByTour.set(s.tourId, ms);
    }
  }

  const pickBestProviderTour = (providerId: string): Tour | undefined => {
    const candidates = visibleTours.filter((t) => t.providerId === providerId);
    if (candidates.length === 0) return undefined;
    return [...candidates].sort(
      (a, b) =>
        (earliestSlotMsByTour.get(a.id) ?? Number.POSITIVE_INFINITY) -
        (earliestSlotMsByTour.get(b.id) ?? Number.POSITIVE_INFINITY)
    )[0];
  };

  const rankedEntries = leaderboard
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => {
      const ra =
        typeof a.entry.rank === 'number' && Number.isFinite(a.entry.rank)
          ? a.entry.rank
          : a.index + 1;
      const rb =
        typeof b.entry.rank === 'number' && Number.isFinite(b.entry.rank)
          ? b.entry.rank
          : b.index + 1;
      return ra !== rb ? ra - rb : a.index - b.index;
    });

  for (const { entry, index } of rankedEntries) {
    const best = pickBestProviderTour(entry.provider.id);
    if (best) {
      const rank =
        typeof entry.rank === 'number' && entry.rank > 0
          ? entry.rank
          : index + 1;
      return { tour: best, rank };
    }
  }

  return { tour: visibleTours[0], rank: null };
}

export function getBookableTourSlots(
  slots: TourSlot[],
  tourId: string,
  now?: Date
): TourSlot[] {
  return slots
    .filter(
      (s) =>
        s.tourId === tourId &&
        !s.isLocked &&
        (!s.status || s.status === 'open' || s.status === 'full') &&
        (!now || parseSlotStartDate(s).getTime() > now.getTime())
    )
    .sort((a, b) => (a.date + a.startTime).localeCompare(b.date + b.startTime));
}

export function getTourSlotSummary(tour: Tour): string {
  const parts: string[] = [];
  if (tour.groupDiscountMinGuests && tour.groupDiscountPercent) {
    parts.push(
      `Giảm ${tour.groupDiscountPercent}% nhóm từ ${tour.groupDiscountMinGuests} khách`
    );
  }
  if (tour.addons && tour.addons.length > 0) {
    parts.push(`${tour.addons.length} dịch vụ đi kèm`);
  }
  return parts.join(' · ');
}

export interface BrandIdentity {
  title: 'Di Sản Sống';
  subtitle: 'Làng nghề thủ công Việt Nam' | 'dành cho Du khách' | 'dành cho Làng nghề';
  homePath: '/' | '/provider';
  isProviderMode: boolean;
}

export function getBrandIdentityForRole(role?: UserRole | null): BrandIdentity {
  if (role === 'provider') {
    return {
      title: 'Di Sản Sống',
      subtitle: 'dành cho Làng nghề',
      homePath: '/provider',
      isProviderMode: true,
    };
  }
  if (role === 'customer') {
    return {
      title: 'Di Sản Sống',
      subtitle: 'dành cho Du khách',
      homePath: '/',
      isProviderMode: false,
    };
  }
  return {
    title: 'Di Sản Sống',
    subtitle: 'Làng nghề thủ công Việt Nam',
    homePath: '/',
    isProviderMode: false,
  };
}

export function getVisibleNavTags(role?: UserRole | null): string[] {
  if (role === 'provider') {
    return ['Quản lý xưởng', 'Trang làng nghề', 'Bảng xếp hạng'];
  }
  if (role === 'customer') {
    return ['Trải nghiệm', 'Bảng xếp hạng', 'Hành trình', 'Hộ chiếu Di sản'];
  }
  return ['Trải nghiệm', 'Bảng xếp hạng'];
}

export function getVnDateString(offsetDays = 0): string {
  const nowVnMs = Date.now() + 7 * 60 * 60 * 1000 + offsetDays * 86400 * 1000;
  return new Date(nowVnMs).toISOString().slice(0, 10);
}

export const PROVIDER_OPEN_SLOT_POLICY_NOTICE =
  'Để đảm bảo trách nhiệm và trải nghiệm giữa Làng nghề với Du khách, bạn chỉ có thể chỉnh sửa thông tin của suất này khi suất hết hạn mà chưa có người đặt hoặc khi suất đã hoàn thành!';

export function isSlotExpired(
  slot: Pick<TourSlot, 'startAt' | 'date' | 'startTime'>,
  now: Date = new Date()
): boolean {
  return parseSlotStartDate(slot).getTime() <= now.getTime();
}

export function parseSlotEndDate(
  slot: Pick<TourSlot, 'startAt' | 'endAt' | 'date' | 'startTime'>,
  durationMinutes = 120
): Date {
  if (slot.endAt) {
    const parsedEnd = new Date(slot.endAt);
    if (!Number.isNaN(parsedEnd.getTime())) {
      return parsedEnd;
    }
  }
  const start = parseSlotStartDate(slot);
  return new Date(start.getTime() + Math.max(1, durationMinutes) * 60 * 1000);
}

export function isSlotEnded(
  slot: Pick<TourSlot, 'startAt' | 'endAt' | 'date' | 'startTime'>,
  now: Date = new Date(),
  durationMinutes = 120
): boolean {
  return parseSlotEndDate(slot, durationMinutes).getTime() <= now.getTime();
}

export function isSlotCompleted(
  slot: Pick<TourSlot, 'startAt' | 'endAt' | 'date' | 'startTime' | 'bookedSeats' | 'status'>,
  now: Date = new Date(),
  durationMinutes = 120
): boolean {
  if (slot.status === 'cancelled') return false;
  return slot.bookedSeats > 0 && isSlotEnded(slot, now, durationMinutes);
}

export type SlotOperatingPhase = 'upcoming' | 'active' | 'ended' | 'unknown';

export function getSlotOperatingPhase(
  slot: Pick<TourSlot, 'startAt' | 'endAt' | 'date' | 'startTime'> | undefined,
  now: Date = new Date(),
  durationMinutes = 120
): SlotOperatingPhase {
  if (!slot) return 'unknown';
  const startMs = parseSlotStartDate(slot).getTime();
  const endMs = parseSlotEndDate(slot, durationMinutes).getTime();
  if (Number.isNaN(startMs) || Number.isNaN(endMs)) return 'unknown';
  const nowMs = now.getTime();
  if (nowMs < startMs) return 'upcoming';
  if (nowMs > endMs) return 'ended';
  return 'active';
}

export function isSlotInOperatingWindow(
  slot: Pick<TourSlot, 'startAt' | 'endAt' | 'date' | 'startTime'> | undefined,
  now: Date = new Date(),
  durationMinutes = 120
): boolean {
  return getSlotOperatingPhase(slot, now, durationMinutes) === 'active';
}

export function getBookingOperatingPhase(
  booking: Pick<
    Booking,
    'slotId' | 'tourId' | 'guests' | 'slotDate' | 'slotStartTime' | 'slotStartAt' | 'slotEndAt'
  >,
  liveSlot?: TourSlot,
  tour?: Pick<Tour, 'durationMinutes'>,
  now: Date = new Date()
): SlotOperatingPhase {
  const resolved = resolveBookingSlotSnapshot(booking, liveSlot);
  const durationMinutes = tour?.durationMinutes ?? 120;
  return getSlotOperatingPhase(resolved, now, durationMinutes);
}

export function isBookingActionableNow(
  booking: Booking,
  liveSlot?: TourSlot,
  tour?: Pick<Tour, 'durationMinutes'>,
  now: Date = new Date()
): boolean {
  if (booking.status !== 'confirmed' && booking.status !== 'checked_in') {
    return false;
  }
  return getBookingOperatingPhase(booking, liveSlot, tour, now) === 'active';
}

export function formatSlotOperatingTimeRange(
  slot: Pick<TourSlot, 'startAt' | 'endAt' | 'date' | 'startTime'>,
  durationMinutes = 120
): string {
  const endDate = parseSlotEndDate(slot, durationMinutes);
  if (Number.isNaN(endDate.getTime())) return slot.startTime;
  return `${slot.startTime}–${formatVnDateTimeParts(endDate).startTime}`;
}

export type ParsedCheckInInput =
  | { kind: 'token'; token: string }
  | { kind: 'code'; code: string }
  | { kind: 'invalid' };

export function parseCheckInInput(raw: string): ParsedCheckInInput {
  const trimmed = raw.trim();
  if (!trimmed) return { kind: 'invalid' };
  const parts = trimmed.split('.');
  if (parts.length === 3 && parts.every((part) => part.length > 0)) {
    return { kind: 'token', token: trimmed };
  }
  if (/^DSS-[A-Z0-9]{4,16}$/i.test(trimmed)) {
    return { kind: 'code', code: trimmed.toUpperCase() };
  }
  return { kind: 'invalid' };
}

export function canProviderEditExpiredSlot(
  slot: Pick<TourSlot, 'startAt' | 'endAt' | 'date' | 'startTime' | 'bookedSeats' | 'status'>,
  now: Date = new Date(),
  durationMinutes = 120
): boolean {
  if (slot.status === 'cancelled') return false;
  if (slot.bookedSeats === 0) {
    return isSlotExpired(slot, now);
  }
  return isSlotEnded(slot, now, durationMinutes);
}

export function canProviderToggleSlotLock(
  slot: Pick<TourSlot, 'startAt' | 'date' | 'startTime' | 'status'>,
  now: Date = new Date()
): boolean {
  if (slot.status === 'closed' || slot.status === 'cancelled' || slot.status === 'done') {
    return false;
  }
  return !isSlotExpired(slot, now);
}

export function formatVnDateTimeParts(date: Date): { date: string; startTime: string } {
  const vnIso = new Date(date.getTime() + 7 * 60 * 60 * 1000).toISOString();
  return {
    date: vnIso.slice(0, 10),
    startTime: vnIso.slice(11, 16),
  };
}

export function getMinRescheduleSlotDate(
  slot: Pick<TourSlot, 'startAt' | 'date' | 'startTime'>,
  now: Date = new Date()
): Date {
  const oneDayAfterSlotMs = parseSlotStartDate(slot).getTime() + 24 * 60 * 60 * 1000;
  return new Date(Math.max(oneDayAfterSlotMs, now.getTime()));
}

export function getDefaultRescheduleSlotDateTime(
  slot: Pick<TourSlot, 'startAt' | 'date' | 'startTime'>,
  now: Date = new Date()
): { date: string; startTime: string } {
  const oneDayAfterSlotMs = parseSlotStartDate(slot).getTime() + 24 * 60 * 60 * 1000;
  if (oneDayAfterSlotMs > now.getTime()) {
    return formatVnDateTimeParts(new Date(oneDayAfterSlotMs));
  }
  const tomorrowVnDate = new Date(now.getTime() + 7 * 60 * 60 * 1000 + 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  return { date: tomorrowVnDate, startTime: slot.startTime };
}

export function validateProviderSlotReschedule(
  slot: Pick<TourSlot, 'startAt' | 'endAt' | 'date' | 'startTime' | 'bookedSeats' | 'status'>,
  newDate: string,
  newStartTime: string,
  now: Date = new Date(),
  durationMinutes = 120
): { valid: boolean; error?: string } {
  if (!canProviderEditExpiredSlot(slot, now, durationMinutes)) {
    return {
      valid: false,
      error: 'Chỉ có thể dời lịch khi suất hết hạn chưa có khách hoặc suất đã hoàn thành.',
    };
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(newDate) || !/^\d{2}:\d{2}$/.test(newStartTime)) {
    return { valid: false, error: 'Ngày hoặc giờ bắt đầu mới không hợp lệ.' };
  }
  const newStart = new Date(`${newDate}T${newStartTime}:00+07:00`);
  if (Number.isNaN(newStart.getTime())) {
    return { valid: false, error: 'Ngày hoặc giờ bắt đầu mới không hợp lệ.' };
  }
  const roundTrip = formatVnDateTimeParts(newStart);
  if (roundTrip.date !== newDate || roundTrip.startTime !== newStartTime) {
    return { valid: false, error: 'Ngày hoặc giờ bắt đầu mới không hợp lệ.' };
  }
  if (newStart.getTime() <= now.getTime()) {
    return { valid: false, error: 'Thời gian bắt đầu mới của suất phải ở trong tương lai.' };
  }
  const minAfterSlotMs = parseSlotStartDate(slot).getTime() + 24 * 60 * 60 * 1000;
  if (newStart.getTime() < minAfterSlotMs) {
    return {
      valid: false,
      error: 'Thời gian bắt đầu mới phải sau ít nhất 1 ngày (24 giờ) so với suất hiện cần dời lịch.',
    };
  }
  return { valid: true };
}
