const ADMIN_TOKEN_KEY = 'disansong_admin_token_v1';

let onAdminUnauthorized: (() => void) | null = null;

export function setOnAdminUnauthorized(cb: (() => void) | null) {
  onAdminUnauthorized = cb;
}

export class AdminApiError extends Error {
  status: number;
  code: string;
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

export function getAdminSession(): { token: string | null } {
  try {
    return { token: sessionStorage.getItem(ADMIN_TOKEN_KEY) };
  } catch {
    return { token: null };
  }
}

export function saveAdminSession(token: string) {
  try {
    sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
  } catch {
    // ignore
  }
}

export function clearAdminSession() {
  try {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
  } catch {
    // ignore
  }
}

export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;

export type AdminFetchOptions = RequestInit & {
  skipAuth?: boolean;
  /** Request timeout in milliseconds; pass `null` to disable. */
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

export async function adminFetch<T = any>(
  path: string,
  options: AdminFetchOptions = {}
): Promise<T> {
  const { skipAuth, timeoutMs, signal: externalSignal, ...restOptions } = options;
  const headers = new Headers(restOptions.headers || {});
  if (!headers.has('Content-Type') && restOptions.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (!skipAuth) {
    const { token } = getAdminSession();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  const { signal, cleanup } = buildTimeoutSignal(externalSignal, timeoutMs);
  try {
    const res = await fetch(path, { ...restOptions, headers, signal });
    if (!res.ok) {
      let body: any = {};
      try {
        body = await res.json();
      } catch {
        body = {};
      }
      if (res.status === 401 && !skipAuth) {
        clearAdminSession();
        onAdminUnauthorized?.();
      }
      throw new AdminApiError(
        res.status,
        body.code || 'INTERNAL_ERROR',
        body.message || `Admin API lỗi (${res.status}).`,
        body.details || {}
      );
    }
    if (res.status === 204) {
      return {} as T;
    }
    const ct = res.headers.get('Content-Type') || '';
    if (ct.includes('text/csv')) {
      return (await res.text()) as unknown as T;
    }
    try {
      return (await res.json()) as T;
    } catch {
      throw new AdminApiError(
        res.status,
        'INVALID_RESPONSE',
        'Phản hồi Admin API không đúng định dạng JSON.'
      );
    }
  } finally {
    cleanup();
  }
}

export function formatVND(amount: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(amount)) + ' đ';
}
