import { describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import type { Post, User } from '../../types/index.ts';

// Mock backendUrl before importing PostCard to avoid import.meta.env dependency
// in the plain Node.js test environment.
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

const testPost: Post = {
  id: 'post-1',
  authorId: 'user-1',
  author: testUser,
  content: 'Hello world',
  mediaUrls: [],
  likesCount: 0,
  repostsCount: 0,
  repliesCount: 0,
  viewsCount: 0,
  isLiked: false,
  isReposted: false,
  isBookmarked: false,
  createdAt: new Date().toISOString(),
};

describe('PostCard memoization', () => {
  test('PostCard is a memoized component', async () => {
    const { PostCard } = await import('./PostCard.tsx');

    assert.ok(PostCard, 'PostCard should be defined');
    // React.memo returns a MemoizedComponent object, not a plain function.
    assert.ok(
      typeof PostCard === 'object' && PostCard !== null,
      'PostCard should be a memoized component object',
    );
  });

  test('PostCard element creation accepts expected props shape', async () => {
    const { PostCard } = await import('./PostCard.tsx');

    const element = React.createElement(PostCard, {
      post: testPost,
      onPostClick: () => {},
      onReplyClick: () => {},
      onUserClick: () => {},
      onTagClick: () => {},
    });
    assert.ok(element, 'PostCard element should be created');
    assert.equal(element.type, PostCard, 'Element type should be the memoized PostCard');
    assert.ok(
      (element.props as { post?: Post }).post,
      'Post prop should be passed through to the element',
    );
  });
});
