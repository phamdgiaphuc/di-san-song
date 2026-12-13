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

export async function adminFetch<T = any>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && options.body) {
    headers.set('Content-Type', 'application/json');
  }
  if (!options.skipAuth) {
    const { token } = getAdminSession();
    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    let body: any = {};
    try {
      body = await res.json();
    } catch {
      body = {};
    }
    if (res.status === 401 && !options.skipAuth) {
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
  const ct = res.headers.get('Content-Type') || '';
  if (ct.includes('text/csv')) {
    return (await res.text()) as unknown as T;
  }
  return res.json() as Promise<T>;
}

export function formatVND(amount: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(amount)) + ' đ';
}
