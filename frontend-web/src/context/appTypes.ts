import type {
  Booking,
  BookingCompanion,
  CraftCategory,
  CraftDeliveryStatus,
  PassportSummary,
  Provider,
  Review,
  Tour,
  TourAddon,
  TourSlot,
  User,
  UserRole,
} from '../types/domain';
import type { LeaderboardEntry } from '../utils/business';

export interface AppDataset {
  providers: Provider[];
  tours: Tour[];
  slots: TourSlot[];
  bookings: Booking[];
  reviews: Review[];
  passport: PassportSummary | null;
  leaderboard: LeaderboardEntry[];
}

export interface RegisterPayload {
  role: UserRole;
  name: string;
  phone: string;
  password: string;
  email?: string;
  cccd?: string;
  craft?: CraftCategory | string;
  address?: string;
  artisanName?: string;
}

export interface CreateBookingInput {
  tourId: string;
  slotId: string;
  guests: number;
  visitorName: string;
  visitorCccd: string;
  visitorPhone: string;
  visitorEmail?: string;
  selectedAddonIds?: string[];
  companions?: BookingCompanion[];
  voucherCode?: string;
  idempotencyKey?: string;
}

export interface CreateTourInput {
  title: string;
  craft: CraftCategory | string;
  durationMinutes: number;
  pricePerPerson: number;
  maxCapacity: number;
  description: string;
  highlights: string[];
  imageUrl?: string;
  groupDiscountMinGuests?: number;
  groupDiscountPercent?: number;
  addons?: TourAddon[];
  submitForReview?: boolean;
  idempotencyKey?: string;
}

export interface UpdateTourInput extends CreateTourInput {
  tourId: string;
}

export interface CreateSlotInput {
  tourId: string;
  date: string;
  startTime: string;
  capacity: number;
}

export interface CreateRecurringSlotsInput {
  tourId: string;
  startDate: string;
  endDate: string;
  weekdays: number[];
  startTime: string;
  capacity: number;
}

export interface RescheduleSlotInput {
  slotId: string;
  date: string;
  startTime: string;
  capacity?: number;
}

export interface AppContextValue {
  data: AppDataset;
  loading: boolean;
  publicLoading: boolean;
  authLoading: boolean;
  error: string | null;
  currentUser: User | null;
  currentProvider: Provider | null;
  aiStatus: { enabled: boolean; features: string[] };
  refreshAll: () => Promise<void>;
  login: (
    phoneOrEmail: string,
    password: string,
    role?: UserRole
  ) => Promise<{ ok: true; user: User; redirectTo: string } | { ok: false; error: string }>;
  register: (
    payload: RegisterPayload
  ) => Promise<{ ok: true; user: User; redirectTo: string } | { ok: false; error: string }>;
  logout: () => Promise<void>;
  createBooking: (
    input: CreateBookingInput
  ) => Promise<{ ok: true; booking: Booking } | { ok: false; error: string }>;
  cancelBookingByUser: (
    bookingId: string
  ) => Promise<{ ok: boolean; message: string }>;
  rescheduleBooking: (
    bookingId: string,
    newSlotId: string
  ) => Promise<{ ok: boolean; message: string }>;
  fetchBookingRescheduleSlots: (bookingId: string) => Promise<TourSlot[]>;
  demoPayBooking: (
    bookingId: string
  ) => Promise<{ ok: true; outcome: string; booking?: Booking } | { ok: false; error: string }>;
  retryBookingPayment: (
    bookingId: string
  ) => Promise<
    | { ok: true; created: boolean; orderRef?: string; paymentUrl?: string; booking?: Booking }
    | { ok: false; error: string }
  >;
  checkInBooking: (params: {
    token?: string;
    code?: string;
  }) => Promise<{ ok: boolean; message: string }>;
  stampBookingComplete: (
    bookingIdOrCode: string
  ) => Promise<{ ok: boolean; message: string }>;
  updateBookingCraftStatus: (
    bookingId: string,
    craftStatus: CraftDeliveryStatus,
    craftNote?: string
  ) => Promise<void>;
  submitReview: (
    bookingId: string,
    rating: number,
    comment: string
  ) => Promise<{ ok: boolean; error?: string }>;
  replyToReview: (reviewId: string, replyText: string) => Promise<void>;
  updateProviderDescription: (
    description: string
  ) => Promise<{ ok: true; provider: Provider } | { ok: false; error: string }>;
  createProviderTour: (
    input: CreateTourInput
  ) => Promise<{ ok: true; tour: Tour } | { ok: false; error: string }>;
  updateProviderTour: (
    input: UpdateTourInput
  ) => Promise<{ ok: true; tour: Tour } | { ok: false; error: string }>;
  submitTourForReview: (tourId: string) => Promise<{ ok: boolean; error?: string }>;
  toggleTourActive: (tourId: string) => Promise<void>;
  uploadTourImage: (file: File) => Promise<string>;
  createProviderSlot: (input: CreateSlotInput) => Promise<TourSlot>;
  createRecurringProviderSlots: (input: CreateRecurringSlotsInput) => Promise<TourSlot[]>;
  toggleSlotLocked: (slotId: string) => Promise<void>;
  updateSlotCapacity: (slotId: string, delta: number) => Promise<void>;
  rescheduleProviderSlot: (input: RescheduleSlotInput) => Promise<TourSlot>;
}
