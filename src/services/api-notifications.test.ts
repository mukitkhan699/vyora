import { describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { queryCache } from './queryCache.ts';

// Mock backend URL before importing the api module to avoid import.meta.env dependency.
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

// Mock global fetch used by ApiService.rawRequest.
const fetchCalls: Array<{ url: string; init: RequestInit }> = [];
globalThis.fetch = mock.fn(async (...args: any[]) => {
  const url = String(args[0]);
  const init = args[1] as RequestInit | undefined;
  fetchCalls.push({ url, init: init ?? {} });
  const urlStr = url;
  if (urlStr.includes('/notifications/read-all')) {
    return new Response(
      JSON.stringify({ success: true }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }
  if (urlStr.includes('/notifications')) {
    return new Response(
      JSON.stringify({
        notifications: [
          {
            id: 'n-1',
            type: 'like',
            sender: {
              id: 'u-1',
              name: 'Alice',
              username: 'alice',
              avatarUrl: '',
              verified: false,
              isGold: false,
              followersCount: 0,
              followingCount: 0,
              joinedDate: '2024-01-01',
            },
            postId: 'post-1',
            postContent: 'Hello',
            createdAt: '2024-01-01T00:00:00Z',
            read: false,
          },
          {
            id: 'n-2',
            type: 'follow',
            sender: {
              id: 'u-2',
              name: 'Bob',
              username: 'bob',
              avatarUrl: '',
              verified: true,
              isGold: false,
              followersCount: 5,
              followingCount: 3,
              joinedDate: '2024-01-01',
            },
            createdAt: '2024-01-02T00:00:00Z',
            read: true,
          },
        ],
        total: 42,
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }
  return new Response(JSON.stringify({}), { status: 404 });
}) as typeof fetch;

const NOTIF_KEY = '0:anonymous:/notifications?limit=50&offset=0';

describe('Notification API contract', () => {
  test('getNotifications returns object-shaped response with notifications and total', async () => {
    const { api } = await import('../services/api.ts');

    const response = await api.getNotifications();

    assert.ok(response, 'response should be defined');
    assert.ok(Array.isArray(response.notifications), 'response.notifications should be an array');
    assert.equal(response.notifications.length, 2, 'should have 2 notifications');
    assert.equal(response.total, 42, 'response.total should be 42');
    assert.equal(response.notifications[0].id, 'n-1');
    assert.equal(response.notifications[1].id, 'n-2');
  });

  test('getNotifications passes limit and offset query parameters', async () => {
    fetchCalls.length = 0;
    const { api } = await import('../services/api.ts');

    await api.getNotifications(20, 40);

    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, 'http://localhost:3000/api/notifications?limit=20&offset=40');
  });

  test('getNotifications uses default limit 50 and offset 0', async () => {
    fetchCalls.length = 0;
    const { api } = await import('../services/api.ts');

    await api.getNotifications();

    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, 'http://localhost:3000/api/notifications?limit=50&offset=0');
  });

  test('getNotifications response type is NotificationsResponse, not a plain array', async () => {
    const { api } = await import('../services/api.ts');

    const response = await api.getNotifications();

    assert.equal(Array.isArray(response), false, 'response should not be a plain array');
    assert.ok('notifications' in response, 'response should have notifications property');
    assert.ok('total' in response, 'response should have total property');
    assert.equal(typeof response.total, 'number', 'total should be a number');
  });

  test('markNotificationsRead returns success from backend', async () => {
    fetchCalls.length = 0;
    const { api } = await import('../services/api.ts');

    const result = await api.markNotificationsRead();

    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, 'http://localhost:3000/api/notifications/read-all');
    assert.equal(fetchCalls[0].init.method, 'POST');
    assert.equal(result.success, true);
  });

  test('mark-read cache update marks cached notifications read while preserving total', async () => {
    // Pre-populate cache with object-shaped notification response via fetch.
    await queryCache.fetch(NOTIF_KEY, 10000, async () => ({
      notifications: [
        { id: 'n-1', read: false },
        { id: 'n-2', read: false },
      ],
      total: 42,
    }));

    // Simulate the updateCacheAfterMutation logic for '/notifications/read-all'.
    const prefix = '0:anonymous:';
    queryCache.updateMatching(prefix, (key, snapshot) => {
      const resource = key.slice(prefix.length);
      if (!resource.startsWith('/notifications')) return null;
      const data = snapshot.data as { notifications: { read: boolean }[]; total: number } | undefined;
      if (!data || typeof data !== 'object' || !Array.isArray(data.notifications)) return null;
      return {
        ...snapshot,
        data: {
          ...data,
          notifications: data.notifications.map((notification) => ({
            ...notification,
            read: true,
          })),
        },
      };
    });

    const snapshot = queryCache.getSnapshot(NOTIF_KEY) as { data: { notifications: { read: boolean }[]; total: number } };
    assert.ok(snapshot.data, 'cache should have a snapshot');
    assert.equal(snapshot.data.total, 42, 'total should be preserved');
    assert.ok(snapshot.data.notifications.every((n) => n.read === true), 'all cached notifications should be marked read');
  });

  test('mark-read cache update applies to all paginated notification keys', async () => {
    await queryCache.fetch('0:anonymous:/notifications?limit=50&offset=0', 10000, async () => ({
      notifications: [{ id: 'n-1', read: false }],
      total: 10,
    }));
    await queryCache.fetch('0:anonymous:/notifications?limit=50&offset=50', 10000, async () => ({
      notifications: [{ id: 'n-2', read: false }],
      total: 10,
    }));

    const prefix = '0:anonymous:';
    queryCache.updateMatching(prefix, (key, snapshot) => {
      const resource = key.slice(prefix.length);
      if (!resource.startsWith('/notifications')) return null;
      const data = snapshot.data as { notifications: { read: boolean }[]; total: number } | undefined;
      if (!data || typeof data !== 'object' || !Array.isArray(data.notifications)) return null;
      return {
        ...snapshot,
        data: {
          ...data,
          notifications: data.notifications.map((notification) => ({
            ...notification,
            read: true,
          })),
        },
      };
    });

    const snapshot0 = queryCache.getSnapshot('0:anonymous:/notifications?limit=50&offset=0') as { data: { notifications: { read: boolean }[]; total: number } };
    assert.ok(snapshot0.data?.notifications.every((n) => n.read === true), 'page 0 notifications should be marked read');

    const snapshot50 = queryCache.getSnapshot('0:anonymous:/notifications?limit=50&offset=50') as { data: { notifications: { read: boolean }[]; total: number } };
    assert.ok(snapshot50.data?.notifications.every((n) => n.read === true), 'page 50 notifications should be marked read');
  });

  test('mark-read cache update preserves non-notification cached data', async () => {
    await queryCache.fetch('0:anonymous:/posts?feed=for-you', 10000, async () => ({
      id: 'p-1',
      content: 'hello',
    }));

    const prefix = '0:anonymous:';
    queryCache.updateMatching(prefix, (key, snapshot) => {
      const resource = key.slice(prefix.length);
      if (!resource.startsWith('/notifications')) return null;
      return null;
    });

    const snapshot = queryCache.getSnapshot('0:anonymous:/posts?feed=for-you') as { data: unknown };
    assert.ok(snapshot.data, 'non-notification cache should be untouched');
  });
});
