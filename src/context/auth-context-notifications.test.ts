import { describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';

// Mock backend URL before importing modules that transitively load config/backendUrl.ts.
const backendUrlSpec = new URL(
  '../config/backendUrl.ts',
  import.meta.url,
).href;
mock.module(backendUrlSpec, {
  exports: {
    getBackendApiUrl: () => 'http://localhost:3000',
    BACKEND_URL: 'http://localhost:3000',
  },
} as any);

// Mock global fetch used by ApiService.
globalThis.fetch = mock.fn(async (...args: any[]) => {
  const url = String(args[0]);
  const urlStr = url;
  if (urlStr.includes('/auth/session')) {
    return new Response(
      JSON.stringify({ authenticated: false }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }
  if (urlStr.includes('/notifications')) {
    return new Response(
      JSON.stringify({
        notifications: [
          { id: 'n-1', type: 'like', sender: { id: 'u-1', name: 'A', username: 'a', avatarUrl: '', verified: false, isGold: false, followersCount: 0, followingCount: 0, joinedDate: '2024-01-01' }, read: false },
          { id: 'n-2', type: 'follow', sender: { id: 'u-2', name: 'B', username: 'b', avatarUrl: '', verified: false, isGold: false, followersCount: 0, followingCount: 0, joinedDate: '2024-01-01' }, read: true },
        ],
        total: 10,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }
  return new Response(JSON.stringify({}), { status: 404 });
}) as typeof fetch;

describe('AuthContext notification handling', () => {
  test('AuthContext module exports useAuth and AuthProvider', async () => {
    const mod = await import('./AuthContext.tsx');
    assert.ok(mod.useAuth, 'useAuth should be exported');
    assert.equal(typeof mod.useAuth, 'function', 'useAuth should be a function');
    assert.ok(mod.AuthProvider, 'AuthProvider component should be exported');
    assert.equal(typeof mod.AuthProvider, 'function', 'AuthProvider should be a function component');
  });

  test('getNotifications response contains notifications array and total', async () => {
    const { api } = await import('../services/api.ts');

    const response = await api.getNotifications();

    assert.ok(Array.isArray(response.notifications), 'notifications should be an array');
    assert.equal(response.notifications.length, 2, 'should have 2 notifications');
    assert.equal(response.total, 10, 'total should be 10');
    assert.equal(response.notifications.filter((n) => !n.read).length, 1, 'one unread notification');
  });

  test('getNotifications does not return a plain array', async () => {
    const { api } = await import('../services/api.ts');

    const response = await api.getNotifications();
    assert.equal(Array.isArray(response), false, 'response should not be a plain array');
  });
});
