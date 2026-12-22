import assert from 'node:assert/strict';
import test from 'node:test';

// Minimal sessionStorage stub for Node test runtime
const store = new Map<string, string>();
(globalThis as any).sessionStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
  clear: () => void store.clear(),
};

test('admin session helpers store, read, and clear token in sessionStorage', async () => {
  const { saveAdminSession, getAdminSession, clearAdminSession } = await import('./adminApi.ts');
  clearAdminSession();
  assert.deepEqual(getAdminSession(), { token: null });

  saveAdminSession('adm-token-123');
  assert.deepEqual(getAdminSession(), { token: 'adm-token-123' });

  clearAdminSession();
  assert.deepEqual(getAdminSession(), { token: null });
});

test('adminFetch attaches Bearer token, supports skipAuth, and parses JSON & CSV responses', async () => {
  const { adminFetch, saveAdminSession, clearAdminSession } = await import('./adminApi.ts');
  saveAdminSession('adm-jwt-xyz');

  const seenAuth: Array<string | null> = [];
  (globalThis as any).fetch = async (path: string, init: RequestInit = {}) => {
    seenAuth.push(new Headers(init.headers).get('Authorization'));
    if (path.endsWith('.csv')) {
      return new Response('col1,col2\n1,2\n', {
        status: 200,
        headers: { 'Content-Type': 'text/csv; charset=utf-8' },
      });
    }
    return new Response(JSON.stringify({ ok: true, path }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const jsonRes = await adminFetch('/api/v1/admin/me');
  assert.deepEqual(jsonRes, { ok: true, path: '/api/v1/admin/me' });
  assert.equal(seenAuth[0], 'Bearer adm-jwt-xyz');

  const publicRes = await adminFetch('/api/v1/admin/login', { skipAuth: true });
  assert.deepEqual(publicRes, { ok: true, path: '/api/v1/admin/login' });
  assert.equal(seenAuth[1], null);

  const csvRes = await adminFetch<string>('/api/v1/admin/analytics/export.csv');
  assert.equal(csvRes, 'col1,col2\n1,2\n');

  clearAdminSession();
});

test('adminFetch clears session and invokes unauthorized callback on 401', async () => {
  const {
    AdminApiError,
    adminFetch,
    getAdminSession,
    saveAdminSession,
    setOnAdminUnauthorized,
  } = await import('./adminApi.ts');

  saveAdminSession('revoked-admin-jwt');
  let unauthorizedCalls = 0;
  setOnAdminUnauthorized(() => {
    unauthorizedCalls += 1;
  });

  (globalThis as any).fetch = async () =>
    new Response(
      JSON.stringify({ code: 'UNAUTHORIZED', message: 'Phiên Admin đã bị thu hồi.' }),
      { status: 401, headers: { 'Content-Type': 'application/json' } }
    );

  await assert.rejects(
    () => adminFetch('/api/v1/admin/bookings'),
    (err: unknown) =>
      err instanceof AdminApiError &&
      err.status === 401 &&
      err.code === 'UNAUTHORIZED' &&
      err.message === 'Phiên Admin đã bị thu hồi.'
  );
  assert.equal(unauthorizedCalls, 1);
  assert.deepEqual(getAdminSession(), { token: null });
  setOnAdminUnauthorized(null);
});

test('formatVND formats integer and rounded VND values cleanly', async () => {
  const { formatVND } = await import('./adminApi.ts');
  assert.equal(formatVND(0).replace(/\u00a0/g, ' '), '0 đ');
  assert.equal(formatVND(250000).replace(/\u00a0/g, ' '), '250.000 đ');
  assert.equal(formatVND(1234567.6).replace(/\u00a0/g, ' '), '1.234.568 đ');
});
