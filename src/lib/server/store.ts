// 本地資料庫（SQLite，Node 內建 node:sqlite，不需另外安裝任何套件）。
// 取代原本的 Google Firestore：文件以 JSON 存放，語意盡量對齊 Firestore。
// 資料檔位置：環境變數 DATA_DIR（預設 ./data/scrum.db）。

import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Db = any;
const nodeRequire = createRequire(import.meta.url);

export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), 'data'));

const g = globalThis as unknown as { __scrumDb?: Db };

export function getDb(): Db {
  if (g.__scrumDb) return g.__scrumDb;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const { DatabaseSync } = nodeRequire('node:sqlite');
  const db = new DatabaseSync(path.join(DATA_DIR, 'scrum.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS docs (
      col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1,
      PRIMARY KEY (col, id)
    );
    CREATE TABLE IF NOT EXISTS accounts (
      uid TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '',
      salt TEXT NOT NULL, hash TEXT NOT NULL, created_at INTEGER NOT NULL
    );
  `);
  g.__scrumDb = db;
  return db;
}

// ── 帳號 ────────────────────────────────────────────────────────────────

export interface Account { uid: string; email: string; name: string }

function hashPw(pw: string, salt: string) {
  return crypto.scryptSync(pw, salt, 32).toString('hex');
}

export function createAccount(email: string, password: string, name: string, uid?: string): Account {
  const db = getDb();
  const e = email.trim().toLowerCase();
  const salt = crypto.randomBytes(16).toString('hex');
  const id = uid || crypto.randomBytes(14).toString('hex');
  db.prepare('INSERT INTO accounts (uid,email,name,salt,hash,created_at) VALUES (?,?,?,?,?,?)')
    .run(id, e, name || e.split('@')[0], salt, hashPw(password, salt), Date.now());
  return { uid: id, email: e, name: name || e.split('@')[0] };
}

export function verifyAccount(email: string, password: string): Account | null {
  const row = getDb().prepare('SELECT * FROM accounts WHERE email=?').get(email.trim().toLowerCase());
  if (!row) return null;
  const a = Buffer.from(hashPw(password, row.salt), 'hex');
  const b = Buffer.from(row.hash, 'hex');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return { uid: row.uid, email: row.email, name: row.name };
}

export function getAccount(uid: string): Account | null {
  const row = getDb().prepare('SELECT uid,email,name FROM accounts WHERE uid=?').get(uid);
  return row ? { uid: row.uid, email: row.email, name: row.name } : null;
}

export function accountCount(): number {
  return getDb().prepare('SELECT COUNT(*) AS n FROM accounts').get().n;
}

// ── 文件 ────────────────────────────────────────────────────────────────

type Json = Record<string, unknown>;
interface Sentinel { __op: string; values?: unknown[]; n?: number }
const isSentinel = (v: unknown): v is Sentinel =>
  !!v && typeof v === 'object' && typeof (v as Sentinel).__op === 'string';
const isObj = (v: unknown): v is Json => !!v && typeof v === 'object' && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function resolve(cur: unknown, v: unknown): unknown {
  if (isSentinel(v)) {
    switch (v.__op) {
      case 'arrayUnion': {
        const arr = Array.isArray(cur) ? [...cur] : [];
        for (const x of v.values || []) if (!arr.some(y => same(x, y))) arr.push(x);
        return arr;
      }
      case 'arrayRemove':
        return (Array.isArray(cur) ? cur : []).filter(y => !(v.values || []).some(x => same(x, y)));
      case 'increment': return (typeof cur === 'number' ? cur : 0) + (v.n || 0);
      case 'serverTimestamp': return Date.now();
      case 'deleteField': return undefined;
    }
  }
  return v;
}

function applyValue(target: Json, key: string, v: unknown) {
  const r = resolve(target[key], v);
  if (r === undefined) delete target[key]; else target[key] = r;
}

/** setDoc(..., {merge:true})：逐層合併物件，陣列與其他值整個取代。 */
function deepMerge(base: Json, patch: Json): Json {
  const out: Json = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    if (isObj(v) && !isSentinel(v)) out[k] = deepMerge(isObj(out[k]) ? (out[k] as Json) : {}, v);
    else applyValue(out, k, v);
  }
  return out;
}

/** updateDoc：含「.」的鍵視為巢狀路徑。 */
function applyUpdate(base: Json, patch: Json): Json {
  const out: Json = JSON.parse(JSON.stringify(base));
  for (const [k, v] of Object.entries(patch)) {
    const parts = k.split('.');
    let node = out;
    for (let i = 0; i < parts.length - 1; i++) {
      if (!isObj(node[parts[i]])) node[parts[i]] = {};
      node = node[parts[i]] as Json;
    }
    applyValue(node, parts[parts.length - 1], v);
  }
  return out;
}

/** 寫入前把資料裡殘留的 sentinel 解成實際值（新文件用）。 */
function plain(v: unknown): unknown {
  if (isSentinel(v)) return resolve(undefined, v);
  if (Array.isArray(v)) return v.map(plain);
  if (isObj(v)) {
    const o: Json = {};
    for (const [k, x] of Object.entries(v)) { const r = plain(x); if (r !== undefined) o[k] = r; }
    return o;
  }
  return v;
}

export interface StoredDoc { id: string; data: Json; rev: number }

export function getDocument(col: string, id: string): StoredDoc | null {
  const row = getDb().prepare('SELECT data, rev FROM docs WHERE col=? AND id=?').get(col, id);
  return row ? { id, data: JSON.parse(row.data), rev: row.rev } : null;
}

type Where = [string, string, unknown];

function getPath(d: Json, p: string): unknown {
  return p.split('.').reduce<unknown>((o, k) => (isObj(o) ? o[k] : undefined), d);
}

function matches(d: Json, [field, op, val]: Where): boolean {
  const v = field === '__name__' ? undefined : getPath(d, field);
  switch (op) {
    case '==': return same(v, val);
    case '!=': return !same(v, val);
    case 'array-contains': return Array.isArray(v) && v.some(x => same(x, val));
    case 'in': return Array.isArray(val) && val.some(x => same(x, v));
    case '<': return (v as number) < (val as number);
    case '<=': return (v as number) <= (val as number);
    case '>': return (v as number) > (val as number);
    case '>=': return (v as number) >= (val as number);
    default: return false;
  }
}

export function listDocuments(col: string, where: Where[] = []): StoredDoc[] {
  const rows = getDb().prepare('SELECT id, data, rev FROM docs WHERE col=?').all(col);
  return rows
    .map((r: { id: string; data: string; rev: number }) => ({ id: r.id, data: JSON.parse(r.data) as Json, rev: r.rev }))
    .filter((d: StoredDoc) => where.every(w => matches(d.data, w)));
}

export interface WriteOp {
  type: 'set' | 'update' | 'delete';
  col: string; id: string; data?: Json; merge?: boolean; expectRev?: number;
}

export class ConflictError extends Error {}
export class NotFoundError extends Error {}

/** 單筆或多筆寫入，整批在一個 transaction 內；expectRev 不符就整批回滾（給 runTransaction 用）。 */
export function commit(writes: WriteOp[]): Record<string, number> {
  const db = getDb();
  const revs: Record<string, number> = {};
  db.exec('BEGIN IMMEDIATE');
  try {
    for (const w of writes) {
      const cur = getDocument(w.col, w.id);
      if (w.expectRev !== undefined && (cur?.rev ?? 0) !== w.expectRev) throw new ConflictError();
      if (w.type === 'delete') {
        db.prepare('DELETE FROM docs WHERE col=? AND id=?').run(w.col, w.id);
        continue;
      }
      let next: Json;
      if (w.type === 'update') {
        if (!cur) throw new NotFoundError(`${w.col}/${w.id} 不存在`);
        next = applyUpdate(cur.data, w.data || {});
      } else if (w.merge && cur) {
        next = deepMerge(cur.data, w.data || {});
      } else {
        next = plain(w.data || {}) as Json;
      }
      const rev = (cur?.rev ?? 0) + 1;
      db.prepare('INSERT INTO docs (col,id,data,rev) VALUES (?,?,?,?) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data, rev=excluded.rev')
        .run(w.col, w.id, JSON.stringify(next), rev);
      revs[`${w.col}/${w.id}`] = rev;
    }
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return revs;
}
