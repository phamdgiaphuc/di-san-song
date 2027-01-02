import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  ApiError,
  type AiStatus,
  aiStatus as fetchAiStatus,
  apiFetch,
  broadcastSessionInvalidated,
  clearStoredTokens,
  getStoredTokens,
  setOnAuthInvalidated,
  storeTokens,
} from '../api/client';
import {
  mapBooking,
  mapPassportSummary,
  mapProvider,
  mapSlot,
  mapTour,
  mapUser,
} from '../api/mappers';
import type { Booking, CraftDeliveryStatus, PassportSummary, Provider, Tour, TourSlot, User, UserRole } from '../types/domain';
import {
  applyProviderOverlay,
  applyPublicData,
  mapPublicBootstrapPayload,
  type ProviderOverlay,
} from './bootstrapMerge';
import type {
  AppDataset,
  RegisterPayload,
  CreateBookingInput,
  CreateTourInput,
  UpdateTourInput,
  CreateSlotInput,
  CreateRecurringSlotsInput,
  RescheduleSlotInput,
  AppContextValue,
} from './appTypes';

const AppContext = createContext<AppContextValue | null>(null);
const FOCUS_STALE_MS = 60_000;
const AUTH_FOCUS_CHECK_MS = 5_000;
const BOOKINGS_PAGE_SIZE = 200;
const BOOKINGS_MAX_PAGES = 10;

function clearAiChatHistory() {
  try {
    sessionStorage.removeItem('disansong_ai_chat_v1');
  } catch {
    // ignore storage errors
  }
}

async function fetchAllBookings(
  endpoint: string,
  ignore403 = false
): Promise<any[]> {
  const all: any[] = [];
  for (let page = 0; page < BOOKINGS_MAX_PAGES; page += 1) {
    const offset = page * BOOKINGS_PAGE_SIZE;
    let res: any;
    try {
      res = await apiFetch(`${endpoint}?limit=${BOOKINGS_PAGE_SIZE}&offset=${offset}`);
    } catch (err) {
      if (ignore403 && err instanceof ApiError && err.status === 403) {
        return all;
      }
      throw err;
    }
    const batch = Array.isArray(res?.bookings) ? res.bookings : [];
    all.push(...batch);
    const total = typeof res?.total === 'number' ? res.total : null;
    if (batch.length === 0 || (total !== null ? all.length >= total : batch.length < BOOKINGS_PAGE_SIZE)) {
      break;
    }
  }
  return all;
}

