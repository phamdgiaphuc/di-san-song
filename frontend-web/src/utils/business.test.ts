import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getRoleLandingRoute,
  normalizeCccd,
  normalizePhone,
  validateCccd,
  validatePhoneInput,
} from './auth';
import {
  buildStatementCsv,
  canReviewBooking,
  computeProviderDashboardMetrics,
  computeWeeklyScore,
  formatVND,
} from './business';
import {
  CANCEL_REASON_META,
  PROVIDER_OPEN_SLOT_POLICY_NOTICE,
  calculateBookingTotal,
  canProviderEditExpiredSlot,
  canProviderToggleSlotLock,
  canUserRescheduleOrCancel,
  computePassportRewards,
  computeProviderCashflow,
  filterUserVisibleTours,
  formatHoursRemainingVi,
  formatSlotOperatingTimeRange,
  generateRecurringSlots,
  getBookableTourSlots,
  getBookingOperatingPhase,
  getBrandIdentityForRole,
  getDefaultRescheduleSlotDateTime,
  getSlotOperatingPhase,
  getSlotRefundTier,
  getVisibleNavTags,
  hasBookableOpenSlot,
  isBookingActionableNow,
  isSlotBookableNow,
  isSlotCompleted,
  isSlotEnded,
  isSlotExpired,
  isSlotInOperatingWindow,
  parseCheckInInput,
  parseSlotEndDate,
  resolveBookingSlotSnapshot,
  selectFeaturedLeaderboardTour,
  validateProviderSlotReschedule,
} from './workflow';
import { sanitizeAssistantText } from './chatFormat';
import type { Booking, PassportStamp, Review, Tour, TourSlot } from '../types/domain';

test('auth normalization & validation helpers work for VN phones, emails, and 12-digit CCCD', () => {
  assert.equal(normalizePhone('+84 901 234 567'), '0901234567');
  assert.equal(normalizePhone('84987654321'), '0987654321');
  assert.equal(validatePhoneInput('0901234567').valid, true);
  assert.equal(validatePhoneInput('12345').valid, false);
  assert.equal(validatePhoneInput('test@example.vn').valid, true);
  assert.equal(validatePhoneInput('test@example.vn', { allowEmail: false }).valid, false);
  assert.equal(normalizeCccd('001-201-012345'), '001201012345');
  assert.equal(validateCccd('001201012345').valid, true);
  assert.equal(validateCccd('123456789012').valid, true);
  assert.equal(validateCccd('099988877766').valid, true);
  assert.equal(validateCccd('000000000000').valid, false);
  assert.equal(validateCccd('999999999999').valid, false);
  assert.equal(validateCccd('', { required: false }).valid, true);
  assert.equal(validateCccd('   ', { required: false }).valid, true);
  assert.equal(validateCccd('123', { required: false }).valid, false);
  assert.equal(validateCccd('123').valid, false);
  assert.equal(getRoleLandingRoute('customer'), '/journey');
  assert.equal(getRoleLandingRoute('provider'), '/provider');
});

test('Bug #4 fix: canUserRescheduleOrCancel parses VN UTC+7 slot time and uses PRD tiered refund (48h/24h/0h)', () => {
  const booking: Booking = {
    id: 'bk-1',
    code: 'DSS-100001',
    tourId: 't-1',
    slotId: 's-1',
    providerId: 'p-1',
    visitorId: 'u-1',
    visitorName: 'Minh Anh',
    visitorCccd: '001201012345',
    visitorPhone: '0901234567',
    guests: 2,
    totalAmount: 500000,
    status: 'confirmed',
    paymentStatus: 'paid',
    createdAt: '2026-12-01T00:00:00Z',
    holdExpiresAt: '2026-12-01T00:15:00Z',
  };

  // Slot is 2026-12-10 09:00 VN (+07:00) == 2026-12-10 02:00 UTC
  const slot: TourSlot = {
    id: 's-1',
    tourId: 't-1',
    date: '2026-12-10',
    startTime: '09:00',
    capacity: 10,
    bookedSeats: 2,
  };

  // 50 hours before 2026-12-10T02:00:00Z => >=48h => 100% refund
  const t50 = new Date('2026-12-08T00:00:00Z');
  const r50 = canUserRescheduleOrCancel(booking, slot, t50);
  assert.equal(r50.canCancel, true);
  assert.equal(r50.refundPercent, 100);

  // 30 hours before => 24-48h => 50% refund
  const t30 = new Date('2026-12-08T20:00:00Z');
  const r30 = canUserRescheduleOrCancel(booking, slot, t30);
  assert.equal(r30.canCancel, true);
  assert.equal(r30.refundPercent, 50);

  // 10 hours before => <24h => 0% refund, 1 free reschedule allowed
  const t10 = new Date('2026-12-09T16:00:00Z');
  const r10 = canUserRescheduleOrCancel(booking, slot, t10);
  assert.equal(r10.canCancel, true);
  assert.equal(r10.refundPercent, 0);
  assert.equal(r10.canReschedule, true);

  // Second reschedule <24h blocked
  const r10Used = canUserRescheduleOrCancel({ ...booking, rescheduleCount: 1 }, slot, t10);
  assert.equal(r10Used.canReschedule, false);

  // Real default `now` works cleanly on far-future slot without hardcoded 2026-12-04
  const futureSlot: TourSlot = {
    id: 's-fut',
    tourId: 't-1',
    date: '2099-01-10',
    startTime: '09:00',
    capacity: 10,
    bookedSeats: 1,
  };
  assert.equal(canUserRescheduleOrCancel(booking, futureSlot).refundPercent, 100);
});

