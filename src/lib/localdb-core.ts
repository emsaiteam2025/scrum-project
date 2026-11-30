// 與 firebase/firestore 相容的小型資料層（只實作本專案用到的部分）。
// 傳輸方式可抽換：瀏覽器走 /api/db，伺服器端（LINE 路由）直接讀 SQLite。

/* eslint-disable @typescript-eslint/no-explicit-any */

export interface Transport { call(body: Record<string, unknown>): Promise<any> }

export class DbError extends Error {
  constructor(public code: string, message?: string) { super(message || code); }
}

export interface DocRef { __kind: 'doc'; col: string; id: string; path: string }
export interface CollectionRef { __kind: 'col'; col: string }
export interface QueryRef { __kind: 'query'; col: string; where: [string, string, unknown][] }
type Constraint = { __where: [string, string, unknown] };

export interface DocSnap<T = any> {
  id: string; ref: DocRef;
  exists(): boolean; data(): T;
  metadata: { hasPendingWrites: boolean; fromCache: boolean };
}

export function makeApi(transport: Transport) {
  const db = { __db: true };
  // 自己寫入產生的版本號：onSnapshot 輪詢到時要標成 hasPendingWrites，讓呼叫端略過（同 Firestore 行為）
  const ownRevs = new Map<string, Set<number>>();

  const remember = (revs: Record<string, number> | undefined) => {
    for (const [k, r] of Object.entries(revs || {})) {
      if (!ownRevs.has(k)) ownRevs.set(k, new Set());
      const s = ownRevs.get(k)!; s.add(r);
      if (s.size > 50) s.delete(s.values().next().value as number);
    }
  };

  const mkSnap = (ref: DocRef, d: { data: any } | null, pending = false): DocSnap => ({
    id: ref.id, ref,
    exists: () => !!d,
    data: () => (d ? d.data : undefined),
    metadata: { hasPendingWrites: pending, fromCache: false },
  });

  const doc = (_db: unknown, col: string, id: string): DocRef => ({ __kind: 'doc', col, id, path: `${col}/${id}` });
  const collection = (_db: unknown, col: string): CollectionRef => ({ __kind: 'col', col });
  const where = (field: string, op: string, value: unknown): Constraint => ({ __where: [field, op, value] });
  const query = (c: CollectionRef | QueryRef, ...cs: Constraint[]): QueryRef => ({
    __kind: 'query', col: c.col, where: [...((c as QueryRef).where || []), ...cs.map(x => x.__where)],
  });

  async function getDoc(ref: DocRef) {
    const r = await transport.call({ op: 'get', col: ref.col, id: ref.id });
    return mkSnap(ref, r.doc);
  }

  async function getDocs(q: CollectionRef | QueryRef) {
    const r = await transport.call({ op: 'list', col: q.col, where: (q as QueryRef).where || [] });
    const docs = (r.docs as { id: string; data: any }[]).map(d => mkSnap(doc(db, q.col, d.id), d));
    return { docs, size: docs.length, empty: docs.length === 0, forEach: (f: (d: DocSnap) => void) => docs.forEach(f) };
  }

  async function write(w: Record<string, unknown>) {
    const r = await transport.call({ op: 'commit', writes: [w] });
    remember(r.revs);
  }

  const setDoc = (ref: DocRef, data: any, opts?: { merge?: boolean }) =>
    write({ type: 'set', col: ref.col, id: ref.id, data, merge: !!opts?.merge });
  const updateDoc = (ref: DocRef, data: any) => write({ type: 'update', col: ref.col, id: ref.id, data });
  const deleteDoc = (ref: DocRef) => write({ type: 'delete', col: ref.col, id: ref.id });

  /** 以輪詢模擬 Firestore 即時監聽（只用在單一文件）。 */
  function onSnapshot(ref: DocRef, next: (s: DocSnap) => void, error?: (e: unknown) => void) {
    let stopped = false;
    let lastRev: number | null | undefined;
    const key = ref.path;
    const tick = async () => {
      try {
        const r = await transport.call({ op: 'get', col: ref.col, id: ref.id });
        if (stopped) return;
        const rev: number | null = r.doc ? r.doc.rev : null;
        if (lastRev === undefined || rev !== lastRev) {
          const pending = lastRev !== undefined && rev !== null && !!ownRevs.get(key)?.has(rev);
          lastRev = rev;
          next(mkSnap(ref, r.doc, pending));
        }
      } catch (e) { if (!stopped) error?.(e); }
    };
    tick();
    const timer = setInterval(tick, 3000);
    return () => { stopped = true; clearInterval(timer); };
  }

  interface Tx {
    get(ref: DocRef): Promise<DocSnap>;
    set(ref: DocRef, data: any, opts?: { merge?: boolean }): Tx;
    update(ref: DocRef, data: any): Tx;
    delete(ref: DocRef): Tx;
  }

  /** 樂觀鎖交易：讀取時記版本，提交時版本不符就整個重跑。 */
  async function runTransaction<T>(_db: unknown, fn: (tx: Tx) => Promise<T>): Promise<T> {
    for (let attempt = 0; attempt < 6; attempt++) {
      const seen = new Map<string, { ref: DocRef; rev: number }>();
      const writes: Record<string, unknown>[] = [];
      const tx: Tx = {
        async get(ref) {
          const r = await transport.call({ op: 'get', col: ref.col, id: ref.id });
          seen.set(ref.path, { ref, rev: r.doc ? r.doc.rev : 0 });
          return mkSnap(ref, r.doc);
        },
        set(ref, data, opts) { writes.push({ type: 'set', col: ref.col, id: ref.id, data, merge: !!opts?.merge }); return tx; },
        update(ref, data) { writes.push({ type: 'update', col: ref.col, id: ref.id, data }); return tx; },
        delete(ref) { writes.push({ type: 'delete', col: ref.col, id: ref.id }); return tx; },
      };
      const result = await fn(tx);
      // 只對「有讀過」的文件檢查版本
      const checked = new Set<string>();
      for (const w of writes) {
        const p = `${w.col}/${w.id}`;
        const s = seen.get(p);
        if (s && !checked.has(p)) { w.expectRev = s.rev; checked.add(p); }
      }
      try {
        const r = await transport.call({ op: 'commit', writes });
        remember(r.revs);
        return result;
      } catch (e) {
        if (e instanceof DbError && e.code === 'conflict') continue;
        throw e;
      }
    }
    throw new DbError('aborted', '交易衝突次數過多，請稍後再試');
  }

  const sentinel = (__op: string, extra: Record<string, unknown> = {}) => ({ __op, ...extra });
  const arrayUnion = (...values: unknown[]) => sentinel('arrayUnion', { values });
  const arrayRemove = (...values: unknown[]) => sentinel('arrayRemove', { values });
  const increment = (n: number) => sentinel('increment', { n });
  const serverTimestamp = () => sentinel('serverTimestamp');
  const deleteField = () => sentinel('deleteField');

  return {
    db, doc, collection, where, query, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
    onSnapshot, runTransaction, arrayUnion, arrayRemove, increment, serverTimestamp, deleteField,
  };
}
