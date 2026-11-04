// 同一瀏覽器開多個專案分頁時，每個分頁要認自己網址上的專案，不可被別的分頁蓋掉。
// 執行：node --test tests/currentSprint.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveSprintId, resolveSprintName } from '../src/lib/currentSprint.ts';

const store = (o: Record<string, string>) => (k: string) => (k in o ? o[k] : null);

test('網址的 ?sprint= 優先於共用的 localStorage', () => {
  // A 分頁先開、B 分頁後開 → localStorage 被寫成 B；A 分頁仍要認 A
  assert.equal(resolveSprintId('?sprint=A', 'B'), 'A');
});

test('沒有網址參數時才用 localStorage', () => {
  assert.equal(resolveSprintId('', 'B'), 'B');
  assert.equal(resolveSprintId('', null), null);
});

test('名稱依 id 取，不被別的分頁最後寫入的名稱蓋掉', () => {
  const read = store({
    currentSprintId: 'A',
    currentSprintName: 'A 專案',
    sprintName_A: 'A 專案',
    sprintName_B: 'B 專案',
  });
  assert.equal(resolveSprintName('B', read), 'B 專案');
  assert.equal(resolveSprintName('A', read), 'A 專案');
});

test('舊的共用名稱只在 id 相符時才採用', () => {
  const read = store({ currentSprintId: 'A', currentSprintName: 'A 專案' });
  assert.equal(resolveSprintName('B', read), '');
  assert.equal(resolveSprintName('A', read), 'A 專案');
});

test('未登入模式從 sprints 清單找名稱', () => {
  const read = store({
    currentSprintId: 'A',
    currentSprintName: 'A 專案',
    sprints: JSON.stringify([{ id: 'B', name: 'B 專案' }]),
  });
  assert.equal(resolveSprintName('B', read), 'B 專案');
});