test('calculateBookingTotal combines group discount, voucher discount, and addons accurately', () => {
  const breakdown = calculateBookingTotal({
    pricePerPerson: 250000,
    guests: 4,
    groupDiscountMinGuests: 4,
    groupDiscountPercent: 10,
    voucherDiscountPercent: 10,
    selectedAddons: [{ id: 'a1', name: 'Nung men', price: 50000 }],
  });
  // base = 1,000,000 -> group 10% = 100,000 (900,000) -> voucher 10% = 90,000 (810,000) + 50,000 = 860,000
  assert.equal(breakdown.baseSubtotal, 1000000);
  assert.equal(breakdown.discountAmount, 190000);
  assert.equal(breakdown.finalTotal, 860000);
});

test('computeProviderDashboardMetrics uses dynamic commissionRate & real monthly series (no fake T7-T11)', () => {
  const tours: Tour[] = [
    {
      id: 't-1',
      providerId: 'p-1',
      title: 'Gốm Bát Tràng',
      craft: 'Gốm',
      durationMinutes: 120,
      pricePerPerson: 200000,
      maxCapacity: 10,
      description: 'Test',
      highlights: [],
      status: 'published',
      isActive: true,
    },
  ];
  const slots: TourSlot[] = [
    { id: 's-1', tourId: 't-1', date: '2026-12-20', startTime: '09:00', capacity: 10, bookedSeats: 5 },
  ];
  const bookings: Booking[] = [
    {
      id: 'b-1',
      code: 'DSS-111111',
      tourId: 't-1',
      slotId: 's-1',
      providerId: 'p-1',
      visitorId: 'u-1',
      visitorName: 'A',
      visitorCccd: '001201012345',
      visitorPhone: '0901234567',
      guests: 2,
      totalAmount: 1000000,
      status: 'completed',
      paymentStatus: 'paid',
      createdAt: '2026-10-15T05:00:00Z',
      paidAt: '2026-10-15T05:05:00Z',
      holdExpiresAt: '2026-10-15T05:15:00Z',
    },
  ];
  const reviews: Review[] = [];

  const metrics = computeProviderDashboardMetrics('p-1', tours, slots, bookings, reviews, 12);
  assert.equal(metrics.grossRevenue, 1000000);
  assert.equal(metrics.platformFee, 120000);
  assert.equal(metrics.netPayout, 880000);
  // Only 1 real month present (T10), no fake T7-T11 points!
  assert.equal(metrics.monthlySeries.length, 1);
  assert.equal(metrics.monthlySeries[0].label, 'T10');
  assert.equal(metrics.monthlySeries[0].gross, 1000000);

  const csv = buildStatementCsv(metrics.statementRows, 12);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('Phí nền tảng 12%'));
  assert.ok(csv.includes('Thực nhận 88%'));
  assert.equal(canReviewBooking(bookings[0]), true);
  assert.equal(computeWeeklyScore(50, 80), 68);
  assert.ok(formatVND(250000).includes('250.000'));
});

test('generateRecurringSlots, computeProviderCashflow, computePassportRewards & brand separation', () => {
  const existing: TourSlot[] = [
    {
      id: 's-ex',
      tourId: 't-1',
      date: '2026-12-06',
      startTime: '09:00',
      capacity: 15,
      bookedSeats: 3,
      isLocked: true,
    },
  ];
  const created = generateRecurringSlots({
    tourId: 't-1',
    startDate: '2026-12-05',
    endDate: '2026-12-13',
    weekdays: [0, 6],
    startTime: '09:00',
    capacity: 12,
    existingSlots: existing,
  });
  assert.equal(created.length, 3);
  const bookable = getBookableTourSlots([...existing, ...created], 't-1');
  assert.equal(bookable.length, 3);

  const cashflow = computeProviderCashflow(
    [
      {
        id: 'b1',
        code: 'DSS-1',
        tourId: 't-1',
        slotId: 's-1',
        providerId: 'p-1',
        visitorId: 'u-1',
        visitorName: 'A',
        visitorCccd: '001201012345',
        visitorPhone: '0901234567',
        guests: 1,
        totalAmount: 500000,
        status: 'confirmed',
        paymentStatus: 'paid',
        createdAt: '2026-12-04T00:00:00Z',
        holdExpiresAt: '2026-12-04T00:15:00Z',
      },
      {
        id: 'b2',
        code: 'DSS-2',
        tourId: 't-1',
        slotId: 's-1',
        providerId: 'p-1',
        visitorId: 'u-1',
        visitorName: 'B',
        visitorCccd: '001201012346',
        visitorPhone: '0901234568',
        guests: 1,
        totalAmount: 300000,
        status: 'completed',
        paymentStatus: 'paid',
        createdAt: '2026-12-01T00:00:00Z',
        holdExpiresAt: '2026-12-01T00:15:00Z',
      },
      {
        id: 'b3',
        code: 'DSS-3',
        tourId: 't-1',
        slotId: 's-1',
        providerId: 'p-1',
        visitorId: 'u-1',
        visitorName: 'C',
        visitorCccd: '001201012347',
        visitorPhone: '0901234569',
        guests: 1,
        totalAmount: 200000,
        retainedAmount: 200000,
        status: 'expired',
        paymentStatus: 'non_refundable',
        createdAt: '2026-12-01T00:00:00Z',
        holdExpiresAt: '2026-12-01T00:15:00Z',
      },
    ],
    15
  );
  assert.equal(cashflow.escrowNet, 425000);
  assert.equal(cashflow.releasableNet, 425000);

  const stamps: PassportStamp[] = [
    { id: '1', visitorId: 'u', providerId: 'p1', tourId: 't1', bookingId: 'b1', title: 'A', village: 'A', craft: 'Gốm', stampedAt: '2026-12-01' },
    { id: '2', visitorId: 'u', providerId: 'p2', tourId: 't2', bookingId: 'b2', title: 'B', village: 'B', craft: 'Dệt', stampedAt: '2026-12-02' },
    { id: '3', visitorId: 'u', providerId: 'p3', tourId: 't3', bookingId: 'b3', title: 'C', village: 'C', craft: 'Sơn mài', stampedAt: '2026-12-03' },
  ];
  const rewards = computePassportRewards(stamps);
  assert.equal(rewards.distinctCrafts, 3);
  assert.equal(rewards.badges[1].unlocked, true);
  assert.equal(rewards.badges[1].rewardCode, 'DISAN10');

  assert.equal(getBrandIdentityForRole(null).subtitle, 'Làng nghề thủ công Việt Nam');
  assert.equal(getBrandIdentityForRole('customer').subtitle, 'dành cho Du khách');
  assert.equal(getBrandIdentityForRole('provider').subtitle, 'dành cho Làng nghề');
  assert.equal(getVisibleNavTags('customer').includes('Hộ chiếu Di sản'), true);
  assert.equal(getVisibleNavTags('provider').includes('Quản lý xưởng'), true);
});

