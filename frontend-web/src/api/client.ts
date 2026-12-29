const ACCESS_TOKEN_KEY = 'disansong_access_token_v4';
const REFRESH_TOKEN_KEY = 'disansong_refresh_token_v4';
const SESSION_ACCESS_TOKEN_KEY = 'disansong_session_access_token_v1';
const SESSION_REFRESH_TOKEN_KEY = 'disansong_session_refresh_token_v1';
const AUTH_SYNC_CHANNEL = 'disansong_auth_sync_v1';
const REFRESH_WEB_LOCK_NAME = 'disansong_token_refresh_v1';

type AuthSyncMessage =
  | {
      type: 'TOKEN_ROTATED';
      prevRefreshToken: string;
      accessToken: string;
      refreshToken?: string | null;
    }
  | {
      type: 'SESSION_INVALIDATED';
      prevRefreshToken: string;
    };

let memoryAccessToken: string | null = null;
let memoryRefreshToken: string | null = null;
let onAuthInvalidated: (() => void) | null = null;
let authBroadcastChannel: BroadcastChannel | null = null;
let authChannelCtorUsed: unknown = null;

export function setOnAuthInvalidated(handler: (() => void) | null) {
  onAuthInvalidated = handler;
}

function readSessionToken(key: string): string | null {
  try {
    if (typeof sessionStorage !== 'undefined') {
      return sessionStorage.getItem(key);
    }
  } catch {
    // ignore
  }
  return null;
}

function writeSessionToken(key: string, value: string) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(key, value);
    }
  } catch {
    // ignore
  }
}

function removeSessionToken(key: string) {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

function clearLegacyPersistedTokens() {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(ACCESS_TOKEN_KEY);
      localStorage.removeItem(REFRESH_TOKEN_KEY);
    }
  } catch {
    // ignore
  }
}

clearLegacyPersistedTokens();

export class ApiError extends Error {
  code: string;
  status: number;
  details: Record<string, unknown>;

