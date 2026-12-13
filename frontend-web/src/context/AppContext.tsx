import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  ApiError,
  apiFetch,
  clearStoredTokens,
  getStoredTokens,
  storeTokens,
} from '../api/client';
import {
  mapBooking,
  mapPassportSummary,
  mapProvider,
  mapReview,
  mapSlot,
  mapTour,
  mapUser,
} from '../api/mappers';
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

interface AppContextValue {
  data: AppDataset;
  loading: boolean;
  error: string | null;
  currentUser: User | null;
  currentProvider: Provider | null;
  refreshAll: () => Promise<void>;
  login: (
    phoneOrEmail: string,
    password: string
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
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<AppDataset>({
    providers: [],
    tours: [],
    slots: [],
    bookings: [],
    reviews: [],
    passport: null,
    leaderboard: [],
  });
  const [currentUser, setCurrentUser] = useState<User | null>(null);
  const [currentProvider, setCurrentProvider] = useState<Provider | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadForUser = useCallback(async (user: User | null) => {
    const [catalogRes, reviewsRes, rankingsRes] = await Promise.all([
      apiFetch('/api/v1/catalog', { skipAuth: true }),
      apiFetch('/api/v1/reviews', { skipAuth: true }),
      apiFetch('/api/v1/rankings', { skipAuth: true }),
    ]);

    let providers = (catalogRes.providers || []).map(mapProvider);
    let tours = (catalogRes.tours || []).map(mapTour);
    let slots = (catalogRes.slots || []).map(mapSlot);
    const reviews = (reviewsRes.reviews || []).map(mapReview);
    const leaderboard: LeaderboardEntry[] = (rankingsRes.entries || []).map((e: any) => ({
      rank: e.rank,
      provider: mapProvider(e.provider),
      socialScore: Number(e.social_score ?? 0),
      experienceScore: Number(e.experience_score ?? 0),
      weeklyScore: Number(e.weekly_score ?? 0),
      avgRating: Number(e.avg_rating ?? 0),
      reviewCount: Number(e.review_count ?? 0),
      completedBookings: Number(e.completed_bookings ?? 0),
      antiCheatFlags: e.anti_cheat_flags || [],
    }));

    let bookings: Booking[] = [];
    let passport: PassportSummary | null = null;
    let myProvider: Provider | null = null;

    if (user?.role === 'customer') {
      const [bkRes, ppRes] = await Promise.all([
        apiFetch('/api/v1/bookings/me'),
        apiFetch('/api/v1/passport/me'),
      ]);
      bookings = (bkRes.bookings || []).map(mapBooking);
      passport = mapPassportSummary(ppRes);
    } else if (user?.role === 'provider') {
      const provMeRes = await apiFetch('/api/v1/provider/me');
      // /provider/bookings is 403 until the profile is approved
      const provBkRes =
        provMeRes.provider.verification_status === 'approved'
          ? await apiFetch('/api/v1/provider/bookings')
          : { bookings: [] };
      myProvider = mapProvider(provMeRes.provider);
      const myTours = (provMeRes.tours || []).map(mapTour);
      const mySlots = (provMeRes.slots || []).map(mapSlot);
      // Merge provider's own draft/pending tours & slots with public catalog
      const tourIds = new Set(myTours.map((t: Tour) => t.id));
      tours = [...myTours, ...tours.filter((t) => !tourIds.has(t.id))];
      const slotIds = new Set(mySlots.map((s: TourSlot) => s.id));
      slots = [...mySlots, ...slots.filter((s) => !slotIds.has(s.id))];
      if (!providers.some((p: Provider) => p.id === myProvider!.id)) {
        providers = [myProvider, ...providers];
      }
      bookings = (provBkRes.bookings || []).map(mapBooking);
    }

    setCurrentProvider(myProvider);
    setData({
      providers,
      tours,
      slots,
      bookings,
      reviews,
      passport,
      leaderboard,
    });
  }, []);

  const refreshAll = useCallback(async () => {
    setError(null);
    try {
      let user: User | null = null;
      const { accessToken } = getStoredTokens();
      if (accessToken) {
        try {
          const meRes = await apiFetch('/api/v1/auth/me');
          user = mapUser(meRes.user);
        } catch {
          clearStoredTokens();
          user = null;
        }
      }
      setCurrentUser(user);
      await loadForUser(user);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Không thể kết nối máy chủ.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [loadForUser]);

  useEffect(() => {
    refreshAll();
    // Admin actions happen in another tab/app: reload when the user comes back.
    window.addEventListener('focus', refreshAll);
    return () => window.removeEventListener('focus', refreshAll);
  }, [refreshAll]);

  const login = async (phoneOrEmail: string, password: string) => {
    try {
      const res = await apiFetch('/api/v1/auth/login', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({ identifier: phoneOrEmail, password }),
      });
      storeTokens(res.access_token, res.refresh_token);
      const user = mapUser(res.user);
      setCurrentUser(user);
      await loadForUser(user);
      return { ok: true as const, user, redirectTo: res.redirect_to || '/' };
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Đăng nhập thất bại.';
      return { ok: false as const, error: msg };
    }
  };

  const register = async (payload: RegisterPayload) => {
    try {
      const res = await apiFetch('/api/v1/auth/register', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify({
          role: payload.role,
          name: payload.name,
          phone: payload.phone,
          password: payload.password,
          email: payload.email || undefined,
          cccd: payload.cccd || undefined,
          craft: payload.craft || undefined,
          address: payload.address || undefined,
          artisan_name: payload.artisanName || undefined,
        }),
      });
      storeTokens(res.access_token, res.refresh_token);
      const user = mapUser(res.user);
      setCurrentUser(user);
      await loadForUser(user);
      return { ok: true as const, user, redirectTo: res.redirect_to || '/' };
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Đăng ký tài khoản thất bại.';
      return { ok: false as const, error: msg };
    }
  };

  const logout = async () => {
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    clearStoredTokens();
    setCurrentUser(null);
    setCurrentProvider(null);
    await loadForUser(null);
  };

  const createBooking = async (input: CreateBookingInput) => {
    if (!currentUser || currentUser.role !== 'customer') {
      return {
        ok: false as const,
        error: 'Vui lòng đăng nhập tài khoản Khách (User) để đặt trải nghiệm.',
      };
    }
    try {
      const idemKey =
        input.idempotencyKey ||
        `bk-${input.tourId.slice(-4)}-${input.slotId.slice(-4)}-${Date.now()}`;
      const res = await apiFetch('/api/v1/bookings', {
        method: 'POST',
        headers: { 'Idempotency-Key': idemKey },
        body: JSON.stringify({
          tour_id: input.tourId,
          slot_id: input.slotId,
          guests: input.guests,
          visitor_name: input.visitorName,
          visitor_cccd: input.visitorCccd,
          visitor_phone: input.visitorPhone,
          visitor_email: input.visitorEmail || undefined,
          selected_addon_ids: input.selectedAddonIds || [],
          companions: input.companions || [],
          voucher_code: input.voucherCode || undefined,
        }),
      });
      const booking = mapBooking(res.booking);
      await loadForUser(currentUser);
      return { ok: true as const, booking };
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Không thể tạo đơn đặt suất.';
      return { ok: false as const, error: msg };
    }
  };

  const cancelBookingByUser = async (bookingId: string) => {
    try {
      const res = await apiFetch(`/api/v1/bookings/${bookingId}/cancel`, {
        method: 'POST',
      });
      await loadForUser(currentUser);
      return { ok: true, message: res.message || 'Đã hủy đơn.' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof ApiError ? err.message : 'Không thể hủy đơn.',
      };
    }
  };

  const rescheduleBooking = async (bookingId: string, newSlotId: string) => {
    try {
      const res = await apiFetch(`/api/v1/bookings/${bookingId}/reschedule`, {
        method: 'POST',
        body: JSON.stringify({ new_slot_id: newSlotId }),
      });
      await loadForUser(currentUser);
      return { ok: true, message: res.message || 'Đã đổi lịch.' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof ApiError ? err.message : 'Không thể đổi lịch.',
      };
    }
  };

  const checkInBooking = async (params: { token?: string; code?: string }) => {
    if (!currentUser || currentUser.role !== 'provider' || !currentProvider) {
      return {
        ok: false,
        message: 'Chỉ tài khoản Làng nghề (Provider) đã đăng nhập mới được check-in.',
      };
    }
    try {
      const res = await apiFetch('/api/v1/provider/checkin', {
        method: 'POST',
        body: JSON.stringify(params),
      });
      await loadForUser(currentUser);
      return { ok: true, message: res.message || 'Check-in thành công.' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof ApiError ? err.message : 'Check-in thất bại.',
      };
    }
  };

  const stampBookingComplete = async (bookingIdOrCode: string) => {
    if (!currentUser || currentUser.role !== 'provider' || !currentProvider) {
      return {
        ok: false,
        message: 'Chỉ tài khoản Làng nghề (Provider) mới có quyền hoàn tất & đóng dấu.',
      };
    }
    try {
      const res = await apiFetch(
        `/api/v1/provider/bookings/${encodeURIComponent(bookingIdOrCode)}/complete`,
        { method: 'POST', body: JSON.stringify({}) }
      );
      await loadForUser(currentUser);
      return { ok: true, message: res.message || 'Đã hoàn tất & đóng dấu.' };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof ApiError ? err.message : 'Không thể hoàn tất đơn.',
      };
    }
  };

