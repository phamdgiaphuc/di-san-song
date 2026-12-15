const ACCESS_TOKEN_KEY = 'disansong_access_token_v4';
const REFRESH_TOKEN_KEY = 'disansong_refresh_token_v4';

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
  try {
    return {
      accessToken: localStorage.getItem(ACCESS_TOKEN_KEY),
      refreshToken: localStorage.getItem(REFRESH_TOKEN_KEY),
    };
  } catch {
    return { accessToken: null, refreshToken: null };
  }
}

export function storeTokens(accessToken: string, refreshToken?: string | null) {
  try {
    localStorage.setItem(ACCESS_TOKEN_KEY, accessToken);
    if (refreshToken) {
      localStorage.setItem(REFRESH_TOKEN_KEY, refreshToken);
    }
  } catch {
    // ignore
  }
}

export function clearStoredTokens() {
  try {
    localStorage.removeItem(ACCESS_TOKEN_KEY);
    localStorage.removeItem(REFRESH_TOKEN_KEY);
  } catch {
    // ignore
  }
}

// Refresh tokens rotate (one use only), so concurrent 401s must share a single refresh call.
let refreshInFlight: Promise<string | null> | null = null;

function tryRefreshAccessToken(): Promise<string | null> {
  if (!refreshInFlight) {
    refreshInFlight = requestNewAccessToken().finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

async function requestNewAccessToken(): Promise<string | null> {
  const { refreshToken } = getStoredTokens();
  if (!refreshToken) return null;
  try {
    const res = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: refreshToken }),
    });
    if (!res.ok) {
      clearStoredTokens();
      return null;
    }
    const data = await res.json();
    if (data.access_token) {
      storeTokens(data.access_token, data.refresh_token);
      return data.access_token;
    }
    return null;
  } catch {
    return null;
  }
}

export async function apiFetch<T = any>(
  path: string,
  options: RequestInit & { skipAuth?: boolean } = {}
): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (!options.skipAuth) {
    const { accessToken } = getStoredTokens();
    if (accessToken) {
      headers.set('Authorization', `Bearer ${accessToken}`);
    }
  }

  let res = await fetch(path, { ...options, headers });
  if (res.status === 401 && !options.skipAuth) {
    const nextToken = await tryRefreshAccessToken();
    if (nextToken) {
      headers.set('Authorization', `Bearer ${nextToken}`);
      res = await fetch(path, { ...options, headers });
    }
  }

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
  return res.json() as Promise<T>;
}
