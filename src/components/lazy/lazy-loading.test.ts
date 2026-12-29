import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';

// Verify that lazy-loaded page modules export the expected components.
async function checkLazyExport(
  modulePath: string,
  exportName: string,
): Promise<void> {
  const mod = await import(modulePath);
  assert.ok(mod[exportName], `${modulePath} should export ${exportName}`);
  assert.equal(
    typeof mod[exportName],
    'function',
    `${modulePath}.${exportName} should be a React component`,
  );
}

describe('Route-level lazy loading', () => {
  test('LazyExploreView exports a function component', async () => {
    await checkLazyExport('./LazyExploreView.tsx', 'LazyExploreView');
  });

  test('LazyMessagesView exports a function component', async () => {
    await checkLazyExport('./LazyMessagesView.tsx', 'LazyMessagesView');
  });

  test('LazySettingsView exports a function component', async () => {
    await checkLazyExport('./LazySettingsView.tsx', 'LazySettingsView');
  });

  test('LazyProfileView exports a function component', async () => {
    await checkLazyExport('./LazyProfileView.tsx', 'LazyProfileView');
  });

  test('LazyNotificationsView exports a function component', async () => {
    await checkLazyExport('./LazyNotificationsView.tsx', 'LazyNotificationsView');
  });

  test('LazyBookmarksView exports a function component', async () => {
    await checkLazyExport('./LazyBookmarksView.tsx', 'LazyBookmarksView');
  });

  test('LazyQelariView exports a function component', async () => {
    await checkLazyExport('./LazyQelariView.tsx', 'LazyQelariView');
  });

  test('PageSkeleton exports a function component', async () => {
    await checkLazyExport('./SuspenseFallback.tsx', 'PageSkeleton');
  });
});
