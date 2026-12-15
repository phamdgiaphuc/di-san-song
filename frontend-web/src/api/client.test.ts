import assert from 'node:assert/strict';
import test from 'node:test';

// Minimal browser stubs (client.ts uses localStorage + fetch).
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

test('parallel 401s share ONE refresh (rotating refresh token must not be reused)', async () => {
  const { apiFetch, storeTokens, getStoredTokens } = await import('./client');
  storeTokens('expired-access', 'refresh-1');

  let refreshCalls = 0;
  (globalThis as any).fetch = async (path: string, init: RequestInit = {}) => {
    const json = (status: number, body: unknown) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    if (path === '/api/v1/auth/refresh') {
      refreshCalls += 1;
      const sent = JSON.parse(String(init.body)).refresh_token;
      // Server rotates: the first use succeeds, any reuse of the same token is rejected.
      return sent === 'refresh-1' && refreshCalls === 1
        ? json(200, { access_token: 'fresh-access', refresh_token: 'refresh-2' })
        : json(401, { code: 'UNAUTHORIZED', message: 'revoked' });
    }
    const auth = new Headers(init.headers).get('Authorization');
    return auth === 'Bearer fresh-access' ? json(200, { ok: path }) : json(401, { code: 'UNAUTHORIZED', message: 'expired' });
  };

  const [a, b] = await Promise.all([apiFetch('/api/v1/bookings/me'), apiFetch('/api/v1/passport')]);
  assert.deepEqual(a, { ok: '/api/v1/bookings/me' });
  assert.deepEqual(b, { ok: '/api/v1/passport' });
  assert.equal(refreshCalls, 1);
  assert.equal(getStoredTokens().refreshToken, 'refresh-2');
});