  constructor(
    status: number,
    code: string,
    message: string,
    details: Record<string, unknown> = {}
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function getStoredTokens(): {
  accessToken: string | null;
  refreshToken: string | null;
} {
  if (!memoryAccessToken) {
    memoryAccessToken = readSessionToken(SESSION_ACCESS_TOKEN_KEY);
  }
  if (!memoryRefreshToken) {
    memoryRefreshToken = readSessionToken(SESSION_REFRESH_TOKEN_KEY);
  }
  return {
    accessToken: memoryAccessToken,
    refreshToken: memoryRefreshToken,
  };
}

function ensureAuthSyncChannel(): BroadcastChannel | null {
  try {
    if (typeof BroadcastChannel === 'undefined') return null;
    if (authBroadcastChannel && authChannelCtorUsed === BroadcastChannel) {
      return authBroadcastChannel;
    }
    authBroadcastChannel?.close();
    authChannelCtorUsed = BroadcastChannel;
    const ch = new BroadcastChannel(AUTH_SYNC_CHANNEL);
    ch.onmessage = (ev: MessageEvent<AuthSyncMessage>) => {
      const msg = ev?.data;
      if (!msg || typeof msg !== 'object') return;
      const current = getStoredTokens();
      if (!current.refreshToken || current.refreshToken !== msg.prevRefreshToken) {
        return;
      }
      if (msg.type === 'TOKEN_ROTATED' && msg.accessToken) {
        storeTokens(msg.accessToken, msg.refreshToken);
      } else if (msg.type === 'SESSION_INVALIDATED') {
        clearStoredTokens();
        onAuthInvalidated?.();
      }
    };
    authBroadcastChannel = ch;
    return ch;
  } catch {
    return null;
  }
}

function broadcastAuthSync(msg: AuthSyncMessage) {
  try {
    ensureAuthSyncChannel()?.postMessage(msg);
  } catch {
    // ignore BroadcastChannel errors in restricted contexts
  }
}

ensureAuthSyncChannel();

export function storeTokens(accessToken: string, refreshToken?: string | null) {
  ensureAuthSyncChannel();
  memoryAccessToken = accessToken;
  writeSessionToken(SESSION_ACCESS_TOKEN_KEY, accessToken);
  if (refreshToken) {
    memoryRefreshToken = refreshToken;
    writeSessionToken(SESSION_REFRESH_TOKEN_KEY, refreshToken);
  }
}

export function clearStoredTokens() {
  memoryAccessToken = null;
  memoryRefreshToken = null;
  removeSessionToken(SESSION_ACCESS_TOKEN_KEY);
  removeSessionToken(SESSION_REFRESH_TOKEN_KEY);
  clearLegacyPersistedTokens();
}

export function broadcastSessionInvalidated(prevRefreshToken: string | null) {
  if (!prevRefreshToken) return;
  broadcastAuthSync({ type: 'SESSION_INVALIDATED', prevRefreshToken });
}

function withCrossTabRefreshLock<T>(fn: () => Promise<T>): Promise<T> {
  try {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    if (locks && typeof locks.request === 'function') {
      return locks.request(REFRESH_WEB_LOCK_NAME, async () => fn()) as Promise<T>;
    }
  } catch {
    // fall back to single-tab mutex
  }
  return fn();
}

// Refresh tokens rotate (one use only), so concurrent 401s within and across duplicated tabs share one refresh.
let refreshInFlight: Promise<string | null> | null = null;

function tryRefreshAccessToken(failedAccessToken?: string | null): Promise<string | null> {
  ensureAuthSyncChannel();
  if (!refreshInFlight) {
    refreshInFlight = withCrossTabRefreshLock(() =>
      requestNewAccessToken(failedAccessToken)
    ).finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function requestNewAccessToken(failedAccessToken?: string | null): Promise<string | null> {
  if (typeof BroadcastChannel !== 'undefined') {
    // Allow queued BroadcastChannel messages from a sibling tab that just released the Web Lock to settle.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  const latest = getStoredTokens();
  if (
    failedAccessToken &&
    latest.accessToken &&
    latest.accessToken !== failedAccessToken
  ) {
    return latest.accessToken;
  }
  const refreshToken = latest.refreshToken;
  if (!refreshToken) return null;
  try {
    const res = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) {
      const after = getStoredTokens();
      if (after.refreshToken && after.refreshToken !== refreshToken && after.accessToken) {
        return after.accessToken;
      }
      clearStoredTokens();
      broadcastAuthSync({ type: 'SESSION_INVALIDATED', prevRefreshToken: refreshToken });
      return null;
    }
    const data = await res.json();
    if (data.access_token) {
      storeTokens(data.access_token, data.refresh_token);
      broadcastAuthSync({
        type: 'TOKEN_ROTATED',
        prevRefreshToken: refreshToken,
        accessToken: data.access_token,
        refreshToken: data.refresh_token,
      });
      return data.access_token;
    }
    return null;
  } catch {
    return null;
  }
}

export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

export type FetchWithAuthOptions = RequestInit & {
  skipAuth?: boolean;
  /** Request timeout in milliseconds; pass `null` to disable (e.g. SSE streams). */
  timeoutMs?: number | null;
};

function buildTimeoutSignal(
  existing?: AbortSignal | null,
  timeoutMs: number | null | undefined = DEFAULT_REQUEST_TIMEOUT_MS
): { signal?: AbortSignal; cleanup: () => void } {
  if (timeoutMs === null || timeoutMs <= 0) {
    return { signal: existing ?? undefined, cleanup: () => {} };
  }
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort(existing?.reason);
  if (existing) {
    if (existing.aborted) {
      controller.abort(existing.reason);
      return { signal: controller.signal, cleanup: () => {} };
    }
    existing.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => {
    controller.abort(new DOMException('Request timed out', 'TimeoutError'));
  }, timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      if (existing) existing.removeEventListener('abort', onExternalAbort);
    },
  };
}

export async function fetchWithAuth(
  path: string,
  options: FetchWithAuthOptions = {}
): Promise<Response> {
  const { skipAuth, timeoutMs, signal: externalSignal, ...restOptions } = options;
  const headers = new Headers(restOptions.headers || {});
  if (!(restOptions.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  let hadAuthToken = false;
  let sentAccessToken: string | null = null;
  if (!skipAuth) {
    const { accessToken, refreshToken } = getStoredTokens();
    if (accessToken) {
      hadAuthToken = true;
      sentAccessToken = accessToken;
      headers.set('Authorization', `Bearer ${accessToken}`);
    } else if (refreshToken) {
      hadAuthToken = true;
    }
  }

  const { signal, cleanup } = buildTimeoutSignal(externalSignal, timeoutMs);
  try {
    let res = await fetch(path, { ...restOptions, headers, signal });
    if (res.status === 401 && !skipAuth) {
      const nextToken = await tryRefreshAccessToken(sentAccessToken);
      if (nextToken) {
        headers.set('Authorization', `Bearer ${nextToken}`);
        res = await fetch(path, { ...restOptions, headers, signal });
      }
      if (res.status === 401 && hadAuthToken) {
        clearStoredTokens();
        onAuthInvalidated?.();
      }
    }
    return res;
  } finally {
    cleanup();
  }
}

export async function apiFetch<T = any>(
  path: string,
  options: FetchWithAuthOptions = {}
): Promise<T> {
  const res = await fetchWithAuth(path, options);

  if (!res.ok) {
    let errBody: any = {};
    let rawText = '';
    try {
      rawText = await res.text();
      errBody = rawText ? JSON.parse(rawText) : {};
    } catch {
      errBody = {};
    }
    const isMissingDeployment =
      res.status === 404 && rawText.includes('DEPLOYMENT_NOT_FOUND');
    throw new ApiError(
      res.status,
      errBody.code || (isMissingDeployment ? 'API_DEPLOYMENT_NOT_FOUND' : 'INTERNAL_ERROR'),
      errBody.message ||
        (isMissingDeployment
          ? 'Không tìm thấy máy chủ Backend API (Vercel DEPLOYMENT_NOT_FOUND). Vui lòng kiểm tra domain API trong frontend-web/vercel.json.'
          : `Yêu cầu thất bại (${res.status}).`),
      errBody.details || {}
    );
  }

  if (res.status === 204) {
    return {} as T;
  }
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError(
      res.status,
      'INVALID_RESPONSE',
      'Phản hồi từ máy chủ không đúng định dạng JSON.'
    );
  }
}

export interface AiStatus {
  enabled: boolean;
  features: string[];
}

export interface TourDraftResult {
  title: string;
  short_description: string;
  description: string;
  itinerary: Array<{ time: string; activity: string }>;
  highlights: string[];
  what_to_bring: string[];
}

export interface AiSearchResult {
  mode: 'semantic' | 'keyword';
  results: Array<{ tour_id: string; score: number }>;
}

export interface ReviewSummaryResult {
  available: boolean;
  review_count: number;
  summary: string | null;
  pros: string[];
  notes: string[];
  cached?: boolean;
}

export interface AiChatMessage {
  role: 'user' | 'assistant';
  content: string;
  sig?: string;
}

export interface AiChatCard {
  tour_id: string;
  slot_id?: string;
}

export function aiStatus(): Promise<AiStatus> {
  return apiFetch<AiStatus>('/api/v1/ai/status', { skipAuth: true });
}

export function aiTourDraft(payload: {
  notes: string;
  craft: string;
  duration_minutes?: number;
  max_guests?: number;
}): Promise<TourDraftResult> {
  return apiFetch<TourDraftResult>('/api/v1/ai/provider/tour-draft', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function aiReviewReply(reviewId: string): Promise<{ suggestions: string[] }> {
  return apiFetch<{ suggestions: string[] }>('/api/v1/ai/provider/review-reply', {
    method: 'POST',
    body: JSON.stringify({ review_id: reviewId }),
  });
}

export function aiSearch(q: string, limit = 8, craft?: string): Promise<AiSearchResult> {
  const params = new URLSearchParams({ q, limit: String(limit) });
  if (craft && craft !== 'Tất cả') params.set('craft', craft);
  return apiFetch<AiSearchResult>(`/api/v1/ai/search?${params.toString()}`);
}

export function aiReviewSummary(tourId: string): Promise<ReviewSummaryResult> {
  return apiFetch<ReviewSummaryResult>(`/api/v1/ai/tours/${encodeURIComponent(tourId)}/review-summary`, {
    skipAuth: true,
  });
}

export function aiRecommendations(limit = 4): Promise<{ tour_ids: string[]; scores: Array<{ tour_id: string; score: number }> }> {
  return apiFetch(`/api/v1/ai/recommendations?limit=${encodeURIComponent(String(limit))}`);
}

export async function aiChatStream(
  messages: AiChatMessage[],
  handlers: {
    onToken: (text: string) => void;
    onTourCards: (cards: AiChatCard[]) => void;
    onDone: (sig?: string) => void;
    onError: (message: string, code?: string) => void;
  },
  signal?: AbortSignal
): Promise<void> {
  const res = await fetchWithAuth('/api/v1/ai/chat', {
    method: 'POST',
    body: JSON.stringify({ messages }),
    signal,
    timeoutMs: null,
  });

  if (!res.ok) {
    let errBody: any = {};
    try {
      errBody = await res.json();
    } catch {
      errBody = {};
    }
    handlers.onError(
      errBody.message || 'Trợ lý AI tạm hết lượt, vui lòng thử lại sau.',
      errBody.code
    );
    return;
  }

  const contentType = res.headers.get('Content-Type') || '';
  if (!contentType.includes('text/event-stream') || !res.body) {
    const data = await res.json();
    if (data.reply) handlers.onToken(String(data.reply));
    if (Array.isArray(data.tour_cards)) handlers.onTourCards(data.tour_cards);
    handlers.onDone(typeof data.reply_sig === 'string' ? data.reply_sig : undefined);
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';
  let receivedDone = false;
  let receivedError = false;
  let receivedToken = false;

  const dispatchBlock = (block: string) => {
    const lines = block.split(/\r?\n/);
    let eventName = 'message';
    const dataLines: string[] = [];
    for (const line of lines) {
      if (line.startsWith('event:')) {
        eventName = line.slice(6).trim();
      } else if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trim());
      }
    }
    if (dataLines.length === 0) return;
    let payload: any = {};
    try {
      payload = JSON.parse(dataLines.join('\n'));
    } catch {
      payload = {};
    }
    if (eventName === 'token' && typeof payload.text === 'string') {
      if (payload.text.length > 0) receivedToken = true;
      handlers.onToken(payload.text);
    } else if (eventName === 'tour_cards' && Array.isArray(payload.cards)) {
      handlers.onTourCards(payload.cards);
    } else if (eventName === 'error') {
      receivedError = true;
      handlers.onError(
        payload.message || 'Trợ lý AI tạm hết lượt, vui lòng thử lại sau.',
        payload.code
      );
    } else if (eventName === 'done') {
      receivedDone = true;
      handlers.onDone(typeof payload.sig === 'string' ? payload.sig : undefined);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split(/\r?\n\r?\n/);
    buffer = parts.pop() || '';
    for (const part of parts) {
      if (part.trim()) dispatchBlock(part);
    }
  }
  if (buffer.trim()) {
    dispatchBlock(buffer);
  }
  if (!receivedDone && !receivedError) {
    if (receivedToken) {
      handlers.onDone();
    } else {
      handlers.onError('Kết nối trợ lý AI bị gián đoạn, vui lòng thử lại.');
    }
  }
}
