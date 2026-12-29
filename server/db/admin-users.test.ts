import { test, describe, mock } from 'node:test';
import assert from 'node:assert/strict';

const poolSpecifier = new URL('./pool.ts', import.meta.url).href;
const queryCalls: Array<{ sql: string; values?: unknown[] }> = [];
let queuedRows: unknown[][] = [];
const queryMock = mock.fn(async (sql: string, values?: unknown[]) => {
  queryCalls.push({ sql, values });
  return { rows: queuedRows.shift() ?? [] };
});
mock.module(poolSpecifier, {
  exports: { query: queryMock, withTransaction: mock.fn() },
} as any);
const { getAdminUsers } = await import('./admin.ts');

function arrange(count: number, users: unknown[]) {
  queryCalls.length = 0;
  queuedRows = [[{ count }], users];
  queryMock.mock.resetCalls();
}

const user = (id: string, admin_role: string | null, suspended_at: number | null = null) => ({
  id: Number(id), public_id: id, username: id, name: id, email: null, admin_role,
  verified: false, is_gold: false, suspended_at, suspended_by: null, created_at: 1,
  followers_count: 0, following_count: 0, last_admin_action_at: null,
});

describe('getAdminUsers population and filters', () => {
  test('includes regular NULL-role and admin users and counts the full population', async () => {
    const users = [user('ordinary', null), user('admin', 'admin')];
    arrange(2, users);
    const result = await getAdminUsers();
    assert.deepEqual(result.users, users);
    assert.equal(result.total, 2);
    assert.match(queryCalls[0].sql, /SELECT COUNT\(\*\)/);
    assert.match(queryCalls[1].sql, /FROM zunari_users/);
    assert.doesNotMatch(queryCalls[0].sql, /admin_role IS NOT NULL/);
    assert.doesNotMatch(queryCalls[1].sql, /admin_role IS NOT NULL/);
  });

  test('applies pagination and role filtering consistently to count and rows', async () => {
    arrange(1, [user('admin', 'admin')]);
    const result = await getAdminUsers({ limit: 1, offset: 1, role: 'admin' });
    assert.equal(result.total, 1);
    assert.equal(result.users.length, 1);
    for (const call of queryCalls) assert.match(call.sql, /admin_role = \$1/);
    assert.deepEqual(queryCalls[1].values, ['admin', 1, 1]);
    assert.match(queryCalls[1].sql, /LIMIT \$2 OFFSET \$3/);
  });

  test('all status omits suspension predicate; active and suspended are distinct', async () => {
    arrange(2, [user('a', null), user('b', 'admin')]);
    await getAdminUsers();
    assert.doesNotMatch(queryCalls[0].sql, /suspended_at/);
    arrange(1, [user('a', null)]);
    await getAdminUsers({ suspended: false });
    assert.match(queryCalls[0].sql, /suspended_at IS NULL/);
    assert.match(queryCalls[1].sql, /suspended_at IS NULL/);
    arrange(1, [user('b', 'admin', 5)]);
    await getAdminUsers({ suspended: true });
    assert.match(queryCalls[0].sql, /suspended_at IS NOT NULL/);
    assert.match(queryCalls[1].sql, /suspended_at IS NOT NULL/);
  });
});
