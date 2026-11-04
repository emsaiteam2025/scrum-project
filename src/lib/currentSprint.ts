// ── 目前分頁的 Sprint（專案）是哪一個 ──
//
// 背景：同一個瀏覽器的所有分頁共用同一份 localStorage。以前各頁直接讀
// localStorage 的 currentSprintId / currentSprintName，結果同時開 A、B 兩個專案時，
// 最後開的那個會蓋掉另一個分頁的值——B 分頁的內容是 B（內容依網址 ?sprint= 載入），
// 頁首名稱卻顯示 A；更糟的是改名、切換任務狀態等寫入也會寫錯專案。
//
// 規則：網址上的 ?sprint= 才代表「這個分頁」；localStorage 只當沒有網址參數時的備援。
// 名稱一律依 sprint id 分開存（sprintName_<id>），不再用全瀏覽器共用的一格。

const NAME_PREFIX = 'sprintName_';

export function resolveSprintId(search: string, stored: string | null): string | null {
  const fromUrl = new URLSearchParams(search).get('sprint');
  return fromUrl || stored || null;
}

export function resolveSprintName(
  id: string | null,
  read: (key: string) => string | null,
): string {
  if (!id) return read('currentSprintName') || '';
  const own = read(NAME_PREFIX + id);
  if (own) return own;
  // 舊資料只有共用的一格：只有確定它屬於同一個 id 時才拿來用
  if (read('currentSprintId') === id) return read('currentSprintName') || '';
  // 未登入模式的 Sprint 清單也存在 localStorage
  try {
    const list = JSON.parse(read('sprints') || '[]') as { id: string; name?: string }[];
    return list.find(s => s.id === id)?.name || '';
  } catch {
    return '';
  }
}

export function getCurrentSprintId(): string | null {
  if (typeof window === 'undefined') return null;
  return resolveSprintId(window.location.search, localStorage.getItem('currentSprintId'));
}

export function getCachedSprintName(id: string | null): string {
  if (typeof window === 'undefined') return '';
  return resolveSprintName(id, k => localStorage.getItem(k));
}

export function rememberSprintName(id: string, name: string) {
  if (typeof window === 'undefined' || !id) return;
  try { localStorage.setItem(NAME_PREFIX + id, name); } catch {}
}