test('security audit: CSV export neutralizes spreadsheet formulas and workflow blocks expired holds & >2 reschedules', () => {
  const csv = buildStatementCsv(
    [
      {
        bookingId: 'b1',
        bookingCode: 'DSS-999999',
        date: '2026-12-01',
        tourTitle: '=CMD|" /C calc"!A0',
        visitorName: '+SUM(1,2)',
        guests: 2,
        grossAmount: 400000,
        platformFee: 40000,
        netPayout: 360000,
        status: 'completed',
      },
    ],
    10
  );
  assert.ok(csv.includes("'=CMD|"), 'Leading = must be neutralized');
  assert.ok(csv.includes("'+SUM(1,2)"), 'Leading + must be neutralized');

  const expiredPending: Booking = {
    id: 'bk-exp',
    code: 'DSS-EXP1',
    tourId: 't-1',
    slotId: 's-1',
    providerId: 'p-1',
    visitorId: 'u-1',
    visitorName: 'Test',
    visitorCccd: '001201012345',
    visitorPhone: '0901234567',
    guests: 1,
    totalAmount: 200000,
    status: 'pending',
    paymentStatus: 'unpaid',
    createdAt: '2026-12-01T00:00:00Z',
    holdExpiresAt: '2026-12-01T00:15:00Z',
  };
  const resExpired = canUserRescheduleOrCancel(
    expiredPending,
    undefined,
    new Date('2026-12-01T00:20:00Z')
  );
  assert.equal(resExpired.canReschedule, false);

  const twiceRescheduled: Booking = {
    ...expiredPending,
    status: 'confirmed',
    paymentStatus: 'paid',
    rescheduleCount: 2,
  };
  const futureSlot: TourSlot = {
    id: 's-fut',
    tourId: 't-1',
    date: '2099-01-10',
    startTime: '09:00',
    capacity: 10,
    bookedSeats: 1,
  };
  const resTwice = canUserRescheduleOrCancel(twiceRescheduled, futureSlot);
  assert.equal(resTwice.canReschedule, false);
  assert.equal(resTwice.canCancel, true);
});

test('retained revenue, cashflow, and effectiveRefundPercent match backend accounting rules', () => {
  const tour: Tour = {
    id: 't-cf',
    providerId: 'p-cf',
    title: 'Nón lá Huế',
    craft: 'Nón lá',
    durationMinutes: 120,
    pricePerPerson: 200000,
    maxCapacity: 10,
    description: 'Test',
    highlights: [],
    status: 'published',
    isActive: true,
  };
  const bookings: Booking[] = [
    {
      id: 'b-nonref',
      code: 'DSS-NR1',
      tourId: 't-cf',
      slotId: 's-1',
      providerId: 'p-cf',
      visitorId: 'u-1',
      visitorName: 'A',
      visitorCccd: '001201012345',
      visitorPhone: '0901234567',
      guests: 1,
      totalAmount: 200000,
      retainedAmount: 200000,
      refundAmount: 0,
      status: 'cancelled',
      paymentStatus: 'non_refundable',
      createdAt: '2026-12-10T05:00:00Z',
      paidAt: '2026-12-10T05:05:00Z',
      holdExpiresAt: '2026-12-10T05:15:00Z',
    },
    {
      id: 'b-part',
      code: 'DSS-PR1',
      tourId: 't-cf',
      slotId: 's-1',
      providerId: 'p-cf',
      visitorId: 'u-2',
      visitorName: 'B',
      visitorCccd: '001201012346',
      visitorPhone: '0901234568',
      guests: 2,
      totalAmount: 400000,
      retainedAmount: 200000,
      refundAmount: 200000,
      status: 'refunded',
      paymentStatus: 'partially_refunded',
      createdAt: '2026-12-11T05:00:00Z',
      paidAt: '2026-12-11T05:05:00Z',
      holdExpiresAt: '2026-12-11T05:15:00Z',
    },
    {
      id: 'b-fullref',
      code: 'DSS-FR1',
      tourId: 't-cf',
      slotId: 's-1',
      providerId: 'p-cf',
      visitorId: 'u-3',
      visitorName: 'C',
      visitorCccd: '001201012347',
      visitorPhone: '0901234569',
      guests: 1,
      totalAmount: 300000,
      retainedAmount: 0,
      refundAmount: 300000,
      status: 'refunded',
      paymentStatus: 'refunded',
      createdAt: '2026-12-12T05:00:00Z',
      paidAt: '2026-12-12T05:05:00Z',
      holdExpiresAt: '2026-12-12T05:15:00Z',
    },
    {
      id: 'b-noshow',
      code: 'DSS-NS1',
      tourId: 't-cf',
      slotId: 's-1',
      providerId: 'p-cf',
      visitorId: 'u-4',
      visitorName: 'D',
      visitorCccd: '001201012348',
      visitorPhone: '0901234560',
      guests: 1,
      totalAmount: 100000,
      retainedAmount: 100000,
      status: 'no_show',
      paymentStatus: 'paid',
      createdAt: '2026-12-13T05:00:00Z',
      paidAt: '2026-12-13T05:05:00Z',
      holdExpiresAt: '2026-12-13T05:15:00Z',
    },
  ];

  // Retained total = 200k (non_refundable) + 200k (partial refund) + 0 (full refund) + 100k (no_show) = 500k
  const metrics = computeProviderDashboardMetrics('p-cf', [tour], [], bookings, [], 10);
  assert.equal(metrics.grossRevenue, 500000);
  assert.equal(metrics.platformFee, 50000);
  assert.equal(metrics.netPayout, 450000);
  assert.equal(metrics.statementRows.length, 3);

  const cashflow = computeProviderCashflow(bookings, 10);
  assert.equal(cashflow.escrowGross, 0);
  assert.equal(cashflow.releasableGross, 500000);
  assert.equal(cashflow.releasableNet, 450000);

  // Server effectiveRefundPercent overrides client fallback (e.g., suspended tour gives 100% even <24h)
  const suspendedBooking: Booking = {
    ...bookings[3],
    status: 'confirmed',
    tourStatus: 'suspended',
    effectiveRefundPercent: 100,
  };
  const policyNoSlot = canUserRescheduleOrCancel(suspendedBooking, undefined);
  assert.equal(policyNoSlot.refundPercent, 100);
  assert.equal(policyNoSlot.canReschedule, false);

  // Missing slot without effectiveRefundPercent must NOT falsely promise 100%
  const unknownBooking: Booking = {
    ...bookings[3],
    status: 'confirmed',
    effectiveRefundPercent: undefined,
  };
  assert.equal(canUserRescheduleOrCancel(unknownBooking, undefined).refundPercent, 0);
});

