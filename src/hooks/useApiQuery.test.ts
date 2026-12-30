import { before, beforeEach, describe, test, mock } from 'node:test';
import assert from 'node:assert/strict';
import type { NotificationsResponse } from '../types/index.ts';

const backendUrlSpec = new URL(
  '../config/backendUrl.ts',
  import.meta.url,
).href;

interface PendingEffect {
  effect: () => void | (() => void);
  deps?: unknown[];
}

interface HookRuntime {
  refs: Array<{ current: unknown }>;
  effectDeps: Array<unknown[] | undefined>;
  pendingEffects: PendingEffect[];
  refCursor: number;
  subscribe?: (listener: () => void) => () => void;
  unsubscribe?: () => void;
  scheduleRender: () => void;
}

let activeRuntime: HookRuntime | null = null;

function useRefMock<T>(initial: T): { current: T } {
  const runtime = activeRuntime;
  if (!runtime) throw new Error('Hook runtime is not active');
  const index = runtime.refCursor++;
  if (!(index in runtime.refs)) runtime.refs[index] = { current: initial };
  return runtime.refs[index] as { current: T };
}

function useEffectMock(effect: () => void | (() => void), deps?: unknown[]): void {
  activeRuntime?.pendingEffects.push({ effect, deps });
}

function useCallbackMock<T>(callback: T, _deps: unknown[]): T {
  return callback;
}

function useSyncExternalStoreMock<T>(
  subscribe: (listener: () => void) => () => void,
  getSnapshot: () => T,
  _getServerSnapshot?: () => T,
): T {
  const runtime = activeRuntime;
  if (!runtime) throw new Error('Hook runtime is not active');
  if (!runtime.subscribe) {
    runtime.subscribe = subscribe;
    runtime.unsubscribe = subscribe(() => runtime.scheduleRender());
  }
  return getSnapshot();
}

// Provide the hook primitives used by useApiQuery so the real hook, API
// service, and query cache can be exercised without a DOM renderer.
mock.module(import.meta.resolve('react'), {
  exports: {
    useCallback: useCallbackMock,
    useEffect: useEffectMock,
    useRef: useRefMock,
    useSyncExternalStore: useSyncExternalStoreMock,
  },
} as any);

mock.module(backendUrlSpec, {
  exports: {
    getBackendApiUrl: () => 'http://localhost:3000',
    BACKEND_URL: 'http://localhost:3000',
  },
} as any);

interface Waiter<T> {
  predicate: (value: T) => boolean;
  resolve: (value: T) => void;
}

function depsEqual(current: unknown[] | undefined, next: unknown[] | undefined): boolean {
  if (!current || !next || current.length !== next.length) return false;
  return current.every((value, index) => Object.is(value, next[index]));
}

function renderHook<T>(hook: () => T) {
  const waiters: Array<Waiter<T>> = [];
  const runtime: HookRuntime = {
    refs: [],
    effectDeps: [],
    pendingEffects: [],
    refCursor: 0,
    scheduleRender: () => {
      if (destroyed || scheduled) return;
      scheduled = true;
      queueMicrotask(() => {
        scheduled = false;
        if (!destroyed) render();
      });
    },
  };
  let destroyed = false;
  let scheduled = false;
  let latest!: T;

  const render = (): T => {
    runtime.pendingEffects = [];
    runtime.refCursor = 0;
    activeRuntime = runtime;
    try {
      latest = hook();
    } finally {
      activeRuntime = null;
    }

    for (let index = 0; index < runtime.pendingEffects.length; index += 1) {
      const pending = runtime.pendingEffects[index];
      if (!depsEqual(runtime.effectDeps[index], pending.deps)) {
        runtime.effectDeps[index] = pending.deps;
        pending.effect();
      }
    }

    for (let index = waiters.length - 1; index >= 0; index -= 1) {
      if (waiters[index].predicate(latest)) {
        const [waiter] = waiters.splice(index, 1);
        waiter.resolve(latest);
      }
    }
    return latest;
  };

  render();

  return {
    get result(): T {
      return latest;
    },
    waitFor(predicate: (value: T) => boolean, timeoutMs = 2000): Promise<T> {
      if (predicate(latest)) return Promise.resolve(latest);
      return new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => {
          const index = waiters.indexOf(waiter);
          if (index >= 0) waiters.splice(index, 1);
          reject(new Error('Timed out waiting for hook update'));
        }, timeoutMs);
        const waiter: Waiter<T> = {
          predicate,
          resolve: (value) => {
            clearTimeout(timer);
            resolve(value);
          },
        };
        waiters.push(waiter);
      });
    },
    unmount() {
      destroyed = true;
      runtime.unsubscribe?.();
      runtime.unsubscribe = undefined;
      runtime.subscribe = undefined;
    },
  };
}

