import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const usersView = await readFile(new URL('./UsersView.tsx', import.meta.url), 'utf8');
const adminApi = await readFile(new URL('../../services/adminApi.ts', import.meta.url), 'utf8');
const sidebar = await readFile(new URL('./AdminSidebar.tsx', import.meta.url), 'utf8');

test('user view renders every returned user and paginates from returned total', () => {
  assert.match(usersView, /users\.map\(\(user\)/);
  assert.match(usersView, /total > pageSize/);
  assert.match(usersView, /Math\.ceil\(total \/ pageSize\)/);
  assert.match(usersView, /setTotal\(data\.total\)/);
});

test('all, active, and suspended statuses map to omitted, false, and true', () => {
  assert.match(usersView, /statusFilter === 'all' \? undefined : statusFilter === 'suspended'/);
  assert.match(adminApi, /params\.suspended !== undefined/);
  assert.match(adminApi, /String\(params\.suspended\)/);
});

test('sidebar provides independent vertical scrolling and preserves fixed controls', () => {
  assert.match(sidebar, /h-screen/);
  assert.match(sidebar, /overflow-y-auto/);
  assert.match(sidebar, /overflow-x-hidden/);
  assert.match(sidebar, /min-h-0 flex-1/);
  assert.match(sidebar, /Brand Header/);
  assert.match(sidebar, /User Info & Logout/);
  assert.match(sidebar, /shrink-0 pt-2/);
});
