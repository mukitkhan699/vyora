import { describe, test, before, mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const backendUrlSpec = new URL(
  '../../config/backendUrl.ts',
  import.meta.url,
).href;

interface RouteCase {
  wrapper: string;
  wrapperExport: string;
  target: string;
  targetExport: string;
}

const ROUTES: RouteCase[] = [
  {
    wrapper: './LazyExploreView.tsx',
    wrapperExport: 'LazyExploreView',
    target: '../explore/ExploreView.tsx',
    targetExport: 'ExploreView',
  },
  {
    wrapper: './LazyMessagesView.tsx',
    wrapperExport: 'LazyMessagesView',
    target: '../messages/MessagesView.tsx',
    targetExport: 'MessagesView',
  },
  {
    wrapper: './LazySettingsView.tsx',
    wrapperExport: 'LazySettingsView',
    target: '../settings/SettingsView.tsx',
    targetExport: 'SettingsView',
  },
  {
    wrapper: './LazyProfileView.tsx',
    wrapperExport: 'LazyProfileView',
    target: '../profile/ProfileView.tsx',
    targetExport: 'ProfileView',
  },
  {
    wrapper: './LazyNotificationsView.tsx',
    wrapperExport: 'LazyNotificationsView',
    target: '../notifications/NotificationsView.tsx',
    targetExport: 'NotificationsView',
  },
  {
    wrapper: './LazyBookmarksView.tsx',
    wrapperExport: 'LazyBookmarksView',
    target: '../bookmarks/BookmarksView.tsx',
    targetExport: 'BookmarksView',
  },
  {
    wrapper: './LazyQelariView.tsx',
    wrapperExport: 'LazyQelariView',
    target: '../qelari/QelariView.tsx',
    targetExport: 'QelariView',
  },
];

const capturedLoaders: Array<() => Promise<Record<string, unknown>>> = [];
const loadersByWrapper = new Map<string, () => Promise<Record<string, unknown>>>();

const createContextStub = (defaultValue: unknown) => ({
  Provider: () => null,
  Consumer: () => null,
  _currentValue: defaultValue,
});
const noopHook = () => undefined;

// Capture the actual loader functions passed to React.lazy by each wrapper
// without importing the route targets yet. The mock is restored before the
// loaders are invoked so target modules evaluate against real React.
mock.module(import.meta.resolve('react'), {
  exports: {
    default: {
      lazy: (loader: () => Promise<Record<string, unknown>>) => {
        capturedLoaders.push(loader);
        return { $$typeof: Symbol.for('react.lazy') };
      },
      createContext: createContextStub,
      useState: noopHook,
      useEffect: noopHook,
    },
    Suspense: Symbol.for('react.suspense'),
    createContext: createContextStub,
    useContext: noopHook,
    useState: noopHook,
    useEffect: noopHook,
  },
} as any);

describe('Route-level lazy loading', () => {
  test('call controls and LiveKit stay behind a lazy import', () => {
    const callContextSource = readFileSync(
      new URL('../../context/CallContext.tsx', import.meta.url),
      'utf8',
    );

    assert.match(callContextSource, /React\.lazy\(\(\) =>\s*import\('\.\.\/components\/calling\/CallOverlay\.tsx'\)/);
    assert.match(callContextSource, /React\.Suspense/);
  });

  before(async () => {
    for (const route of ROUTES) {
      const beforeCount = capturedLoaders.length;
      const wrapper = await import(route.wrapper);
      assert.equal(
        typeof wrapper[route.wrapperExport],
        'function',
        `${route.wrapper} should export ${route.wrapperExport}`,
      );
      assert.equal(
        capturedLoaders.length,
        beforeCount + 1,
        `${route.wrapper} should register one React.lazy loader`,
      );
      loadersByWrapper.set(route.wrapper, capturedLoaders[capturedLoaders.length - 1]);
    }

    mock.restoreAll();
    mock.module(backendUrlSpec, {
      exports: {
        getBackendApiUrl: () => 'http://localhost:3000',
        BACKEND_URL: 'http://localhost:3000',
      },
    } as any);
  });

  for (const route of ROUTES) {
    test(`${route.wrapper} resolves a React component through default`, async () => {
      const loader = loadersByWrapper.get(route.wrapper);
      assert.ok(loader, `${route.wrapper} should have captured a loader`);

      const resolved = await loader();
      const target = await import(route.target);
      const targetComponent = target[route.targetExport];

      assert.equal(typeof targetComponent, 'function');
      assert.equal(
        typeof resolved.default,
        'function',
        `${route.target} should resolve to a function component through default`,
      );
      assert.equal(
        resolved.default,
        targetComponent,
        `${route.wrapper} should map ${route.targetExport} to default`,
      );

      const React = await import('react');
      const element = React.createElement(resolved.default as React.ComponentType, {});
      assert.ok(React.isValidElement(element));
      assert.equal(element.type, resolved.default);
    });
  }

  test('PageSkeleton exports a React component', async () => {
    const { PageSkeleton } = await import('./SuspenseFallback.tsx');
    assert.equal(typeof PageSkeleton, 'function');
  });
});