const fetchCalls: string[] = [];
type FetchHandler = (url: string, init?: RequestInit) => Promise<Response>;
let fetchHandler: FetchHandler = async () => new Response(JSON.stringify({}), { status: 404 });

globalThis.fetch = mock.fn(async (...args: any[]) => {
  const url = String(args[0]);
  const init = args[1] as RequestInit | undefined;
  fetchCalls.push(url);
  return fetchHandler(url, init);
}) as typeof fetch;

function jsonResponse(payload: unknown, status = 200): Response {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

let api: typeof import('../services/api.ts').api;
let queryCache: typeof import('../services/queryCache.ts').queryCache;
let useApiQuery: typeof import('./useApiQuery.ts').useApiQuery;

describe('useApiQuery notification loading', () => {
  before(async () => {
    api = (await import('../services/api.ts')).api;
    queryCache = (await import('../services/queryCache.ts')).queryCache;
    useApiQuery = (await import('./useApiQuery.ts')).useApiQuery;
  });

  beforeEach(() => {
    queryCache.clear();
    fetchCalls.length = 0;
    fetchHandler = async () => jsonResponse({}, 404);
  });

  test('receives the paginated notification response and exits loading', async () => {
    fetchHandler = async () => jsonResponse({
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
      ],
      total: 1,
    });

    const harness = renderHook(() => useApiQuery<NotificationsResponse>(
      '/notifications?limit=50&offset=0',
      () => api.getNotifications(50, 0),
    ));

    assert.equal(harness.result.isLoading, true);
    assert.equal(harness.result.data, undefined);

    const result = await harness.waitFor((value) => !value.isLoading);

    assert.equal(result.error, undefined);
    assert.equal(result.data?.notifications.length, 1);
    assert.equal(result.data?.notifications[0].id, 'n-1');
    assert.equal(result.data?.total, 1);
    assert.deepEqual(fetchCalls, ['http://localhost:3000/api/notifications?limit=50&offset=0']);

    const snapshot = api.getCacheSnapshot<NotificationsResponse>('/notifications?limit=50&offset=0');
    assert.equal(snapshot.data?.notifications[0].id, 'n-1');

    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(fetchCalls.length, 1, 'rerendering should reuse the cached page');

    harness.unmount();
  });

  test('exposes notification request errors and exits loading', async () => {
    const originalWarn = console.warn;
    console.warn = () => {};
    try {
      fetchHandler = async () => jsonResponse({ error: 'Notification lookup failed' }, 500);

      const harness = renderHook(() => useApiQuery<NotificationsResponse>(
        '/notifications?limit=50&offset=0',
        () => api.getNotifications(50, 0),
      ));

      assert.equal(harness.result.isLoading, true);
      const result = await harness.waitFor((value) => !value.isLoading);

      assert.ok(result.error instanceof Error);
      assert.equal(result.data, undefined);
      assert.equal(harness.result.isLoading, false);
      assert.equal(fetchCalls.length, 1);

      harness.unmount();
    } finally {
      console.warn = originalWarn;
    }
  });
});
