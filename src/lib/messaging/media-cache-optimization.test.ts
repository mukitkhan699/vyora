import { describe, test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { CacheManager } from './cache-manager.ts';
import { getDB, isIndexedDBAvailable } from './database.ts';
import type { StoredMediaMetadata } from './database.ts';

const TEST_ACCOUNT_ID = 'test-cache-opt-account';

async function setupDB(): Promise<void> {
  const db = await getDB();
  const tx = db.transaction(['media_metadata'], 'readwrite');
  const store = tx.objectStore('media_metadata');
  // Clear all existing entries
  const request = store.clear();
  await new Promise<void>((resolve, reject) => {
    request.onsuccess = () => resolve();
    request.onerror = () => reject(request.error);
  });
}

describe('Media cache optimization', () => {
  before(async () => {
    const available = await isIndexedDBAvailable();
    if (!available) {
      console.warn('IndexedDB not available, skipping media cache optimization tests');
      return;
    }
    await setupDB();
  });

  after(async () => {
    const available = await isIndexedDBAvailable();
    if (!available) return;
    await setupDB();
  });

  test('cacheMedia with cacheFullResolution=false does not store blob in IndexedDB', async () => {
    const available = await isIndexedDBAvailable();
    if (!available) {
      console.warn('IndexedDB not available, skipping test');
      return;
    }

    const manager = new CacheManager({ maxCacheSize: 10 * 1024 * 1024, maxMediaAge: 30 * 24 * 60 * 60 * 1000 });
    manager.setAccountId(TEST_ACCOUNT_ID);

    const blob = new Blob(['test-image-data'], { type: 'image/jpeg' });

    await manager.cacheMedia('asset-no-blob', 'conv-1', blob, 'image/jpeg', false);

    const db = await getDB();
    const tx = db.transaction(['media_metadata'], 'readonly');
    const store = tx.objectStore('media_metadata');
    const metadata = await new Promise<StoredMediaMetadata | null>((resolve) => {
      const request = store.get('asset-no-blob');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    });

    assert.ok(metadata, 'Metadata should be stored even without blob');
    assert.equal(metadata?.assetId, 'asset-no-blob');
    assert.equal(metadata?.localBlob, null, 'localBlob should be null when cacheFullResolution=false');
    assert.equal(metadata?.fileSize, blob.size, 'fileSize should still be recorded');
  });

  test('cacheMedia with cacheFullResolution=true stores blob in IndexedDB', async () => {
    const available = await isIndexedDBAvailable();
    if (!available) {
      console.warn('IndexedDB not available, skipping test');
      return;
    }

    const manager = new CacheManager({ maxCacheSize: 10 * 1024 * 1024, maxMediaAge: 30 * 24 * 60 * 60 * 1000 });
    manager.setAccountId(TEST_ACCOUNT_ID);

    const blob = new Blob(['test-image-data'], { type: 'image/jpeg' });

    await manager.cacheMedia('asset-with-blob', 'conv-1', blob, 'image/jpeg', true);

    const db = await getDB();
    const tx = db.transaction(['media_metadata'], 'readonly');
    const store = tx.objectStore('media_metadata');
    const metadata = await new Promise<StoredMediaMetadata | null>((resolve) => {
      const request = store.get('asset-with-blob');
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    });

    assert.ok(metadata, 'Metadata should be stored');
    assert.ok(metadata?.localBlob, 'localBlob should be present when cacheFullResolution=true');
  });

  test('getCachedMedia returns null when localBlob was not cached', async () => {
    const available = await isIndexedDBAvailable();
    if (!available) {
      console.warn('IndexedDB not available, skipping test');
      return;
    }

    const manager = new CacheManager({ maxCacheSize: 10 * 1024 * 1024, maxMediaAge: 30 * 24 * 60 * 60 * 1000 });
    manager.setAccountId(TEST_ACCOUNT_ID);

    const blob = new Blob(['test-image-data'], { type: 'image/jpeg' });

    await manager.cacheMedia('asset-no-blob-2', 'conv-1', blob, 'image/jpeg', false);

    const result = await manager.getCachedMedia('asset-no-blob-2');
    assert.equal(result, null, 'getCachedMedia should return null when blob was not cached');
  });

  test('getCachedMedia returns blob when cached with full resolution', async () => {
    const available = await isIndexedDBAvailable();
    if (!available) {
      console.warn('IndexedDB not available, skipping test');
      return;
    }

    const manager = new CacheManager({ maxCacheSize: 10 * 1024 * 1024, maxMediaAge: 30 * 24 * 60 * 60 * 1000 });
    manager.setAccountId(TEST_ACCOUNT_ID);

    const blob = new Blob(['test-image-data-full'], { type: 'image/jpeg' });

    await manager.cacheMedia('asset-with-blob-2', 'conv-1', blob, 'image/jpeg', true);

    const result = await manager.getCachedMedia('asset-with-blob-2');
    assert.ok(result, 'getCachedMedia should return blob when cached');
    assert.equal(result.size, blob.size, 'Returned blob should match cached size');
  });

  test('Default cacheMedia behavior caches full resolution (backward compatible)', async () => {
    const available = await isIndexedDBAvailable();
    if (!available) {
      console.warn('IndexedDB not available, skipping test');
      return;
    }

    const manager = new CacheManager({ maxCacheSize: 10 * 1024 * 1024, maxMediaAge: 30 * 24 * 60 * 60 * 1000 });
    manager.setAccountId(TEST_ACCOUNT_ID);

    const blob = new Blob(['default-behavior-test'], { type: 'image/jpeg' });

    await manager.cacheMedia('asset-default', 'conv-1', blob, 'image/jpeg');

    const result = await manager.getCachedMedia('asset-default');
    assert.ok(result, 'Default cacheMedia should cache full resolution blob');
  });

  test('Existing metadata is not overwritten by cacheMedia', async () => {
    const available = await isIndexedDBAvailable();
    if (!available) {
      console.warn('IndexedDB not available, skipping test');
      return;
    }

    const manager = new CacheManager({ maxCacheSize: 10 * 1024 * 1024, maxMediaAge: 30 * 24 * 60 * 60 * 1000 });
    manager.setAccountId(TEST_ACCOUNT_ID);

    const originalBlob = new Blob(['original-data'], { type: 'image/jpeg' });
    await manager.cacheMedia('asset-duplicate', 'conv-1', originalBlob, 'image/jpeg', true);

    const updatedBlob = new Blob(['updated-data'], { type: 'image/jpeg' });
    await manager.cacheMedia('asset-duplicate', 'conv-1', updatedBlob, 'image/jpeg', true);

    const result = await manager.getCachedMedia('asset-duplicate');
    assert.ok(result, 'Metadata should still be retrievable');
    assert.equal(result.size, originalBlob.size, 'Original blob should be preserved (no overwrite on existing)');
  });
});
