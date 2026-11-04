// ── 未存檔草稿要不要套用 ──
//
// useAutoSave 會把「還沒成功寫進雲端的變更」暫存到 localStorage，好讓使用者
// 關掉頁面前的最後幾個字不會消失。問題是草稿原本沒有時間概念，載入時一律
// 優先於雲端資料，於是隔了兩週再打開同一頁，那份舊草稿就把這期間所有人的
// 成果整包蓋掉（2026-09-17 就是這樣掉了 10 筆任務）。
//
// 這裡把判斷抽成純函式：草稿只有在「確定比雲端最後一次寫入還新」時才算有效，
// 而且只套用使用者真正改過的欄位，不把草稿裡那份過期的整體快照帶進去。

export interface DraftEnvelope {
  savedAt: number;
  dirtyKeys: string[];
  data: Record<string, unknown>;
}

export interface ResolveDraftInput {
  /** localStorage 讀出來的原始字串 */
  raw: string | null;
  /** 該頁雲端最後一次成功寫入的時間；舊 sprint 可能還沒有這個欄位 */
  cloudUpdatedAt?: number;
  now: number;
  /** cloudUpdatedAt 不明時的保險期限，預設 12 小時 */
  maxAgeMs?: number;
}

export type DiscardReason = 'corrupt' | 'legacy' | 'stale' | 'empty';

export type ResolveDraftResult =
  | { action: 'none' }
  | { action: 'apply'; data: Record<string, unknown>; savedAt: number }
  | { action: 'discard'; reason: DiscardReason; savedAt?: number };

const DEFAULT_MAX_AGE_MS = 12 * 3600_000;

export function makeDraft(
  data: Record<string, unknown>,
  dirtyKeys: string[],
  now: number,
): string {
  return JSON.stringify({ savedAt: now, dirtyKeys, data } satisfies DraftEnvelope);
}

function isEnvelope(v: unknown): v is DraftEnvelope {
  if (!v || typeof v !== 'object') return false;
  const o = v as Record<string, unknown>;
  return typeof o.savedAt === 'number'
    && Array.isArray(o.dirtyKeys)
    && !!o.data
    && typeof o.data === 'object';
}

export function resolveDraft(input: ResolveDraftInput): ResolveDraftResult {
  const { raw, cloudUpdatedAt, now, maxAgeMs = DEFAULT_MAX_AGE_MS } = input;
  if (!raw) return { action: 'none' };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { action: 'discard', reason: 'corrupt' };
  }

  // 修復前寫入的草稿是沒有時間戳的裸資料。既然無從判斷新舊，就一律不套用——
  // 這些殘留正是資料被覆蓋的來源，留著只會變成隨時引爆的舊快照。
  if (!isEnvelope(parsed)) return { action: 'discard', reason: 'legacy' };

  const { savedAt, dirtyKeys, data } = parsed;

  const changed = dirtyKeys.filter(k => Object.prototype.hasOwnProperty.call(data, k));
  if (changed.length === 0) return { action: 'discard', reason: 'empty' };

  // 雲端在這份草稿之後又被寫過（可能是別人存的），套用就會蓋掉那些變更。
  // 時間相同也視為過期：分不出先後時，保住雲端上已經成功落地的資料。
  if (typeof cloudUpdatedAt === 'number') {
    if (savedAt <= cloudUpdatedAt) return { action: 'discard', reason: 'stale', savedAt };
  } else if (now - savedAt > maxAgeMs) {
    return { action: 'discard', reason: 'stale', savedAt };
  }

  const picked: Record<string, unknown> = {};
  for (const k of changed) picked[k] = data[k];
  return { action: 'apply', data: picked, savedAt };
}