test('getSlotRefundTier classifies <24h last-minute, 24-48h partial, >=48h full, and started slots accurately in VN UTC+7', () => {
  // Slot: 2026-12-10 09:00 VN (+07:00) == 2026-12-10 02:00 UTC
  const slot: TourSlot = {
    id: 's-tier',
    tourId: 't-1',
    date: '2026-12-10',
    startTime: '09:00',
    capacity: 10,
    bookedSeats: 1,
  };

  // 50 hours before => full (100% refund, no warning badge)
  const fullTier = getSlotRefundTier(slot, new Date('2026-12-08T00:00:00Z'));
  assert.equal(fullTier.tier, 'full');
  assert.equal(fullTier.refundPercent, 100);
  assert.equal(fullTier.isLastMinute, false);
  assert.equal(fullTier.isPartialRefund, false);
  assert.equal(fullTier.shortBadge, null);

  // 30 hours before => partial (50% refund)
  const partialTier = getSlotRefundTier(slot, new Date('2026-12-08T20:00:00Z'));
  assert.equal(partialTier.tier, 'partial');
  assert.equal(partialTier.refundPercent, 50);
  assert.equal(partialTier.isLastMinute, false);
  assert.equal(partialTier.isPartialRefund, true);
  assert.equal(partialTier.shortBadge, 'Hủy hoàn 50%');

  // 10 hours before => last-minute non_refundable (0% refund, must warn user before booking/payment)
  const lastMinuteTier = getSlotRefundTier(slot, new Date('2026-12-09T16:00:00Z'));
  assert.equal(lastMinuteTier.tier, 'non_refundable');
  assert.equal(lastMinuteTier.refundPercent, 0);
  assert.equal(lastMinuteTier.isLastMinute, true);
  assert.equal(lastMinuteTier.shortBadge, 'Sát giờ · Hoàn 0%');
  assert.equal(formatHoursRemainingVi(lastMinuteTier.hoursUntilSlot), 'khoảng 10 giờ');

  // 30 minutes before => still non_refundable, formats in minutes
  const underAnHour = getSlotRefundTier(slot, new Date('2026-12-10T01:30:00Z'));
  assert.equal(underAnHour.tier, 'non_refundable');
  assert.equal(formatHoursRemainingVi(underAnHour.hoursUntilSlot), 'khoảng 30 phút');

  // Already started => started
  const startedTier = getSlotRefundTier(slot, new Date('2026-12-10T02:05:00Z'));
  assert.equal(startedTier.tier, 'started');
  assert.equal(startedTier.refundPercent, 0);
  assert.equal(startedTier.isLastMinute, true);
});

test('isSlotBookableNow filters started/locked/full/closed slots and calculateBookingTotal enforces 1000 VND floor', () => {
  const now = new Date('2026-12-10T02:00:00Z'); // 09:00 VN
  const futureOpen: TourSlot = {
    id: 's-open',
    tourId: 't-1',
    date: '2026-12-10',
    startTime: '10:00',
    capacity: 10,
    bookedSeats: 4,
    status: 'open',
    isLocked: false,
  };
  const pastOpen: TourSlot = {
    ...futureOpen,
    id: 's-past',
    startTime: '08:30',
  };
  const lockedSlot: TourSlot = {
    ...futureOpen,
    id: 's-locked',
    isLocked: true,
  };
  const fullSlot: TourSlot = {
    ...futureOpen,
    id: 's-full',
    bookedSeats: 10,
  };

  assert.equal(isSlotBookableNow(futureOpen, now), true);
  assert.equal(isSlotBookableNow(pastOpen, now), false);
  assert.equal(isSlotBookableNow(lockedSlot, now), false);
  assert.equal(isSlotBookableNow(fullSlot, now), false);

  // getBookableTourSlots preserves legacy 2-arg behavior and filters past slots when `now` is passed
  assert.equal(getBookableTourSlots([futureOpen, pastOpen], 't-1').length, 2);
  assert.equal(getBookableTourSlots([futureOpen, pastOpen], 't-1', now).length, 1);

  // calculateBookingTotal matches backend 1,000 VND minimum payable floor for non-zero totals
  const tiny = calculateBookingTotal({
    pricePerPerson: 1000,
    guests: 1,
    voucherDiscountPercent: 50,
  });
  assert.equal(tiny.finalTotal, 1000);
});

