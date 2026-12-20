import type {
  Booking,
  Provider,
  Review,
  Tour,
  TourSlot,
} from '../types/domain';
import { getBookingRetainedAmount } from './workflow';

export function formatVND(amount: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(amount)) + ' đ';
}

export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  if (hours === 0) return `${mins} phút`;
  if (mins === 0) return `${hours} giờ`;
  return `${hours} giờ ${mins} phút`;
}

export function formatSlotDate(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return dateStr;
  const dt = new Date(Date.UTC(y, m - 1, d));
  const weekdays = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
  const wd = weekdays[dt.getUTCDay()];
  const dd = String(d).padStart(2, '0');
  const mm = String(m).padStart(2, '0');
  return `${wd}, ${dd}/${mm}/${y}`;
}

export function getSlotRemaining(slot: TourSlot): number {
  return Math.max(0, slot.capacity - slot.bookedSeats);
}

export function computeWeeklyScore(
  communityScore: number,
  experienceScore: number
): number {
  return Math.round((0.4 * communityScore + 0.6 * experienceScore) * 10) / 10;
}

export interface LeaderboardEntry {
  rank: number;
  provider: Provider;
  socialScore: number;
  experienceScore: number;
  weeklyScore: number;
  avgRating: number;
  reviewCount: number;
  completedBookings: number;
  antiCheatFlags?: string[];
}

export function computeLeaderboard(
  providers: Provider[],
  reviews: Review[],
  bookings: Booking[]
): LeaderboardEntry[] {
  const entries = providers.map((provider) => {
    const provReviews = reviews.filter((r) => r.providerId === provider.id);
    const reviewCount = provReviews.length;
    const avgRating =
      reviewCount > 0
        ? Math.round(
            (provReviews.reduce((acc, r) => acc + r.rating, 0) / reviewCount) *
              10
          ) / 10
        : 0;
    const completedBookings = bookings.filter(
      (b) => b.providerId === provider.id && b.status === 'completed'
    ).length;

    // Align with PRD FR-010 (no arbitrary 50/50 blend with static score)
    const expScore =
      reviewCount > 0 || completedBookings > 0
        ? Math.round((avgRating * 2 + reviewCount + completedBookings) * 10) / 10
        : provider.experienceScore;
    const socialScore = provider.communityScore;
    const weeklyScore = computeWeeklyScore(socialScore, expScore);

    return {
      rank: 0,
      provider,
      socialScore,
      experienceScore: expScore,
      weeklyScore,
      avgRating,
      reviewCount,
      completedBookings,
    };
  });

  entries.sort((a, b) => b.weeklyScore - a.weeklyScore);
  return entries.map((item, idx) => ({
    ...item,
    rank: idx + 1,
  }));
}

export interface StatementRow {
  bookingId: string;
  bookingCode: string;
  date: string;
  tourTitle: string;
  visitorName: string;
  guests: number;
  grossAmount: number;
  platformFee: number;
  netPayout: number;
  status: Booking['status'];
}

export interface MonthlyRevenuePoint {
  label: string;
  gross: number;
  net: number;
  bookings: number;
}

export interface ProviderDashboardMetrics {
  grossRevenue: number;
  platformFee: number;
  netPayout: number;
  commissionPercent: number;
  pendingPaymentCount: number;
  confirmedCount: number;
  checkedInCount: number;
  completedCount: number;
  totalSeatsCapacity: number;
  totalSeatsBooked: number;
  occupancyRate: number;
  avgRating: number;
  reviewCount: number;
  statementRows: StatementRow[];
  monthlySeries: MonthlyRevenuePoint[];
}

