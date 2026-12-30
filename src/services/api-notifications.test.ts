import { describe, test, mock, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import type { NotificationsResponse } from '../types/index.ts';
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

function makeNotification(id: string, read: boolean) {
  return {
    id,
    type: 'like',
    sender: {
      id: `u-${id}`,
      name: `User ${id}`,
      username: `user-${id}`,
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
    read,
  };
}

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

// Mock global fetch used by ApiService.rawRequest.
const fetchCalls: Array<{ url: string; init: RequestInit }> = [];
globalThis.fetch = mock.fn(async (...args: any[]) => {
  const url = String(args[0]);
  const init = args[1] as RequestInit | undefined;
  fetchCalls.push({ url, init: init ?? {} });

  if (url.includes('/notifications/read-all')) {
    return jsonResponse({ success: true });
  }
  if (url.includes('/api/notifications')) {
    const parsed = new URL(url);
    if (parsed.pathname === '/api/notifications') {
      const offset = Number(parsed.searchParams.get('offset') ?? '0');
      const notifications = offset === 0
        ? [makeNotification('n-1', false), makeNotification('n-2', true)]
        : [makeNotification(`n-${offset + 1}`, false)];
      return jsonResponse({ notifications, total: 42 });
    }
  }
  return jsonResponse({}, 404);
}) as typeof fetch;

const DEFAULT_KEY = '0:anonymous:/notifications?limit=50&offset=0';
const SECOND_PAGE_KEY = '0:anonymous:/notifications?limit=50&offset=50';

beforeEach(() => {
  queryCache.clear();
  fetchCalls.length = 0;
});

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
    const { api } = await import('../services/api.ts');

    await api.getNotifications(20, 40);

    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, 'http://localhost:3000/api/notifications?limit=20&offset=40');
  });

  test('getNotifications uses default limit 50 and offset 0', async () => {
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

  test('paginated notification requests receive the 15 second cache TTL', async () => {
    const { api } = await import('../services/api.ts');

    const first = await api.getNotifications();
    const snapshot = api.getCacheSnapshot<NotificationsResponse>('/notifications?limit=50&offset=0');
    assert.ok(snapshot.data, 'paginated response should be stored in the shared query cache');
    assert.ok(snapshot.updatedAt, 'snapshot should record when the response was cached');
    assert.ok(snapshot.expiresAt, 'snapshot should record an expiry time');

    const ttl = snapshot.expiresAt - snapshot.updatedAt;
    assert.ok(ttl >= 14000 && ttl <= 15000, `expected approximately 15000ms TTL, got ${ttl}ms`);

    const second = await api.getNotifications();
    assert.deepEqual(second, first);
    assert.equal(fetchCalls.length, 1, 'a second request within the TTL should use cache');
  });

  test('different notification pages keep distinct cached responses without duplicate requests', async () => {
    const { api } = await import('../services/api.ts');

    const page0 = await api.getNotifications(50, 0);
    const page50 = await api.getNotifications(50, 50);
    assert.equal(fetchCalls.length, 2);

    const page0Again = await api.getNotifications(50, 0);
    const page50Again = await api.getNotifications(50, 50);
    assert.equal(fetchCalls.length, 2, 'cached pages should not be fetched again');
    assert.deepEqual(page0Again, page0);
    assert.deepEqual(page50Again, page50);

    assert.equal(page0.notifications[0].id, 'n-1');
    assert.equal(page0.total, 42);
    assert.equal(page50.notifications[0].id, 'n-51');
    assert.equal(page50.total, 42);

    const snapshot0 = api.getCacheSnapshot<NotificationsResponse>('/notifications?limit=50&offset=0');
    const snapshot50 = api.getCacheSnapshot<NotificationsResponse>('/notifications?limit=50&offset=50');
    assert.equal(snapshot0.data?.notifications[0].id, 'n-1');
    assert.equal(snapshot50.data?.notifications[0].id, 'n-51');

    assert.notEqual(
      api.getCacheKey('/notifications?limit=50&offset=0'),
      api.getCacheKey('/notifications?limit=50&offset=50'),
    );
    assert.notEqual(
      api.getCacheKey('/notifications?limit=50&offset=0'),
      api.getCacheKey('/notifications?limit=20&offset=0'),
    );
    assert.notEqual(
      api.getCacheKey('/notifications?limit=50&offset=0'),
      api.getCacheKey('/posts?feed=for-you'),
    );
  });

  test('markNotificationsRead returns success from backend', async () => {
    const { api } = await import('../services/api.ts');

    const result = await api.markNotificationsRead();

    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, 'http://localhost:3000/api/notifications/read-all');
    assert.equal(fetchCalls[0].init.method, 'POST');
    assert.equal(result.success, true);
  });

  test('mark-all-read updates every cached notification page and preserves response totals', async () => {
    const { api } = await import('../services/api.ts');
    await api.getNotifications(50, 0);
    await api.getNotifications(50, 50);

    const unrelatedNotificationKey = api.getCacheKey('/notifications-summary');
    await queryCache.fetch(unrelatedNotificationKey, 10000, async () => ({
      notifications: [makeNotification('keep-unread', false)],
      total: 1,
    }));
    const postsKey = api.getCacheKey('/posts?feed=for-you');
    await queryCache.fetch(postsKey, 10000, async () => [{ id: 'p-1', content: 'hello' }]);

    fetchCalls.length = 0;
    const result = await api.markNotificationsRead();

    assert.equal(result.success, true);
    assert.equal(fetchCalls.length, 1);
    assert.equal(fetchCalls[0].url, 'http://localhost:3000/api/notifications/read-all');

    const page0 = queryCache.getSnapshot<NotificationsResponse>(DEFAULT_KEY);
    assert.ok(page0.data, 'page 0 snapshot should exist');
    assert.equal(page0.data.total, 42, 'page 0 total should be preserved');
    assert.equal(page0.data.notifications.length, 2);
    assert.ok(page0.data.notifications.every((notification) => notification.read === true));

    const page50 = queryCache.getSnapshot<NotificationsResponse>(SECOND_PAGE_KEY);
    assert.ok(page50.data, 'page 50 snapshot should exist');
    assert.equal(page50.data.total, 42, 'page 50 total should be preserved');
    assert.equal(page50.data.notifications.length, 1);
    assert.ok(page50.data.notifications.every((notification) => notification.read === true));

    const refreshed = await api.getNotifications(50, 0);
    assert.equal(fetchCalls.length, 1, 'refreshing the unread count should reuse the updated cache');
    assert.equal(refreshed.total, 42);
    assert.ok(refreshed.notifications.every((notification) => notification.read === true));
    assert.equal(refreshed.notifications.filter((notification) => !notification.read).length, 0);

    const unrelatedSnapshot = queryCache.getSnapshot<NotificationsResponse>(unrelatedNotificationKey);
    assert.equal(unrelatedSnapshot.data?.notifications[0].read, false);
    assert.equal(unrelatedSnapshot.data?.total, 1);

    const postsSnapshot = queryCache.getSnapshot<Array<{ id: string; content: string }>>(postsKey);
    assert.deepEqual(postsSnapshot.data, [{ id: 'p-1', content: 'hello' }]);
  });
});
