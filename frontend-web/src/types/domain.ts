export type UserRole = 'customer' | 'provider';

export const CRAFT_CATEGORIES = [
  'Gốm',
  'Dệt',
  'Nón lá',
  'Tò he',
  'Tranh dân gian',
  'Mây tre đan',
  'Đúc đồng',
  'Sơn mài',
  'Chạm khắc gỗ',
  'Làm hương',
  'Làm giấy dó',
  'Đá mỹ nghệ',
] as const;

export type CraftCategory = (typeof CRAFT_CATEGORIES)[number];

export interface User {
  id: string;
  name: string;
  phone: string;
  email?: string;
  cccd?: string;
  role: UserRole;
  roles: string[];
  providerId?: string;
  createdAt: string;
}

export type ProviderVerificationStatus = 'pending' | 'approved' | 'rejected';

export interface Provider {
  id: string;
  name: string;
  artisanName: string;
  craft: CraftCategory | string;
  address: string;
  province: string;
  phone: string;
  bio: string;
  description?: string;
  verificationStatus: ProviderVerificationStatus;
  commissionRate: number;
  communityScore: number;
  experienceScore: number;
  bankName: string;
  bankAccount: string;
  bankOwner: string;
  stampTitle: string;
  stampLocation: string;
  stampedVisitorsCount?: number;
  totalStampsIssued?: number;
  craftStatusCounts?: Partial<Record<CraftDeliveryStatus, number>>;
}

export interface TourAddon {
  id: string;
  name: string;
  price: number;
  description?: string;
}

export type TourStatus =
  | 'draft'
  | 'pending_review'
  | 'published'
  | 'suspended'
  | 'archived'
  | 'rejected'
  | 'deleted';

export interface Tour {
  id: string;
  providerId: string;
  title: string;
  craft: CraftCategory | string;
  durationMinutes: number;
  pricePerPerson: number;
  maxCapacity: number;
  description: string;
  highlights: string[];
  imageUrl?: string;
  status: TourStatus;
  reviewNotes?: string;
  autoDeleteAt?: string;
  hasPendingRevision?: boolean;
  isActive: boolean;
  groupDiscountMinGuests?: number;
  groupDiscountPercent?: number;
  addons?: TourAddon[];
}

export interface TourSlot {
  id: string;
  tourId: string;
  date: string; // YYYY-MM-DD (VN UTC+7)
  startTime: string; // HH:mm (VN UTC+7)
  startAt?: string;
  endAt?: string;
  capacity: number;
  bookedSeats: number;
  status?: 'open' | 'full' | 'closed' | 'cancelled' | 'done';
  isLocked?: boolean;
}

export type BookingStatus =
  | 'pending'
  | 'confirmed'
  | 'checked_in'
  | 'completed'
  | 'cancelled'
  | 'expired'
  | 'no_show'
  | 'refunded';

export type PaymentStatus =
  | 'unpaid'
  | 'paid'
  | 'non_refundable'
  | 'refund_pending'
  | 'partially_refunded'
  | 'refunded'
  | 'refund_failed'
  | 'refund_rejected';

export type CraftDeliveryStatus =
  | 'none'
  | 'crafting'
  | 'ready_pickup'
  | 'shipped'
  | 'delivered';

export interface BookingCompanion {
  name: string;
  phone: string;
}

export interface Booking {
  id: string;
  code: string;
  tourId: string;
  slotId: string;
  providerId: string;
  visitorId: string;
  visitorName: string;
  visitorCccd: string;
  visitorPhone: string;
  visitorEmail?: string;
  guests: number;
  totalAmount: number;
  discountAmount?: number;
  voucherCode?: string;
  selectedAddons?: TourAddon[];
  companions?: BookingCompanion[];
  status: BookingStatus;
  paymentStatus: PaymentStatus;
  capturedAmount?: number;
  retainedAmount?: number;
  refundStatus?: string;
  refundReason?: string;
  effectiveRefundPercent?: number | null;
  tourTitle?: string;
  tourStatus?: TourStatus;
  providerName?: string;
  slotDate?: string;
  slotStartTime?: string;
  slotStartAt?: string;
  slotEndAt?: string;
  orderRef?: string;
  paymentUrl?: string;
  canRetryPayment?: boolean;
  checkinToken?: string;
  checkinMethod?: 'qr' | 'code_fallback';
  createdAt: string;
  holdExpiresAt: string;
  paidAt?: string;
  checkedInAt?: string;
  stampedAt?: string;
  rescheduleCount?: number;
  craftStatus?: CraftDeliveryStatus;
  craftNote?: string;
  craftUpdatedAt?: string;
  cancelledReason?: string;
  cancelledAt?: string;
  refundAmount?: number;
  reviewId?: string;
}

export interface Review {
  id: string;
  bookingId: string;
  tourId: string;
  providerId: string;
  visitorId: string;
  visitorName: string;
  rating: number;
  comment: string;
  createdAt: string;
  providerReply?: string;
  repliedAt?: string;
}

export interface PassportStamp {
  id: string;
  visitorId: string;
  providerId: string;
  tourId: string;
  bookingId: string;
  title: string;
  village: string;
  craft: CraftCategory | string;
  geoVerified?: boolean;
  stampedAt: string;
}

export interface PassportSummary {
  level: 'explorer' | 'ambassador' | 'legend';
  levelLabel: string;
  totalStamps: number;
  distinctCrafts: number;
  unlockedVouchers: string[];
  usedVouchers?: string[];
  badges: Array<{
    id: string;
    title: string;
    description: string;
    requirementLabel: string;
    unlocked: boolean;
    progressCurrent: number;
    progressTarget: number;
    rewardCode?: string;
    rewardUsed?: boolean;
  }>;
  stamps: PassportStamp[];
}