export function computeProviderDashboardMetrics(
  providerId: string,
  tours: Tour[],
  slots: TourSlot[],
  bookings: Booking[],
  reviews: Review[],
  commissionPercent = 10
): ProviderDashboardMetrics {
  const feeRate = commissionPercent / 100;
  const providerTours = tours.filter((t) => t.providerId === providerId);
  const tourMap = new Map(providerTours.map((t) => [t.id, t]));
  const tourIds = new Set(providerTours.map((t) => t.id));
  const providerSlots = slots.filter((s) => tourIds.has(s.tourId));
  const providerBookings = bookings.filter((b) => b.providerId === providerId);
  const providerReviews = reviews.filter((r) => r.providerId === providerId);

  const revenueItems = providerBookings
    .map((b) => ({ booking: b, retained: getBookingRetainedAmount(b) }))
    .filter((item) => item.retained > 0);
  const grossRevenue = revenueItems.reduce((sum, item) => sum + item.retained, 0);
  const platformFee = Math.round(grossRevenue * feeRate);
  const netPayout = grossRevenue - platformFee;

  const pendingPaymentCount = providerBookings.filter(
    (b) => b.status === 'pending'
  ).length;
  const confirmedCount = providerBookings.filter(
    (b) => b.status === 'confirmed'
  ).length;
  const checkedInCount = providerBookings.filter(
    (b) => b.status === 'checked_in'
  ).length;
  const completedCount = providerBookings.filter(
    (b) => b.status === 'completed'
  ).length;

  const totalSeatsCapacity = providerSlots.reduce((s, slot) => s + slot.capacity, 0);
  const totalSeatsBooked = providerSlots.reduce(
    (s, slot) => s + slot.bookedSeats,
    0
  );
  const occupancyRate =
    totalSeatsCapacity > 0
      ? Math.round((totalSeatsBooked / totalSeatsCapacity) * 100)
      : 0;

  const reviewCount = providerReviews.length;
  const avgRating =
    reviewCount > 0
      ? Math.round(
          (providerReviews.reduce((acc, r) => acc + r.rating, 0) / reviewCount) *
            10
        ) / 10
      : 0;

  const statementRows: StatementRow[] = revenueItems
    .slice()
    .sort((a, b) => b.booking.createdAt.localeCompare(a.booking.createdAt))
    .map(({ booking: b, retained }) => {
      const fee = Math.round(retained * feeRate);
      return {
        bookingId: b.id,
        bookingCode: b.code,
        date: b.createdAt.slice(0, 10),
        tourTitle: tourMap.get(b.tourId)?.title || b.tourTitle || 'Trải nghiệm làng nghề',
        visitorName: b.visitorName,
        guests: b.guests,
        grossAmount: retained,
        platformFee: fee,
        netPayout: retained - fee,
        status: b.status,
      };
    });

  // Compute real monthly revenue series from persisted bookings (UTC+7) — NO hardcoded T7-T11!
  const monthBuckets = new Map<string, MonthlyRevenuePoint>();
  for (const { booking: b, retained } of revenueItems) {
    const dt = new Date(new Date(b.paidAt || b.createdAt).getTime() + 7 * 3600 * 1000);
    const ym = dt.toISOString().slice(0, 7);
    const label = `T${dt.getUTCMonth() + 1}`;
    const existing = monthBuckets.get(ym) || {
      label,
      gross: 0,
      net: 0,
      bookings: 0,
    };
    const fee = Math.round(retained * feeRate);
    existing.gross += retained;
    existing.net += retained - fee;
    existing.bookings += 1;
    monthBuckets.set(ym, existing);
  }
  const monthlySeries = Array.from(monthBuckets.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([, v]) => v);

  return {
    grossRevenue,
    platformFee,
    netPayout,
    commissionPercent,
    pendingPaymentCount,
    confirmedCount,
    checkedInCount,
    completedCount,
    totalSeatsCapacity,
    totalSeatsBooked,
    occupancyRate,
    avgRating,
    reviewCount,
    statementRows,
    monthlySeries,
  };
}

export function buildStatementCsv(
  rows: StatementRow[],
  commissionPercent = 10
): string {
  const escapeCell = (val: string | number): string => {
    let str = String(val);
    if (typeof val === 'string' && /^[=+\-@\t\r]/.test(str)) {
      str = `'${str}`;
    }
    if (str.includes(',') || str.includes('"') || str.includes('\n') || str.includes('\r')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const netPct = 100 - commissionPercent;
  const header = [
    'Mã đơn',
    'Ngày tạo',
    'Trải nghiệm',
    'Khách hàng',
    'Số khách',
    'Tổng thu (VND)',
    `Phí nền tảng ${commissionPercent}% (VND)`,
    `Thực nhận ${netPct}% (VND)`,
    'Trạng thái',
  ];
  const lines = [
    header.map(escapeCell).join(','),
    ...rows.map((r) =>
      [
        r.bookingCode,
        r.date,
        r.tourTitle,
        r.visitorName,
        r.guests,
        r.grossAmount,
        r.platformFee,
        r.netPayout,
        r.status,
      ]
        .map(escapeCell)
        .join(',')
    ),
  ];
  return '\uFEFF' + lines.join('\n');
}

export function isBookingCheckedIn(status: Booking['status']): boolean {
  return status === 'checked_in' || status === 'completed';
}

export function canReviewBooking(booking: Booking): boolean {
  return isBookingCheckedIn(booking.status) && !booking.reviewId;
}