test('sanitizeAssistantText strips leaked tour_card XML/fences, formats bullets, and preserves comparisons', () => {
  const raw = [
    '* **Giá:** 200.000 VNĐ/khách.',
    '* **Thời lượng:** 120 phút (hủy < 24 giờ hoàn 0%).',
    '',
    'Bạn có thể xem thông tin chi tiết và đặt chỗ tại thẻ dưới đây:',
    '',
    '<tour_card>',
    '  <tour_id>99147b84-679e-4040-a784-faf1051db65e</tour_id>',
    '  <title>Thiết kế nón lá theo phong cách cá nhân</title>',
    '  <price>200,000 VND</price>',
    '</tour_card>',
  ].join('\n');

  const cleaned = sanitizeAssistantText(raw);
  assert.ok(!cleaned.includes('<tour_card'), 'Must remove <tour_card>');
  assert.ok(!cleaned.includes('<tour_id'), 'Must remove <tour_id>');
  assert.ok(!cleaned.includes('99147b84-679e-4040-a784-faf1051db65e'), 'Must remove raw UUID inside card');
  assert.ok(cleaned.includes('• **Giá:** 200.000 VNĐ/khách.'), 'Must convert * bullet to • without breaking **bold**');
  assert.ok(cleaned.includes('hủy < 24 giờ hoàn 0%'), 'Must keep legitimate < comparison text');

  // Unclosed streaming tag at tail is suppressed cleanly
  const streaming = 'Mời bạn bấm thẻ bên dưới:\n\n<tour_card>\n  <tour_id>abc-123';
  assert.equal(sanitizeAssistantText(streaming), 'Mời bạn bấm thẻ bên dưới:');

  // Fenced JSON/XML tour_card block is stripped
  const fenced = 'Gợi ý:\n```xml\n<tour_card><tour_id>123</tour_id></tour_card>\n```';
  assert.equal(sanitizeAssistantText(fenced), 'Gợi ý:');

  // Cross-fence safety: normal code block + Vietnamese prose before a leaked closed/unclosed fence stays intact
  const crossFence = [
    'Mã mẫu:',
    '```',
    'DSS-123456',
    '```',
    'Nội dung tiếng Việt quan trọng cần giữ lại.',
    '```json',
    '{"tour_id": "abc-123"}',
    '```',
  ].join('\n');
  const cleanedCross = sanitizeAssistantText(crossFence);
  assert.ok(cleanedCross.includes('DSS-123456'), 'Must preserve earlier harmless fence');
  assert.ok(
    cleanedCross.includes('Nội dung tiếng Việt quan trọng cần giữ lại.'),
    'Must preserve prose between fences'
  );
  assert.ok(!cleanedCross.includes('tour_id'), 'Must still strip leaked json fence');

  const crossUnclosed = [
    'Mã mẫu:',
    '```',
    'DSS-999999',
    '```',
    'Vẫn giữ nguyên dòng này.',
    '```json',
    '{"tour_id": "abc-123"',
  ].join('\n');
  const cleanedUnclosed = sanitizeAssistantText(crossUnclosed);
  assert.ok(cleanedUnclosed.includes('DSS-999999'), 'Must preserve earlier harmless fence when tail is unclosed');
  assert.ok(cleanedUnclosed.includes('Vẫn giữ nguyên dòng này.'), 'Must preserve prose before unclosed leaked fence');
  assert.ok(!cleanedUnclosed.includes('tour_id'), 'Must strip unclosed leaked tail fence');
});

