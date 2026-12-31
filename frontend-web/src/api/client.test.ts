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

test('duplicated browser tab syncs rotated refresh token via BroadcastChannel + Web Locks without replay logout', async () => {
  const peers = new Set<(ev: { data: any }) => void>();
  class FakeBroadcastChannel {
    name: string;
    onmessage: ((ev: { data: any }) => void) | null = null;
    constructor(name: string) {
      this.name = name;
      peers.add((ev) => this.onmessage?.(ev));
    }
    postMessage(data: any) {
      for (const listener of peers) {
        listener({ data });
      }
    }
    close() {}
  }

  let lockChain: Promise<unknown> = Promise.resolve();
  const fakeLocks = {
    request: <T>(_name: string, fn: () => Promise<T>): Promise<T> => {
      const next = lockChain.then(() => fn());
      lockChain = next.catch(() => undefined);
      return next;
    },
  };

  const prevBC = (globalThis as any).BroadcastChannel;
  const prevNav = (globalThis as any).navigator;
  (globalThis as any).BroadcastChannel = FakeBroadcastChannel;
  Object.defineProperty(globalThis, 'navigator', {
    value: { ...(prevNav || {}), locks: fakeLocks },
    configurable: true,
  });

  try {
    const tabB = await import('./client');
    tabB.storeTokens('cloned-expired-access', 'cloned-refresh-1');

    // Simulate Tab A (another tab cloned from the same sessionStorage) rotating first
    let refreshCalls = 0;
    (globalThis as any).fetch = async (path: string, init: RequestInit = {}) => {
      const json = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      if (path === '/api/v1/auth/refresh') {
        refreshCalls += 1;
        return json(401, { code: 'UNAUTHORIZED', message: 'replay detected' });
      }
      const auth = new Headers(init.headers).get('Authorization');
      return auth === 'Bearer tabA-fresh-access'
        ? json(200, { ok: true })
        : json(401, { code: 'UNAUTHORIZED', message: 'stale token' });
    };

    // Tab A finishes rotating cloned-refresh-1 -> (tabA-fresh-access, tabA-refresh-2) while Tab B hits 401
    const tabAChannel = new FakeBroadcastChannel('disansong_auth_sync_v1');
    const tabBRequest = fakeLocks.request('disansong_token_refresh_v1', async () => {
      tabAChannel.postMessage({
        type: 'TOKEN_ROTATED',
        prevRefreshToken: 'cloned-refresh-1',
        accessToken: 'tabA-fresh-access',
        refreshToken: 'tabA-refresh-2',
      });
    });

    const [, res] = await Promise.all([tabBRequest, tabB.apiFetch('/api/v1/bookings/me')]);
    assert.deepEqual(res, { ok: true });
    assert.equal(refreshCalls, 0);
    assert.deepEqual(tabB.getStoredTokens(), {
      accessToken: 'tabA-fresh-access',
      refreshToken: 'tabA-refresh-2',
    });
  } finally {
    (globalThis as any).BroadcastChannel = prevBC;
    if (prevNav === undefined) {
      delete (globalThis as any).navigator;
    } else {
      Object.defineProperty(globalThis, 'navigator', {
        value: prevNav,
        configurable: true,
      });
    }
  }
});

test('broadcastSessionInvalidated clears duplicated tab tokens via BroadcastChannel', async () => {
  const peers = new Set<(ev: { data: any }) => void>();
  class FakeBroadcastChannel {
    onmessage: ((ev: { data: any }) => void) | null = null;
    constructor(_name: string) {
      peers.add((ev) => this.onmessage?.(ev));
    }
    postMessage(data: any) {
      for (const listener of peers) {
        listener({ data });
      }
    }
    close() {}
  }

  const prevBC = (globalThis as any).BroadcastChannel;
  (globalThis as any).BroadcastChannel = FakeBroadcastChannel;
  try {
    const mod = await import('./client');
    mod.storeTokens('access-1', 'refresh-logout-1');
    let invalidated = false;
    mod.setOnAuthInvalidated(() => {
      invalidated = true;
    });
    mod.broadcastSessionInvalidated('refresh-logout-1');
    assert.equal(invalidated, true);
    assert.deepEqual(mod.getStoredTokens(), {
      accessToken: null,
      refreshToken: null,
    });
    mod.setOnAuthInvalidated(null);
  } finally {
    (globalThis as any).BroadcastChannel = prevBC;
  }
});

test('cross-role login partition 401 forwards role payload, skips refresh, and surfaces generic error', async () => {
  const prevBC = (globalThis as any).BroadcastChannel;
  (globalThis as any).BroadcastChannel = undefined;
  try {
    const { apiFetch, ApiError, storeTokens, getStoredTokens } = await import('./client');
    storeTokens('existing-access', 'existing-refresh');

    let capturedBody: any = null;
    let refreshAttempted = false;
    (globalThis as any).fetch = async (path: string, init: RequestInit = {}) => {
      if (path === '/api/v1/auth/refresh') {
        refreshAttempted = true;
      }
      if (path === '/api/v1/auth/login') {
        capturedBody = JSON.parse(String(init.body));
        return new Response(
          JSON.stringify({
            code: 'UNAUTHORIZED',
            message: 'Tên tài khoản hoặc mật khẩu không hợp lệ',
            details: {},
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } }
        );
      }
      throw new Error(`Unexpected path: ${path}`);
    };

    await assert.rejects(
      () =>
        apiFetch('/api/v1/auth/login', {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify({
            identifier: '0987654321',
            password: 'provider123',
            role: 'customer',
          }),
        }),
      (err: unknown) => {
        assert.ok(err instanceof ApiError);
        assert.equal(err.status, 401);
        assert.equal(err.code, 'UNAUTHORIZED');
        assert.equal(err.message, 'Tên tài khoản hoặc mật khẩu không hợp lệ');
        assert.deepEqual(err.details, {});
        return true;
      }
    );

    assert.deepEqual(capturedBody, {
      identifier: '0987654321',
      password: 'provider123',
      role: 'customer',
    });
    assert.equal(refreshAttempted, false);
    assert.deepEqual(getStoredTokens(), {
      accessToken: 'existing-access',
      refreshToken: 'existing-refresh',
    });
  } finally {
    (globalThis as any).BroadcastChannel = prevBC;
  }
});