  const updateBookingCraftStatus = async (
    bookingId: string,
    craftStatus: CraftDeliveryStatus,
    craftNote?: string
  ) => {
    await apiFetch(`/api/v1/provider/bookings/${bookingId}/craft-status`, {
      method: 'PATCH',
      body: JSON.stringify({ craft_status: craftStatus, craft_note: craftNote }),
    });
    await loadForUser(currentUser);
  };

  const submitReview = async (bookingId: string, rating: number, comment: string) => {
    try {
      await apiFetch('/api/v1/reviews', {
        method: 'POST',
        body: JSON.stringify({ booking_id: bookingId, rating, comment }),
      });
      await loadForUser(currentUser);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof ApiError ? err.message : 'Không thể gửi đánh giá.',
      };
    }
  };

  const replyToReview = async (reviewId: string, replyText: string) => {
    await apiFetch(`/api/v1/provider/reviews/${reviewId}/reply`, {
      method: 'POST',
      body: JSON.stringify({ reply: replyText }),
    });
    await loadForUser(currentUser);
  };

  const createProviderTour = async (input: CreateTourInput) => {
    try {
      const res = await apiFetch('/api/v1/provider/tours', {
        method: 'POST',
        body: JSON.stringify({
          title: input.title,
          craft: input.craft,
          duration_minutes: input.durationMinutes,
          price_per_person: input.pricePerPerson,
          max_capacity: input.maxCapacity,
          description: input.description,
          highlights: input.highlights,
          image_url: input.imageUrl || undefined,
          group_discount_min_guests: input.groupDiscountMinGuests || undefined,
          group_discount_percent: input.groupDiscountPercent || undefined,
          addons: input.addons || [],
          submit_for_review: input.submitForReview ?? true,
        }),
      });
      await loadForUser(currentUser);
      return { ok: true as const, tour: mapTour(res.tour) };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof ApiError ? err.message : 'Không thể tạo tour mới.',
      };
    }
  };

  const updateProviderTour = async (input: UpdateTourInput) => {
    try {
      const res = await apiFetch(`/api/v1/provider/tours/${input.tourId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: input.title,
          craft: input.craft,
          duration_minutes: input.durationMinutes,
          price_per_person: input.pricePerPerson,
          max_capacity: input.maxCapacity,
          description: input.description,
          highlights: input.highlights,
          image_url: input.imageUrl ?? undefined,
          group_discount_min_guests: input.groupDiscountMinGuests ?? null,
          group_discount_percent: input.groupDiscountPercent ?? null,
          addons: input.addons || [],
        }),
      });
      await loadForUser(currentUser);
      return { ok: true as const, tour: mapTour(res.tour) };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof ApiError ? err.message : 'Không thể cập nhật tour.',
      };
    }
  };

  const submitTourForReview = async (tourId: string) => {
    try {
      await apiFetch(`/api/v1/provider/tours/${tourId}/submit`, { method: 'POST' });
      await loadForUser(currentUser);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof ApiError ? err.message : 'Không thể gửi duyệt tour.',
      };
    }
  };

  const toggleTourActive = async (tourId: string) => {
    await apiFetch(`/api/v1/provider/tours/${tourId}/toggle-active`, {
      method: 'POST',
    });
    await loadForUser(currentUser);
  };

  const uploadTourImage = async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await apiFetch<{ url: string }>('/api/v1/uploads/images', {
      method: 'POST',
      body: form,
    });
    return res.url;
  };

  const createProviderSlot = async (input: CreateSlotInput) => {
    const res = await apiFetch('/api/v1/provider/slots', {
      method: 'POST',
      body: JSON.stringify({
        tour_id: input.tourId,
        date: input.date,
        start_time: input.startTime,
        capacity: input.capacity,
      }),
    });
    await loadForUser(currentUser);
    return mapSlot(res.slot);
  };

  const createRecurringProviderSlots = async (input: CreateRecurringSlotsInput) => {
    const res = await apiFetch('/api/v1/provider/slots/recurring', {
      method: 'POST',
      body: JSON.stringify({
        tour_id: input.tourId,
        start_date: input.startDate,
        end_date: input.endDate,
        weekdays: input.weekdays,
        start_time: input.startTime,
        capacity: input.capacity,
      }),
    });
    await loadForUser(currentUser);
    return (res.slots || []).map(mapSlot);
  };

  const toggleSlotLocked = async (slotId: string) => {
    await apiFetch(`/api/v1/provider/slots/${slotId}/toggle-lock`, {
      method: 'POST',
    });
    await loadForUser(currentUser);
  };

  const updateSlotCapacity = async (slotId: string, delta: number) => {
    await apiFetch(`/api/v1/provider/slots/${slotId}/capacity`, {
      method: 'PATCH',
      body: JSON.stringify({ delta }),
    });
    await loadForUser(currentUser);
  };

  return (
    <AppContext.Provider
      value={{
        data,
        loading,
        error,
        currentUser,
        currentProvider,
        refreshAll,
        login,
        register,
        logout,
        createBooking,
        cancelBookingByUser,
        rescheduleBooking,
        checkInBooking,
        stampBookingComplete,
        updateBookingCraftStatus,
        submitReview,
        replyToReview,
        createProviderTour,
        updateProviderTour,
        submitTourForReview,
        toggleTourActive,
        uploadTourImage,
        createProviderSlot,
        createRecurringProviderSlots,
        toggleSlotLocked,
        updateSlotCapacity,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error('useApp must be used inside AppProvider');
  }
  return ctx;
}