test('provider slot lifecycle rules: upcoming lock-only, expired unbooked & completed editable & reschedulable >= +1 day', () => {
  assert.equal(
    PROVIDER_OPEN_SLOT_POLICY_NOTICE,
    'Để đảm bảo trách nhiệm và trải nghiệm giữa Làng nghề với Du khách, bạn chỉ có thể chỉnh sửa thông tin của suất này khi suất hết hạn mà chưa có người đặt hoặc khi suất đã hoàn thành!'
  );

  // Matches screenshot scenario: now is 2026-12-23 22:02 VN (+07:00)
  const now = new Date('2026-12-23T22:02:00+07:00');

  const expiredUnbooked: TourSlot = {
    id: 'slot-exp-0',
    tourId: 't-1',
    date: '2026-12-23',
    startTime: '21:30',
    capacity: 8,
    bookedSeats: 0,
    status: 'closed',
  };
  const inProgressBooked: TourSlot = {
    id: 'slot-prog-2',
    tourId: 't-1',
    date: '2026-12-23',
    startTime: '21:30',
    capacity: 12,
    bookedSeats: 2,
    status: 'closed',
  };
  const upcomingBooked: TourSlot = {
    id: 'slot-up-2',
    tourId: 't-1',
    date: '2026-12-24',
    startTime: '09:00',
    capacity: 12,
    bookedSeats: 2,
    status: 'open',
  };
  const upcomingEmpty: TourSlot = {
    id: 'slot-up-0',
    tourId: 't-1',
    date: '2026-12-25',
    startTime: '09:00',
    capacity: 12,
    bookedSeats: 0,
    status: 'open',
  };
  const completedBooked: TourSlot = {
    id: 'slot-done-2',
    tourId: 't-1',
    date: '2026-12-23',
    startTime: '14:00',
    capacity: 10,
    bookedSeats: 2,
    status: 'closed',
  };
  const cancelledExpired: TourSlot = {
    ...expiredUnbooked,
    id: 'slot-cancel',
    status: 'cancelled',
  };

  // Expired + 0 bookings => editable & reschedulable, not completed, not lockable
  assert.equal(isSlotExpired(expiredUnbooked, now), true);
  assert.equal(isSlotCompleted(expiredUnbooked, now, 120), false);
  assert.equal(canProviderEditExpiredSlot(expiredUnbooked, now, 120), true);
  assert.equal(canProviderToggleSlotLock(expiredUnbooked, now), false);

  // In-progress (started 21:30, duration 120m => ends 23:30 > 22:02) + booked => NOT editable/completed/lockable
  assert.equal(isSlotExpired(inProgressBooked, now), true);
  assert.equal(isSlotEnded(inProgressBooked, now, 120), false);
  assert.equal(isSlotCompleted(inProgressBooked, now, 120), false);
  assert.equal(canProviderEditExpiredSlot(inProgressBooked, now, 120), false);
  assert.equal(canProviderToggleSlotLock(inProgressBooked, now), false);
  assert.equal(
    validateProviderSlotReschedule(inProgressBooked, '2026-12-25', '09:00', now, 120).valid,
    false
  );

  // Upcoming (whether booked or empty) => lock-only, NOT editable
  assert.equal(canProviderEditExpiredSlot(upcomingBooked, now, 120), false);
  assert.equal(canProviderToggleSlotLock(upcomingBooked, now), true);
  assert.equal(canProviderEditExpiredSlot(upcomingEmpty, now, 120), false);
  assert.equal(canProviderToggleSlotLock(upcomingEmpty, now), true);

  // Completed (started 14:00, duration 120m => ended 16:00 <= 22:02) + booked => editable & reschedulable >= +24h
  assert.equal(
    parseSlotEndDate(completedBooked, 120).toISOString(),
    new Date('2026-12-23T16:00:00+07:00').toISOString()
  );
  assert.equal(isSlotEnded(completedBooked, now, 120), true);
  assert.equal(isSlotCompleted(completedBooked, now, 120), true);
  assert.equal(canProviderEditExpiredSlot(completedBooked, now, 120), true);
  assert.equal(canProviderToggleSlotLock(completedBooked, now), false);
  assert.equal(
    validateProviderSlotReschedule(completedBooked, '2026-12-24', '13:59', now, 120).valid,
    false
  );
  assert.equal(
    validateProviderSlotReschedule(completedBooked, '2026-12-24', '14:00', now, 120).valid,
    true
  );
  assert.equal(
    validateProviderSlotReschedule(completedBooked, '2026-12-25', '09:00', now, 120).valid,
    true
  );

  // Cancelled => neither completed, editable, nor lockable
  assert.equal(isSlotCompleted(cancelledExpired, now, 120), false);
  assert.equal(canProviderEditExpiredSlot(cancelledExpired, now, 120), false);
  assert.equal(canProviderToggleSlotLock(cancelledExpired, now), false);

  // Reschedule +1 day (24h) validation relative to 2026-12-23 21:30
  assert.equal(validateProviderSlotReschedule(expiredUnbooked, '2026-12-24', '09:00', now).valid, false);
  assert.equal(validateProviderSlotReschedule(expiredUnbooked, '2026-12-24', '21:29', now).valid, false);
  assert.equal(validateProviderSlotReschedule(expiredUnbooked, '2026-12-24', '21:30', now).valid, true);
  assert.equal(validateProviderSlotReschedule(expiredUnbooked, '2026-12-25', '09:00', now).valid, true);
  assert.equal(validateProviderSlotReschedule(expiredUnbooked, '2026-02-31', '09:00', now).valid, false);
  assert.equal(validateProviderSlotReschedule(upcomingEmpty, '2026-12-27', '09:00', now).valid, false);

  // Default reschedule prefill: recently expired => +1 day same time; old expired => tomorrow same time
  assert.deepEqual(getDefaultRescheduleSlotDateTime(expiredUnbooked, now), {
    date: '2026-12-24',
    startTime: '21:30',
  });
  const oldExpired: TourSlot = {
    ...expiredUnbooked,
    date: '2026-12-18',
    startTime: '09:00',
  };
  assert.equal(validateProviderSlotReschedule(oldExpired, '2026-12-19', '09:00', now).valid, false);
  assert.deepEqual(getDefaultRescheduleSlotDateTime(oldExpired, now), {
    date: '2026-12-24',
    startTime: '09:00',
  });
});

test('workflow intersections: booking snapshot overrides rescheduled live slot & provider_locked cancel reason exists', () => {
  assert.ok(CANCEL_REASON_META.provider_locked);

  const historicalBooking: Booking = {
    id: 'bk-hist-1',
    code: 'DSS-HIST01',
    tourId: 't-1',
    slotId: 'slot-reused',
    providerId: 'p-1',
    visitorId: 'u-1',
    visitorName: 'Minh Anh',
    visitorCccd: '001201012345',
    visitorPhone: '0901234567',
    guests: 2,
    totalAmount: 500000,
    status: 'cancelled',
    paymentStatus: 'unpaid',
    createdAt: '2026-12-20T00:00:00Z',
    holdExpiresAt: '2026-12-20T00:15:00Z',
    slotDate: '2026-12-21',
    slotStartTime: '09:00',
    slotStartAt: '2026-12-21T02:00:00+00:00',
    slotEndAt: '2026-12-21T04:00:00+00:00',
  };

  // Same slot_id has since been rescheduled by provider to a future date in catalog
  const rescheduledLiveSlot: TourSlot = {
    id: 'slot-reused',
    tourId: 't-1',
    date: '2026-12-28',
    startTime: '15:00',
    startAt: '2026-12-28T08:00:00+00:00',
    endAt: '2026-12-28T10:00:00+00:00',
    capacity: 10,
    bookedSeats: 0,
    status: 'open',
  };

  const resolved = resolveBookingSlotSnapshot(historicalBooking, rescheduledLiveSlot);
  assert.ok(resolved);
  assert.equal(resolved.date, '2026-12-21');
  assert.equal(resolved.startTime, '09:00');
  assert.equal(resolved.startAt, '2026-12-21T02:00:00+00:00');

  // Legacy booking without snapshot fields falls back to liveSlot
  const legacy = { ...historicalBooking, slotDate: undefined, slotStartTime: undefined, slotStartAt: undefined, slotEndAt: undefined };
  const resolvedLegacy = resolveBookingSlotSnapshot(legacy, rescheduledLiveSlot);
  assert.equal(resolvedLegacy?.date, '2026-12-28');
});

