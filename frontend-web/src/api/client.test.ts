import assert from 'node:assert/strict';
import test from 'node:test';

// Minimal browser stubs (client.ts uses sessionStorage + legacy localStorage cleanup + fetch).
const localStore = new Map<string, string>();
const sessionStore = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => localStore.get(k) ?? null,
  setItem: (k: string, v: string) => void localStore.set(k, v),
  removeItem: (k: string) => void localStore.delete(k),
};
(globalThis as any).sessionStorage = {
  getItem: (k: string) => sessionStore.get(k) ?? null,
  setItem: (k: string, v: string) => void sessionStore.set(k, v),
  removeItem: (k: string) => void sessionStore.delete(k),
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
  assert.equal(sessionStore.get('disansong_session_access_token_v1'), 'fresh-access');
  assert.equal(sessionStore.get('disansong_session_refresh_token_v1'), 'refresh-2');
});

test('tokens persist in sessionStorage across F5 reload and never persist in localStorage', async () => {
  localStore.set('disansong_access_token_v4', 'stale-access');
  localStore.set('disansong_refresh_token_v4', 'stale-refresh');

  const { storeTokens, getStoredTokens, clearStoredTokens } = await import('./client');
  clearStoredTokens();
  storeTokens('session-access', 'session-refresh');

  assert.deepEqual(getStoredTokens(), {
    accessToken: 'session-access',
    refreshToken: 'session-refresh',
  });
  assert.equal(sessionStore.get('disansong_session_access_token_v1'), 'session-access');
  assert.equal(sessionStore.get('disansong_session_refresh_token_v1'), 'session-refresh');
  assert.equal(localStore.get('disansong_access_token_v4'), undefined);
  assert.equal(localStore.get('disansong_refresh_token_v4'), undefined);

  // Simulate F5 reload: memory cleared, sessionStorage retains active tab tokens
  clearStoredTokens();
  sessionStore.set('disansong_session_access_token_v1', 'reloaded-provider-access');
  sessionStore.set('disansong_session_refresh_token_v1', 'reloaded-provider-refresh');

  assert.deepEqual(getStoredTokens(), {
    accessToken: 'reloaded-provider-access',
    refreshToken: 'reloaded-provider-refresh',
  });

  clearStoredTokens();
  assert.equal(sessionStore.get('disansong_session_access_token_v1'), undefined);
  assert.equal(sessionStore.get('disansong_session_refresh_token_v1'), undefined);
});

test('failed refresh on 401 clears tokens and triggers auth invalidation callback', async () => {
  const { apiFetch, storeTokens, getStoredTokens, setOnAuthInvalidated } = await import('./client');
  storeTokens('revoked-access', 'revoked-refresh');

  let invalidated = 0;
  setOnAuthInvalidated(() => {
    invalidated += 1;
  });

  (globalThis as any).fetch = async () =>
    new Response(JSON.stringify({ code: 'UNAUTHORIZED', message: 'revoked' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });

  await assert.rejects(() => apiFetch('/api/v1/auth/me'));
  assert.equal(invalidated, 1);
  assert.deepEqual(getStoredTokens(), { accessToken: null, refreshToken: null });
  setOnAuthInvalidated(null);
});

test('aiChatStream invokes onError when SSE stream closes abruptly without events', async () => {
  const { aiChatStream } = await import('./client');
  (globalThis as any).fetch = async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.close();
        },
      }),
      { status: 200, headers: { 'Content-Type': 'text/event-stream' } }
    );

  let gotError = '';
  let gotDone = false;
  await aiChatStream([{ role: 'user', content: 'Xin chào' }], {
    onToken: () => undefined,
    onTourCards: () => undefined,
    onDone: () => {
      gotDone = true;
    },
    onError: (msg) => {
      gotError = msg;
    },
  });

  assert.equal(gotDone, false);
  assert.ok(gotError.length > 0);
});