async function fetchPublicBootstrap(fresh: boolean) {
  const suffix = fresh ? '?fresh=1' : '';
  try {
    return await apiFetch(`/api/v1/bootstrap${suffix}`, { skipAuth: true });
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) {
      const [catalogRes, reviewsRes, rankingsRes] = await Promise.all([
        apiFetch(`/api/v1/catalog${suffix}`, { skipAuth: true }),
        apiFetch(`/api/v1/reviews${suffix}`, { skipAuth: true }),
        apiFetch(`/api/v1/rankings${suffix}`, { skipAuth: true }),
      ]);
      return {
        providers: catalogRes.providers || [],
        tours: catalogRes.tours || [],
        slots: catalogRes.slots || [],
        reviews: reviewsRes.reviews || [],
        rankings: rankingsRes,
      };
    }
    throw err;
  }
}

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
  const [aiStatusState, setAiStatusState] = useState<AiStatus>({ enabled: false, features: [] });
  const [publicLoading, setPublicLoading] = useState<boolean>(true);
  const [authLoading, setAuthLoading] = useState<boolean>(() => {
    const { accessToken, refreshToken } = getStoredTokens();
    return Boolean(accessToken || refreshToken);
  });
  const [error, setError] = useState<string | null>(null);
  const lastFetchedAtRef = useRef<number>(0);
  const lastAuthCheckAtRef = useRef<number>(0);
  const refreshSeqRef = useRef<number>(0);
  const currentUserRef = useRef<User | null>(null);
  const currentProviderRef = useRef<Provider | null>(null);
  const providerOverlayRef = useRef<ProviderOverlay | null>(null);
  const inFlightRef = useRef<Promise<void> | null>(null);

  useEffect(() => {
    currentUserRef.current = currentUser;
  }, [currentUser]);

  useEffect(() => {
    currentProviderRef.current = currentProvider;
  }, [currentProvider]);

  const loadForUser = useCallback(
    async (
      user: User | null,
      options?: { fresh?: boolean; prefetchedPublic?: any }
    ) => {
      const fresh = Boolean(options?.fresh);
      const pub = options?.prefetchedPublic ?? (await fetchPublicBootstrap(fresh));
      const pubMapped = mapPublicBootstrapPayload(pub);

      let bookings: Booking[] = [];
      let passport: PassportSummary | null = null;
      let myProvider: Provider | null = null;
      let overlay: ProviderOverlay | null = null;

      if (user?.role === 'customer') {
        const [bkRows, ppRes] = await Promise.all([
          fetchAllBookings('/api/v1/bookings/me'),
          apiFetch('/api/v1/passport/me'),
        ]);
        bookings = bkRows.map(mapBooking);
        passport = mapPassportSummary(ppRes);
      } else if (user?.role === 'provider') {
        // /provider/bookings returns 403 until approved; fetch in parallel and ignore 403.
        const [provMeRes, provBkRows] = await Promise.all([
          apiFetch('/api/v1/provider/me'),
          fetchAllBookings('/api/v1/provider/bookings', true),
        ]);
        const verifiedBookings =
          provMeRes.provider.verification_status === 'approved' ? provBkRows : [];
        myProvider = mapProvider(provMeRes.provider);
        overlay = {
          provider: myProvider,
          tours: (provMeRes.tours || []).map(mapTour),
          slots: (provMeRes.slots || []).map(mapSlot),
          bookings: verifiedBookings.map(mapBooking),
        };
        bookings = overlay.bookings;
      }

      providerOverlayRef.current = overlay;
      lastFetchedAtRef.current = Date.now();
      setCurrentProvider(myProvider);
      setData((prev) => {
        const base = applyPublicData(prev, pubMapped, overlay);
        if (overlay) return base;
        return { ...base, bookings, passport };
      });
    },
    []
  );

  const runRefresh = useCallback(
    async (fresh: boolean) => {
      if (inFlightRef.current && !fresh) {
        return inFlightRef.current;
      }

      const seq = ++refreshSeqRef.current;
      const isCurrent = () => seq === refreshSeqRef.current;

      const task = (async () => {
        setError(null);

        // 1. Public bootstrap updates UI immediately without waiting on auth or AI status.
        const publicTask = fetchPublicBootstrap(fresh)
          .then((pub) => {
            if (!isCurrent()) return;
            const pubMapped = mapPublicBootstrapPayload(pub);
            lastFetchedAtRef.current = Date.now();
            setData((prev) => applyPublicData(prev, pubMapped, providerOverlayRef.current));
            setPublicLoading(false);
          })
          .catch((err) => {
            if (!isCurrent()) return;
            const msg = err instanceof Error ? err.message : 'Không thể kết nối máy chủ.';
            setError(msg);
            setPublicLoading(false);
          });

        // 2. AI status is strictly non-blocking and never delays public or auth rendering.
        void fetchAiStatus()
          .catch(() => ({ enabled: false, features: [] }))
          .then((nextAiStatus) => {
            if (isCurrent()) {
              setAiStatusState(nextAiStatus);
            }
          });

        // 3. Auth + private data load independently; RoleGuard waits only on authLoading.
        const { accessToken, refreshToken } = getStoredTokens();
        let authTask: Promise<void>;
        if (!accessToken && !refreshToken) {
          providerOverlayRef.current = null;
          setCurrentUser(null);
          setCurrentProvider(null);
          setData((prev) =>
            prev.bookings.length === 0 && prev.passport === null
              ? prev
              : { ...prev, bookings: [], passport: null }
          );
          setAuthLoading(false);
          authTask = Promise.resolve();
        } else {
          authTask = (async () => {
            try {
              const user = await apiFetch('/api/v1/auth/me')
                .then((meRes) => mapUser(meRes.user))
                .catch((err) => {
                  if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
                    clearStoredTokens();
                    return null;
                  }
                  throw err;
                });

              if (!isCurrent()) return;
              if (!user) {
                providerOverlayRef.current = null;
                setCurrentUser(null);
                setCurrentProvider(null);
                setData((prev) => ({ ...prev, bookings: [], passport: null }));
                return;
              }

              setCurrentUser(user);
              if (user.role === 'customer') {
                const [bkRows, ppRes] = await Promise.all([
                  fetchAllBookings('/api/v1/bookings/me'),
                  apiFetch('/api/v1/passport/me'),
                ]);
                if (!isCurrent()) return;
                providerOverlayRef.current = null;
                setCurrentProvider(null);
                setData((prev) => ({
                  ...prev,
                  bookings: bkRows.map(mapBooking),
                  passport: mapPassportSummary(ppRes),
                }));
              } else if (user.role === 'provider') {
                const [provMeRes, provBkRows] = await Promise.all([
                  apiFetch('/api/v1/provider/me'),
                  fetchAllBookings('/api/v1/provider/bookings', true),
                ]);
                if (!isCurrent()) return;
                const verifiedBookings =
                  provMeRes.provider.verification_status === 'approved' ? provBkRows : [];
                const overlay: ProviderOverlay = {
                  provider: mapProvider(provMeRes.provider),
                  tours: (provMeRes.tours || []).map(mapTour),
                  slots: (provMeRes.slots || []).map(mapSlot),
                  bookings: verifiedBookings.map(mapBooking),
                };
                providerOverlayRef.current = overlay;
                setCurrentProvider(overlay.provider);
                setData((prev) => applyProviderOverlay(prev, overlay));
              }
            } catch (err) {
              if (!isCurrent()) return;
              const msg = err instanceof Error ? err.message : 'Không thể kết nối máy chủ.';
              setError((prev) => prev || msg);
            } finally {
              if (isCurrent()) {
                setAuthLoading(false);
              }
            }
          })();
        }

        try {
          await Promise.allSettled([publicTask, authTask]);
        } finally {
          if (isCurrent()) {
            inFlightRef.current = null;
          }
        }
      })();

      inFlightRef.current = task;
      return task;
    },
    []
  );

  const loadProviderOverlay = useCallback(async () => {
    const [provMeRes, provBkRows] = await Promise.all([
      apiFetch('/api/v1/provider/me'),
      fetchAllBookings('/api/v1/provider/bookings', true),
    ]);
    const verifiedBookings =
      provMeRes.provider.verification_status === 'approved' ? provBkRows : [];
    const overlay: ProviderOverlay = {
      provider: mapProvider(provMeRes.provider),
      tours: (provMeRes.tours || []).map(mapTour),
      slots: (provMeRes.slots || []).map(mapSlot),
      bookings: verifiedBookings.map(mapBooking),
    };
    providerOverlayRef.current = overlay;
    setCurrentProvider(overlay.provider);
    setData((prev) => applyProviderOverlay(prev, overlay));
  }, []);

  const refreshUserDataOnly = useCallback(async (user: User | null) => {
    if (!user) return;
    if (user.role === 'customer') {
      const [bkRows, ppRes] = await Promise.all([
        fetchAllBookings('/api/v1/bookings/me'),
        apiFetch('/api/v1/passport/me'),
      ]);
      const bookings = bkRows.map(mapBooking);
      const passport = mapPassportSummary(ppRes);
      setData((prev) => ({ ...prev, bookings, passport }));
    } else if (user.role === 'provider') {
      await loadProviderOverlay();
    }
  }, [loadProviderOverlay]);

  const refreshTourSlots = useCallback(async (tourId: string) => {
    try {
      const res = await apiFetch(
        `/api/v1/tours/${encodeURIComponent(tourId)}/slots?fresh=1`,
        { skipAuth: true }
      );
      const nextTourSlots: TourSlot[] = (res.slots || []).map(mapSlot);
      setData((prev) => ({
        ...prev,
        slots: [...prev.slots.filter((s) => s.tourId !== tourId), ...nextTourSlots],
      }));
    } catch {
      // ignore if slots endpoint unavailable or tour removed
    }
  }, []);

  const refreshAll = useCallback(() => runRefresh(true), [runRefresh]);

  useEffect(() => {
    setOnAuthInvalidated(() => {
      const wasProvider = currentUserRef.current?.role === 'provider';
      clearAiChatHistory();
      providerOverlayRef.current = null;
      setCurrentUser(null);
      setCurrentProvider(null);
      setAuthLoading(false);
      setError('Phiên đăng nhập đã hết hiệu lực hoặc tài khoản đã bị khóa/xóa. Vui lòng đăng nhập lại.');
      if (wasProvider) {
        void loadForUser(null, { fresh: false }).catch(() => undefined);
      } else {
        setData((prev) => ({ ...prev, bookings: [], passport: null }));
      }
    });
    return () => setOnAuthInvalidated(null);
  }, [loadForUser]);

  useEffect(() => {
    runRefresh(false);
    // Admin actions happen in another tab/app: reload when returning if data is stale,
    // and re-validate active user sessions promptly so deleted/locked accounts are logged out.
    const onFocus = () => {
      const now = Date.now();
      if (now - lastFetchedAtRef.current >= FOCUS_STALE_MS) {
        runRefresh(false);
        return;
      }
      if (currentUserRef.current && now - lastAuthCheckAtRef.current >= AUTH_FOCUS_CHECK_MS) {
        lastAuthCheckAtRef.current = now;
        void apiFetch('/api/v1/auth/me')
          .then((meRes) => {
            setCurrentUser(mapUser(meRes.user));
          })
          .catch(() => {
            // 401 handler clears tokens & user state automatically
          });
      }
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [runRefresh]);

  const login = useCallback(
    async (phoneOrEmail: string, password: string, role: UserRole = 'customer') => {
      try {
        const prevTokens = getStoredTokens();
        const prevWasProvider = currentUserRef.current?.role === 'provider';
        const res = await apiFetch('/api/v1/auth/login', {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify({ identifier: phoneOrEmail, password, role }),
        });
        const user = mapUser(res.user);
        const rawRoles: string[] = Array.isArray(res.user?.roles) ? res.user.roles : [];
        if (
          rawRoles.includes('super_admin') ||
          !rawRoles.includes(role) ||
          user.role !== role
        ) {
          if (res.access_token) {
            void fetch('/api/v1/auth/logout', {
              method: 'POST',
              headers: { Authorization: `Bearer ${res.access_token}` },
            }).catch(() => undefined);
          }
          return { ok: false as const, error: 'Tên tài khoản hoặc mật khẩu không hợp lệ' };
        }
        if (prevTokens.accessToken) {
          void fetch('/api/v1/auth/logout', {
            method: 'POST',
            headers: { Authorization: `Bearer ${prevTokens.accessToken}` },
          }).catch(() => undefined);
        }
        clearAiChatHistory();
        providerOverlayRef.current = null;
        setCurrentProvider(null);
        storeTokens(res.access_token, res.refresh_token);
        setCurrentUser(user);
        if (lastFetchedAtRef.current === 0 || prevWasProvider) {
          await loadForUser(user, { fresh: false });
        } else if (user.role === 'provider') {
          await loadProviderOverlay();
        } else {
          await refreshUserDataOnly(user);
        }
        return { ok: true as const, user, redirectTo: res.redirect_to || '/' };
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Đăng nhập thất bại.';
        return { ok: false as const, error: msg };
      }
    },
    [loadForUser, loadProviderOverlay, refreshUserDataOnly]
  );

  const register = useCallback(
    async (payload: RegisterPayload) => {
      try {
        const prevTokens = getStoredTokens();
        const prevWasProvider = currentUserRef.current?.role === 'provider';
        const res = await apiFetch('/api/v1/auth/register', {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify({
            role: payload.role,
            name: payload.name.trim(),
            phone: payload.phone.trim(),
            password: payload.password,
            email: payload.email?.trim() || undefined,
            cccd: payload.cccd?.trim() || undefined,
            craft: payload.craft?.trim() || undefined,
            address: payload.address?.trim() || undefined,
            artisan_name: payload.artisanName?.trim() || undefined,
          }),
        });
        if (prevTokens.accessToken) {
          void fetch('/api/v1/auth/logout', {
            method: 'POST',
            headers: { Authorization: `Bearer ${prevTokens.accessToken}` },
          }).catch(() => undefined);
        }
        clearAiChatHistory();
        providerOverlayRef.current = null;
        setCurrentProvider(null);
        storeTokens(res.access_token, res.refresh_token);
        const user = mapUser(res.user);
        setCurrentUser(user);
        if (lastFetchedAtRef.current === 0 || prevWasProvider) {
          await loadForUser(user, { fresh: false });
        } else if (user.role === 'provider') {
          await loadProviderOverlay();
        } else {
          await refreshUserDataOnly(user);
        }
        return { ok: true as const, user, redirectTo: res.redirect_to || '/' };
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Đăng ký tài khoản thất bại.';
        return { ok: false as const, error: msg };
      }
    },
    [loadForUser, loadProviderOverlay, refreshUserDataOnly]
  );

  const logout = useCallback(async () => {
    const wasProvider = currentUserRef.current?.role === 'provider';
    const prevRefresh = getStoredTokens().refreshToken;
    try {
      await apiFetch('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // ignore network error on logout
    }
    clearStoredTokens();
    broadcastSessionInvalidated(prevRefresh);
    clearAiChatHistory();
    providerOverlayRef.current = null;
    setCurrentUser(null);
    setCurrentProvider(null);
    setAuthLoading(false);
    if (wasProvider) {
      await loadForUser(null, { fresh: false });
    } else {
      setData((prev) => ({ ...prev, bookings: [], passport: null }));
    }
  }, [loadForUser]);

  const createBooking = useCallback(
    async (input: CreateBookingInput) => {
      const user = currentUserRef.current;
      if (!user || user.role !== 'customer') {
        return {
          ok: false as const,
          error: 'Vui lòng đăng nhập tài khoản Du khách để đặt trải nghiệm.',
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
        await Promise.all([refreshUserDataOnly(user), refreshTourSlots(input.tourId)]);
        return { ok: true as const, booking };
      } catch (err) {
        const msg = err instanceof ApiError ? err.message : 'Không thể tạo đơn đặt suất.';
        return { ok: false as const, error: msg };
      }
    },
    [refreshTourSlots, refreshUserDataOnly]
  );

  const cancelBookingByUser = useCallback(
    async (bookingId: string) => {
      try {
        const res = await apiFetch(`/api/v1/bookings/${bookingId}/cancel`, {
          method: 'POST',
        });
        const tourId = res.booking?.tour_id ? String(res.booking.tour_id) : undefined;
        await Promise.all([
          refreshUserDataOnly(currentUserRef.current),
          tourId ? refreshTourSlots(tourId) : Promise.resolve(),
        ]);
        return { ok: true, message: res.message || 'Đã hủy đơn.' };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof ApiError ? err.message : 'Không thể hủy đơn.',
        };
      }
    },
    [refreshTourSlots, refreshUserDataOnly]
  );

  const rescheduleBooking = useCallback(
    async (bookingId: string, newSlotId: string) => {
      try {
        const res = await apiFetch(`/api/v1/bookings/${bookingId}/reschedule`, {
          method: 'POST',
          body: JSON.stringify({ new_slot_id: newSlotId }),
        });
        const tourId = res.booking?.tour_id ? String(res.booking.tour_id) : undefined;
        await Promise.all([
          refreshUserDataOnly(currentUserRef.current),
          tourId ? refreshTourSlots(tourId) : Promise.resolve(),
        ]);
        return { ok: true, message: res.message || 'Đã đổi lịch.' };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof ApiError ? err.message : 'Không thể đổi lịch.',
        };
      }
    },
    [refreshTourSlots, refreshUserDataOnly]
  );

  const fetchBookingRescheduleSlots = useCallback(async (bookingId: string) => {
    try {
      const res = await apiFetch(
        `/api/v1/bookings/${encodeURIComponent(bookingId)}/reschedule-slots`
      );
      return (res.slots || []).map(mapSlot);
    } catch {
      return [];
    }
  }, []);

  const demoPayBooking = useCallback(
    async (bookingId: string) => {
      try {
        const res = await apiFetch(`/api/v1/bookings/${encodeURIComponent(bookingId)}/demo-pay`, {
          method: 'POST',
        });
        const outcome = String(res.outcome || '');
        if (outcome === 'confirmed') {
          await refreshUserDataOnly(currentUserRef.current);
        } else {
          await loadForUser(currentUserRef.current, { fresh: true });
        }
        return {
          ok: true as const,
          outcome,
          booking: res.booking ? mapBooking(res.booking) : undefined,
        };
      } catch (err) {
        return {
          ok: false as const,
          error: err instanceof ApiError ? err.message : 'Không thể xác nhận thanh toán demo.',
        };
      }
    },
    [loadForUser, refreshUserDataOnly]
  );

  const retryBookingPayment = useCallback(
    async (bookingId: string) => {
      try {
        const res = await apiFetch(
          `/api/v1/bookings/${encodeURIComponent(bookingId)}/retry-payment`,
          { method: 'POST' }
        );
        await refreshUserDataOnly(currentUserRef.current);
        return {
          ok: true as const,
          created: Boolean(res.created),
          orderRef: res.order_ref ? String(res.order_ref) : undefined,
          paymentUrl: res.payment_url ? String(res.payment_url) : undefined,
          booking: res.booking ? mapBooking(res.booking) : undefined,
        };
      } catch (err) {
        return {
          ok: false as const,
          error:
            err instanceof ApiError ? err.message : 'Không thể tạo giao dịch thanh toán lại.',
        };
      }
    },
    [refreshUserDataOnly]
  );

  const checkInBooking = useCallback(
    async (params: { token?: string; code?: string }) => {
      const user = currentUserRef.current;
      if (!user || user.role !== 'provider' || !currentProviderRef.current) {
        return {
          ok: false,
          message: 'Chỉ tài khoản Làng nghề đã đăng nhập mới được check-in.',
        };
      }
      try {
        const res = await apiFetch('/api/v1/provider/checkin', {
          method: 'POST',
          body: JSON.stringify(params),
        });
        await refreshUserDataOnly(user);
        return { ok: true, message: res.message || 'Check-in thành công.' };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof ApiError ? err.message : 'Check-in thất bại.',
        };
      }
    },
    [refreshUserDataOnly]
  );

  const stampBookingComplete = useCallback(
    async (bookingIdOrCode: string) => {
      const user = currentUserRef.current;
      if (!user || user.role !== 'provider' || !currentProviderRef.current) {
        return {
          ok: false,
          message: 'Chỉ tài khoản Làng nghề mới có quyền hoàn tất & đóng dấu.',
        };
      }
      try {
        const res = await apiFetch(
          `/api/v1/provider/bookings/${encodeURIComponent(bookingIdOrCode)}/complete`,
          { method: 'POST', body: JSON.stringify({}) }
        );
        await refreshUserDataOnly(user);
        return { ok: true, message: res.message || 'Đã hoàn tất & đóng dấu.' };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof ApiError ? err.message : 'Không thể hoàn tất đơn.',
        };
      }
    },
    [refreshUserDataOnly]
  );

  const updateBookingCraftStatus = useCallback(
    async (
      bookingId: string,
      craftStatus: CraftDeliveryStatus,
      craftNote?: string
    ) => {
      await apiFetch(`/api/v1/provider/bookings/${bookingId}/craft-status`, {
        method: 'PATCH',
        body: JSON.stringify({ craft_status: craftStatus, craft_note: craftNote }),
      });
      await refreshUserDataOnly(currentUserRef.current);
    },
    [refreshUserDataOnly]
  );

  const submitReview = useCallback(
    async (bookingId: string, rating: number, comment: string) => {
      try {
        await apiFetch('/api/v1/reviews', {
          method: 'POST',
          body: JSON.stringify({ booking_id: bookingId, rating, comment }),
        });
        await loadForUser(currentUserRef.current, { fresh: true });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof ApiError ? err.message : 'Không thể gửi đánh giá.',
        };
      }
    },
    [loadForUser]
  );

  const replyToReview = useCallback(
    async (reviewId: string, replyText: string) => {
      await apiFetch(`/api/v1/provider/reviews/${reviewId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ reply: replyText }),
      });
      await loadForUser(currentUserRef.current, { fresh: true });
    },
    [loadForUser]
  );

  const updateProviderDescription = useCallback(
    async (description: string) => {
      try {
        const res = await apiFetch('/api/v1/provider/me', {
          method: 'PATCH',
          body: JSON.stringify({ description }),
        });
        const updatedProvider = mapProvider(res.provider);
        setCurrentProvider(updatedProvider);
        if (providerOverlayRef.current) {
          const nextOverlay: ProviderOverlay = {
            ...providerOverlayRef.current,
            provider: updatedProvider,
          };
          providerOverlayRef.current = nextOverlay;
          setData((prev) => applyProviderOverlay(prev, nextOverlay));
        }
        await loadForUser(currentUserRef.current, { fresh: true }).catch(() => undefined);
        return { ok: true as const, provider: updatedProvider };
      } catch (err) {
        return {
          ok: false as const,
          error:
            err instanceof ApiError
              ? err.message
              : 'Không thể cập nhật nội dung giới thiệu làng nghề.',
        };
      }
    },
    [loadForUser]
  );

  const createProviderTour = useCallback(
    async (input: CreateTourInput) => {
      try {
        const headers: Record<string, string> = {};
        if (input.idempotencyKey) {
          headers['Idempotency-Key'] = input.idempotencyKey;
        }
        const res = await apiFetch('/api/v1/provider/tours', {
          method: 'POST',
          headers,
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
        await loadForUser(currentUserRef.current, { fresh: true });
        return { ok: true as const, tour: mapTour(res.tour) };
      } catch (err) {
        return {
          ok: false as const,
          error: err instanceof ApiError ? err.message : 'Không thể tạo tour mới.',
        };
      }
    },
    [loadForUser]
  );

  const updateProviderTour = useCallback(
    async (input: UpdateTourInput) => {
      try {
        const body: Record<string, unknown> = {
          title: input.title,
          craft: input.craft,
          duration_minutes: input.durationMinutes,
          price_per_person: input.pricePerPerson,
          max_capacity: input.maxCapacity,
          description: input.description,
          highlights: input.highlights,
        };
        if (input.imageUrl !== undefined) {
          body.image_url = input.imageUrl;
        }
        if (input.groupDiscountMinGuests !== undefined) {
          body.group_discount_min_guests = input.groupDiscountMinGuests;
        }
        if (input.groupDiscountPercent !== undefined) {
          body.group_discount_percent = input.groupDiscountPercent;
        }
        if (input.addons !== undefined) {
          body.addons = input.addons;
        }
        if (input.submitForReview !== undefined) {
          body.submit_for_review = input.submitForReview;
        }
        const res = await apiFetch(`/api/v1/provider/tours/${input.tourId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        });
        await loadForUser(currentUserRef.current, { fresh: true });
        return { ok: true as const, tour: mapTour(res.tour) };
      } catch (err) {
        return {
          ok: false as const,
          error: err instanceof ApiError ? err.message : 'Không thể cập nhật tour.',
        };
      }
    },
    [loadForUser]
  );

  const submitTourForReview = useCallback(
    async (tourId: string) => {
      try {
        await apiFetch(`/api/v1/provider/tours/${tourId}/submit`, { method: 'POST' });
        await loadForUser(currentUserRef.current, { fresh: true });
        return { ok: true };
      } catch (err) {
        return {
          ok: false,
          error: err instanceof ApiError ? err.message : 'Không thể gửi duyệt tour.',
        };
      }
    },
    [loadForUser]
  );

  const toggleTourActive = useCallback(
    async (tourId: string) => {
      await apiFetch(`/api/v1/provider/tours/${tourId}/toggle-active`, {
        method: 'POST',
      });
      await loadForUser(currentUserRef.current, { fresh: true });
    },
    [loadForUser]
  );

  const uploadTourImage = useCallback(async (file: File) => {
    const form = new FormData();
    form.append('file', file);
    const res = await apiFetch<{ url: string }>('/api/v1/uploads/images', {
      method: 'POST',
      body: form,
    });
    return res.url;
  }, []);

  const createProviderSlot = useCallback(
    async (input: CreateSlotInput) => {
      const res = await apiFetch('/api/v1/provider/slots', {
        method: 'POST',
        body: JSON.stringify({
          tour_id: input.tourId,
          date: input.date,
          start_time: input.startTime,
          capacity: input.capacity,
        }),
      });
      await loadForUser(currentUserRef.current, { fresh: true });
      return mapSlot(res.slot);
    },
    [loadForUser]
  );

  const createRecurringProviderSlots = useCallback(
    async (input: CreateRecurringSlotsInput) => {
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
      await loadForUser(currentUserRef.current, { fresh: true });
      return (res.slots || []).map(mapSlot);
    },
    [loadForUser]
  );

  const toggleSlotLocked = useCallback(
    async (slotId: string) => {
      await apiFetch(`/api/v1/provider/slots/${slotId}/toggle-lock`, {
        method: 'POST',
      });
      await loadForUser(currentUserRef.current, { fresh: true });
    },
    [loadForUser]
  );

  const updateSlotCapacity = useCallback(
    async (slotId: string, delta: number) => {
      await apiFetch(`/api/v1/provider/slots/${slotId}/capacity`, {
        method: 'PATCH',
        body: JSON.stringify({ delta }),
      });
      await loadForUser(currentUserRef.current, { fresh: true });
    },
    [loadForUser]
  );

  const rescheduleProviderSlot = useCallback(
    async (input: RescheduleSlotInput) => {
      const body: Record<string, unknown> = {
        date: input.date,
        start_time: input.startTime,
      };
      if (input.capacity !== undefined) {
        body.capacity = input.capacity;
      }
      const res = await apiFetch(`/api/v1/provider/slots/${input.slotId}/reschedule`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      await loadForUser(currentUserRef.current, { fresh: true });
      return mapSlot(res.slot);
    },
    [loadForUser]
  );

  const contextValue = useMemo<AppContextValue>(
    () => ({
      data,
      loading: publicLoading,
      publicLoading,
      authLoading,
      error,
      currentUser,
      currentProvider,
      aiStatus: aiStatusState,
      refreshAll,
      login,
      register,
      logout,
      createBooking,
      cancelBookingByUser,
      rescheduleBooking,
      fetchBookingRescheduleSlots,
      demoPayBooking,
      retryBookingPayment,
      checkInBooking,
      stampBookingComplete,
      updateBookingCraftStatus,
      submitReview,
      replyToReview,
      updateProviderDescription,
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
    }),
    [
      data,
      publicLoading,
      authLoading,
      error,
      currentUser,
      currentProvider,
      aiStatusState,
      refreshAll,
      login,
      register,
      logout,
      createBooking,
      cancelBookingByUser,
      rescheduleBooking,
      fetchBookingRescheduleSlots,
      demoPayBooking,
      retryBookingPayment,
      checkInBooking,
      stampBookingComplete,
      updateBookingCraftStatus,
      submitReview,
      replyToReview,
      updateProviderDescription,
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
    ]
  );

  return (
    <AppContext.Provider value={contextValue}>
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