test('hasBookableOpenSlot, filterUserVisibleTours, and selectFeaturedLeaderboardTour handle visibility and dynamic ranking', () => {
  const baseTour = (id: string, providerId: string, overrides: Partial<Tour> = {}): Tour => ({
    id,
    providerId,
    title: `Tour ${id}`,
    craft: 'Gốm',
    durationMinutes: 120,
    pricePerPerson: 250000,
    maxCapacity: 10,
    description: 'Test',
    highlights: [],
    status: 'published',
    isActive: true,
    ...overrides,
  });

  const tours: Tour[] = [
    baseTour('t-p1-expired', 'p-1'),
    baseTour('t-p2-later', 'p-2'),
    baseTour('t-p2-earlier', 'p-2'),
    baseTour('t-p3-open', 'p-3'),
    baseTour('t-p4-draft', 'p-4', { status: 'draft' }),
    baseTour('t-p4-inactive', 'p-4', { isActive: false }),
    baseTour('t-p4-noslot', 'p-4'),
  ];

  const slots: TourSlot[] = [
    // p-1 only has expired, locked, full, closed slots
    { id: 's-exp', tourId: 't-p1-expired', date: '2026-12-10', startTime: '08:00', capacity: 10, bookedSeats: 0, status: 'open' },
    { id: 's-lock', tourId: 't-p1-expired', date: '2026-12-12', startTime: '09:00', capacity: 10, bookedSeats: 0, status: 'open', isLocked: true },
    { id: 's-full', tourId: 't-p1-expired', date: '2026-12-12', startTime: '10:00', capacity: 5, bookedSeats: 5, status: 'open' },
    { id: 's-closed', tourId: 't-p1-expired', date: '2026-12-12', startTime: '11:00', capacity: 10, bookedSeats: 0, status: 'closed' },
    // p-2 has two open tours; t-p2-earlier starts first
    { id: 's-p2-later', tourId: 't-p2-later', date: '2026-12-15', startTime: '14:00', capacity: 10, bookedSeats: 1, status: 'open' },
    { id: 's-p2-early', tourId: 't-p2-earlier', date: '2026-12-11', startTime: '10:00', capacity: 10, bookedSeats: 2, status: 'open' },
    // p-3 open later
    { id: 's-p3', tourId: 't-p3-open', date: '2026-12-16', startTime: '09:00', capacity: 10, bookedSeats: 0, status: 'open' },
    // draft/inactive tours have open future slots but must still be hidden
    { id: 's-draft', tourId: 't-p4-draft', date: '2026-12-12', startTime: '09:00', capacity: 10, bookedSeats: 0, status: 'open' },
    { id: 's-inactive', tourId: 't-p4-inactive', date: '2026-12-12', startTime: '09:00', capacity: 10, bookedSeats: 0, status: 'open' },
  ];

  // Now = 2026-12-10 09:00 VN
  const t0 = new Date('2026-12-10T09:00:00+07:00');
  assert.equal(hasBookableOpenSlot('t-p1-expired', slots, t0), false);
  assert.equal(hasBookableOpenSlot('t-p2-earlier', slots, t0), true);
  assert.equal(hasBookableOpenSlot('t-p4-noslot', slots, t0), false);

  const visibleAtT0 = filterUserVisibleTours(tours, slots, t0);
  assert.deepEqual(
    visibleAtT0.map((t) => t.id),
    ['t-p2-later', 't-p2-earlier', 't-p3-open']
  );

  // Unsorted leaderboard array: ranks #1 (p-1), #3 (p-3), #2 (p-2)
  const leaderboard = [
    { rank: 3, provider: { id: 'p-3' } },
    { rank: 1, provider: { id: 'p-1' } },
    { rank: 2, provider: { id: 'p-2' } },
  ];

  // p-1 (#1) has no bookable slot -> falls through to #2 (p-2), picks earliest open slot tour
  const pick1 = selectFeaturedLeaderboardTour(tours, slots, leaderboard, t0);
  assert.equal(pick1?.tour.id, 't-p2-earlier');
  assert.equal(pick1?.rank, 2);

  // Advance clock past p-2-earlier (2026-12-11 10:00 VN) -> picks t-p2-later (still rank #2)
  const t1 = new Date('2026-12-12T00:00:00+07:00');
  const pick2 = selectFeaturedLeaderboardTour(tours, slots, leaderboard, t1);
  assert.equal(pick2?.tour.id, 't-p2-later');
  assert.equal(pick2?.rank, 2);

  // Advance clock past p-2-later (2026-12-15 14:00 VN) -> falls through to #3 (p-3)
  const t2 = new Date('2026-12-15T15:00:00+07:00');
  const pick3 = selectFeaturedLeaderboardTour(tours, slots, leaderboard, t2);
  assert.equal(pick3?.tour.id, 't-p3-open');
  assert.equal(pick3?.rank, 3);

  // Empty leaderboard -> falls back to first visible tour with rank: null
  const fallback = selectFeaturedLeaderboardTour(tours, slots, [], t0);
  assert.equal(fallback?.tour.id, 't-p2-later');
  assert.equal(fallback?.rank, null);

  // No ranked provider has open slots -> falls back to first visible tour with rank: null
  const unrankedFallback = selectFeaturedLeaderboardTour(
    tours,
    slots,
    [{ rank: 1, provider: { id: 'p-1' } }],
    t0
  );
  assert.equal(unrankedFallback?.tour.id, 't-p2-later');
  assert.equal(unrankedFallback?.rank, null);

  // Past all slots -> returns null
  const tEnd = new Date('2026-12-20T00:00:00+07:00');
  assert.equal(selectFeaturedLeaderboardTour(tours, slots, leaderboard, tEnd), null);
  assert.deepEqual(filterUserVisibleTours(tours, slots, tEnd), []);
});

