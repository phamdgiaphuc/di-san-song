const ADMIN_TOKEN_KEY = 'disansong_admin_token_v1';
const ADMIN_EXPIRES_KEY = 'disansong_admin_expires_v1';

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

export function getAdminSession(): { token: string | null; expiresAt: string | null } {
  try {
    return {
      token: sessionStorage.getItem(ADMIN_TOKEN_KEY),
      expiresAt: sessionStorage.getItem(ADMIN_EXPIRES_KEY),
    };
  } catch {
    return { token: null, expiresAt: null };
  }
}

export function saveAdminSession(token: string, expiresAt: string) {
  try {
    sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    sessionStorage.setItem(ADMIN_EXPIRES_KEY, expiresAt);
  } catch {
    // ignore
  }
}

export function clearAdminSession() {
  try {
    sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    sessionStorage.removeItem(ADMIN_EXPIRES_KEY);
  } catch {
    // ignore
  }
}

export async function adminFetch<T = any>(
  path: string,
  options: RequestInit & { mfaToken?: string; skipAuth?: boolean } = {}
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
  if (options.mfaToken) {
    headers.set('X-MFA-Token', options.mfaToken);
  }

  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    let body: any = {};
    try {
      body = await res.json();
    } catch {
      body = {};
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

export async function fetchDevTotp(email: string): Promise<{ totp: string; expires_in_seconds: number }> {
  return adminFetch(`/api/v1/admin/dev/totp-preview?email=${encodeURIComponent(email)}`, {
    skipAuth: true,
  });
}

export function formatVND(amount: number): string {
  return new Intl.NumberFormat('vi-VN').format(Math.round(amount)) + ' đ';
}
