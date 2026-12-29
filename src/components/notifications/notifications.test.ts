import { describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';

// Mock backend URL before importing modules that transitively load config/backendUrl.ts.
const backendUrlSpec = new URL(
  '../../config/backendUrl.ts',
  import.meta.url,
).href;
mock.module(backendUrlSpec, {
  exports: {
    getBackendApiUrl: () => 'http://localhost:3000',
    BACKEND_URL: 'http://localhost:3000',
  },
} as any);

import type { Notification, NotificationsResponse, User } from '../../types/index.ts';

const testUser: User = {
  id: 'user-1',
  name: 'Test User',
  username: 'testuser',
  avatarUrl: '',
  verified: false,
  isGold: false,
  followersCount: 0,
  followingCount: 0,
  joinedDate: '2024-01-01',
};

const testNotification: Notification = {
  id: 'n-1',
  type: 'like',
  sender: testUser,
  postId: 'post-1',
  postContent: 'Hello world',
  createdAt: '2024-01-01T00:00:00Z',
  read: false,
};

const testNotificationsResponse: NotificationsResponse = {
  notifications: [testNotification],
  total: 1,
};

describe('NotificationsView', () => {
  test('NotificationsView is a valid React component', async () => {
    const { NotificationsView } = await import('./NotificationsView.tsx');

    assert.ok(NotificationsView, 'NotificationsView should be defined');
    assert.equal(typeof NotificationsView, 'function', 'NotificationsView should be a function component');
  });

  test('NotificationsView element creation accepts expected props shape', async () => {
    const { NotificationsView } = await import('./NotificationsView.tsx');

    const element = React.createElement(NotificationsView, {
      onPostClick: (postId: string) => {},
      onUserClick: (username: string) => {},
    });
    assert.ok(element, 'NotificationsView element should be created');
    assert.equal(element.type, NotificationsView, 'Element type should be NotificationsView');
  });

  test('NotificationsResponse type has notifications array and total number', () => {
    const response: NotificationsResponse = testNotificationsResponse;
    assert.ok(Array.isArray(response.notifications), 'notifications should be an array');
    assert.equal(typeof response.total, 'number', 'total should be a number');
    assert.equal(response.notifications.length, 1);
    assert.equal(response.total, 1);
  });

  test('NotificationsResponse is not a plain array', () => {
    const response: NotificationsResponse = testNotificationsResponse;
    assert.equal(Array.isArray(response), false, 'response should not be a plain array');
    assert.ok('notifications' in response, 'should have notifications property');
    assert.ok('total' in response, 'should have total property');
  });

  test('filtering logic handles all notification types', () => {
    const all: Notification[] = [
      { ...testNotification, type: 'like', read: false },
      { ...testNotification, id: 'n-2', type: 'repost', read: false },
      { ...testNotification, id: 'n-3', type: 'follow', read: false },
      { ...testNotification, id: 'n-4', type: 'reply', read: false },
      { ...testNotification, id: 'n-5', type: 'mention', read: false },
    ];

    const allTab = all.filter((n) => true);
    assert.equal(allTab.length, 5);

    const verifiedTab = all.filter((n) => n.sender.verified);
    assert.equal(verifiedTab.length, 0);

    const mentionsTab = all.filter((n) => n.type === 'mention' || n.type === 'reply');
    assert.equal(mentionsTab.length, 2);
  });
});