test('operating window rules: check-in, stamping, and attention banner only unlock within [start, end]', () => {
  const tour: Tour = {
    id: 't-op',
    providerId: 'p-op',
    title: 'Chạm Nét Hoa Lam – Trải Nghiệm Gốm Chu Đậu',
    craft: 'Gốm',
    durationMinutes: 120,
    pricePerPerson: 400000,
    maxCapacity: 15,
    description: 'Test',
    highlights: [],
    status: 'published',
    isActive: true,
  };
  const slot: TourSlot = {
    id: 'slot-op-1',
    tourId: tour.id,
    date: '2026-12-29',
    startTime: '21:30',
    startAt: '2026-12-29T14:30:00Z',
    endAt: '2026-12-29T16:30:00Z',
    capacity: 15,
    bookedSeats: 10,
    status: 'open',
  };
  const mkBk = (status: Booking['status'], overrides: Partial<Booking> = {}): Booking => ({
    id: `bk-${status}`,
    code: 'DSS-AMQ776',
    tourId: tour.id,
    slotId: slot.id,
    providerId: tour.providerId,
    visitorId: 'u-1',
    visitorName: 'Nguyễn Văn A',
    visitorCccd: '********4455',
    visitorPhone: '0999888777',
    guests: 10,
    totalAmount: 4000000,
    status,
    paymentStatus: status === 'pending' ? 'unpaid' : 'paid',
    createdAt: '2026-12-29T01:00:00Z',
    holdExpiresAt: '2026-12-29T01:15:00Z',
    slotDate: slot.date,
    slotStartTime: slot.startTime,
    slotStartAt: slot.startAt,
    slotEndAt: slot.endAt,
    ...overrides,
  });

  const confirmedBk = mkBk('confirmed');
  const checkedInBk = mkBk('checked_in');
  const completedBk = mkBk('completed');
  const pendingBk = mkBk('pending');
  const cancelledBk = mkBk('cancelled');

  // Screenshot scenario: 2026-12-29 11:50 VN for a 21:30–23:30 slot
  const beforeStart = new Date('2026-12-29T11:50:00+07:00');
  assert.equal(getSlotOperatingPhase(slot, beforeStart, 120), 'upcoming');
  assert.equal(isSlotInOperatingWindow(slot, beforeStart, 120), false);
  assert.equal(isBookingActionableNow(confirmedBk, slot, tour, beforeStart), false);
  assert.equal(isBookingActionableNow(checkedInBk, slot, tour, beforeStart), false);
  assert.equal(formatSlotOperatingTimeRange(slot, 120), '21:30–23:30');

  // Exact start, mid-session, and exact end are active
  for (const ts of [
    '2026-12-29T21:30:00+07:00',
    '2026-12-29T22:15:00+07:00',
    '2026-12-29T23:30:00+07:00',
  ]) {
    const now = new Date(ts);
    assert.equal(getSlotOperatingPhase(slot, now, 120), 'active');
    assert.equal(isSlotInOperatingWindow(slot, now, 120), true);
    assert.equal(isBookingActionableNow(confirmedBk, slot, tour, now), true);
    assert.equal(isBookingActionableNow(checkedInBk, slot, tour, now), true);
    assert.equal(isBookingActionableNow(completedBk, slot, tour, now), false);
    assert.equal(isBookingActionableNow(pendingBk, slot, tour, now), false);
    assert.equal(isBookingActionableNow(cancelledBk, slot, tour, now), false);
  }

  // After end: locked again and hidden from attention banner
  const afterEnd = new Date('2026-12-29T23:31:00+07:00');
  assert.equal(getSlotOperatingPhase(slot, afterEnd, 120), 'ended');
  assert.equal(isSlotInOperatingWindow(slot, afterEnd, 120), false);
  assert.equal(isBookingActionableNow(confirmedBk, slot, tour, afterEnd), false);
  assert.equal(isBookingActionableNow(checkedInBk, slot, tour, afterEnd), false);

  // Snapshot mismatch guard: historical booking without slotStartAt/slotEndAt must not inherit rescheduled live slot
  const historicalNoIso = mkBk('confirmed', {
    slotDate: '2026-12-21',
    slotStartTime: '09:00',
    slotStartAt: undefined,
    slotEndAt: undefined,
  });
  const resolved = resolveBookingSlotSnapshot(historicalNoIso, slot);
  assert.ok(resolved);
  assert.equal(resolved.startAt, undefined);
  assert.equal(resolved.endAt, undefined);
  assert.equal(
    getBookingOperatingPhase(historicalNoIso, slot, tour, new Date('2026-12-29T22:00:00+07:00')),
    'ended'
  );
});

test('parseCheckInInput accepts signed JWT tokens and DSS-XXXXXX fallback codes', () => {
  assert.deepEqual(parseCheckInInput('aaa.bbb.ccc'), {
    kind: 'token',
    token: 'aaa.bbb.ccc',
  });
  assert.deepEqual(parseCheckInInput('  eyJ.abc.xyz  '), {
    kind: 'token',
    token: 'eyJ.abc.xyz',
  });
  assert.deepEqual(parseCheckInInput('DSS-AMQ776'), {
    kind: 'code',
    code: 'DSS-AMQ776',
  });
  assert.deepEqual(parseCheckInInput('  dss-849201  '), {
    kind: 'code',
    code: 'DSS-849201',
  });
  assert.deepEqual(parseCheckInInput(''), { kind: 'invalid' });
  assert.deepEqual(parseCheckInInput('   '), { kind: 'invalid' });
  assert.deepEqual(parseCheckInInput('a..b'), { kind: 'invalid' });
  assert.deepEqual(parseCheckInInput('BADCODE'), { kind: 'invalid' });
  assert.deepEqual(parseCheckInInput('DSS-12'), { kind: 'invalid' });
});
