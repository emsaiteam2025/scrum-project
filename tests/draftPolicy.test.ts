// 草稿套用政策的測試。
//
// 背景：2026-09-17 14:07 發生資料遺失——一位同仁 9/02 在 backlog 頁留下未存完的
// localStorage 草稿，15 天後再打開該頁，草稿被無條件套用並整包回寫雲端，
// 抹掉這期間其他人新增的 10 筆任務，還把數筆任務的標題與狀態退回舊值。
//
// 這裡鎖住的行為：草稿只有在「比雲端最後一次寫入還新」時才可以套用。
// 執行：node --test tests/draftPolicy.test.ts

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeDraft, resolveDraft } from '../src/lib/draftPolicy.ts';

const HOUR = 3600_000;
const NOW = 1_800_000_000_000;

test('沒有草稿時不做任何事', () => {
  assert.deepEqual(resolveDraft({ raw: null, now: NOW }), { action: 'none' });
});

test('草稿字串壞掉時丟棄', () => {
  const r = resolveDraft({ raw: '{壞掉的 JSON', now: NOW });
  assert.equal(r.action, 'discard');
  assert.equal(r.action === 'discard' && r.reason, 'corrupt');
});

test('舊格式草稿（沒有時間戳）一律丟棄，因為無法判斷新舊', () => {
  // 修復前寫入的草稿都是這種裸資料格式，全部是可疑的殘留
  const raw = JSON.stringify({ tasks: [{ id: 'task-1', title: '舊資料' }], sprintGoal: '舊目標' });
  const r = resolveDraft({ raw, now: NOW, cloudUpdatedAt: NOW - HOUR });
  assert.equal(r.action, 'discard');
  assert.equal(r.action === 'discard' && r.reason, 'legacy');
});

test('草稿比雲端新時套用（同一人剛才沒存完，要救回來）', () => {
  const raw = makeDraft({ sprintGoal: '剛打的字' }, ['sprintGoal'], NOW - 5000);
  const r = resolveDraft({ raw, now: NOW, cloudUpdatedAt: NOW - 60_000 });
  assert.equal(r.action, 'apply');
  assert.deepEqual(r.action === 'apply' && r.data, { sprintGoal: '剛打的字' });
});

test('草稿比雲端舊時丟棄——這正是 9/17 資料遺失的情境', () => {
  const draftSavedAt = NOW - 15 * 24 * HOUR;          // 9/02 留下的草稿
  const cloudUpdatedAt = NOW - 4 * HOUR;              // 雲端 9/17 上午還有人在改
  const raw = makeDraft({ tasks: [{ id: 'task-1' }] }, ['tasks'], draftSavedAt);
  const r = resolveDraft({ raw, now: NOW, cloudUpdatedAt });
  assert.equal(r.action, 'discard');
  assert.equal(r.action === 'discard' && r.reason, 'stale');
  assert.equal(r.action === 'discard' && r.savedAt, draftSavedAt);
});

test('草稿與雲端同時間時保守丟棄', () => {
  const raw = makeDraft({ tasks: [] }, ['tasks'], NOW - HOUR);
  const r = resolveDraft({ raw, now: NOW, cloudUpdatedAt: NOW - HOUR });
  assert.equal(r.action, 'discard');
  assert.equal(r.action === 'discard' && r.reason, 'stale');
});

test('雲端時間不明時，草稿在保險期限內才套用', () => {
  const fresh = makeDraft({ sprintGoal: 'a' }, ['sprintGoal'], NOW - 2 * HOUR);
  assert.equal(resolveDraft({ raw: fresh, now: NOW }).action, 'apply');

  const old = makeDraft({ sprintGoal: 'a' }, ['sprintGoal'], NOW - 30 * HOUR);
  const r = resolveDraft({ raw: old, now: NOW });
  assert.equal(r.action, 'discard');
  assert.equal(r.action === 'discard' && r.reason, 'stale');
});

test('草稿沒有任何實際變更時丟棄', () => {
  const raw = makeDraft({ tasks: [] }, [], NOW - 1000);
  const r = resolveDraft({ raw, now: NOW, cloudUpdatedAt: NOW - HOUR });
  assert.equal(r.action, 'discard');
  assert.equal(r.action === 'discard' && r.reason, 'empty');
});

test('套用時只回傳草稿中實際被改過的欄位，不整包覆蓋', () => {
  // 草稿裡的 tasks 是載入當時的雲端快照，使用者只改了 sprintGoal。
  // 若把 tasks 一起套用，就會把別人後來的變更蓋掉。
  const raw = makeDraft(
    { sprintGoal: '新目標', tasks: [{ id: 'task-old' }] },
    ['sprintGoal'],
    NOW - 5000,
  );
  const r = resolveDraft({ raw, now: NOW, cloudUpdatedAt: NOW - 60_000 });
  assert.equal(r.action, 'apply');
  assert.deepEqual(r.action === 'apply' && r.data, { sprintGoal: '新目標' });
});

test('makeDraft 寫出的字串帶得動時間戳與變更欄位', () => {
  const raw = makeDraft({ a: 1 }, ['a'], NOW);
  assert.deepEqual(JSON.parse(raw), { savedAt: NOW, dirtyKeys: ['a'], data: { a: 1 } });
});
