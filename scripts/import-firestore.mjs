// 把 Firestore REST 匯出檔（sprints.json / lineSchedule.json）匯入本地 SQLite。
// 用法：node scripts/import-firestore.mjs <匯出資料夾> [uid=email:密碼:名稱 ...]
//   例：node scripts/import-firestore.mjs ../scrum-package/data/firestore tZV9...=boss@corp.com:Pass1234:貢丸
// 為每個舊的 ownerId / collaborator uid 建立本地帳號（未指定者用占位 Email，之後可用同一個 uid 重新指定）。
// 注意：需先執行過一次網站讓 ./data/scrum.db 建立，或直接執行本腳本（會自動建立）。

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DatabaseSync } from 'node:sqlite';

const [dir, ...maps] = process.argv.slice(2);
if (!dir) { console.error('用法：node scripts/import-firestore.mjs <匯出資料夾> [uid=email:密碼:名稱 ...]'); process.exit(1); }

const dataDir = path.resolve(process.env.DATA_DIR || 'data');
fs.mkdirSync(dataDir, { recursive: true });
const db = new DatabaseSync(path.join(dataDir, 'scrum.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  CREATE TABLE IF NOT EXISTS docs (col TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1, PRIMARY KEY (col,id));
  CREATE TABLE IF NOT EXISTS accounts (uid TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL DEFAULT '', salt TEXT NOT NULL, hash TEXT NOT NULL, created_at INTEGER NOT NULL);
`);

const un = v => {
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return Date.parse(v.timestampValue);
  if ('mapValue' in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, un(x)]));
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(un);
  return null;
};

const upsert = db.prepare('INSERT INTO docs (col,id,data,rev) VALUES (?,?,?,1) ON CONFLICT(col,id) DO UPDATE SET data=excluded.data, rev=rev+1');
const uids = new Set();
const emailVotes = new Map(); // ownerId → { email → 次數 }，用編輯紀錄推測舊帳號 Email
for (const col of ['sprints', 'lineSchedule']) {
  const f = path.join(dir, col + '.json');
  if (!fs.existsSync(f)) continue;
  const docs = JSON.parse(fs.readFileSync(f, 'utf8'));
  for (const d of docs) {
    const id = d.name.split('/').pop();
    const data = Object.fromEntries(Object.entries(d.fields || {}).map(([k, v]) => [k, un(v)]));
    if (col === 'sprints') {
      if (data.ownerId) {
        uids.add(data.ownerId);
        const v = emailVotes.get(data.ownerId) || {};
        for (const h of data.editHistory || []) if (h?.email) v[h.email.toLowerCase()] = (v[h.email.toLowerCase()] || 0) + 1;
        emailVotes.set(data.ownerId, v);
      }
      for (const c of data.collaborators || []) if (typeof c === 'string') uids.add(c);
    }
    upsert.run(col, id, JSON.stringify(data));
  }
  console.log(`${col}: ${docs.length} 筆`);
}

const hash = (pw, salt) => crypto.scryptSync(pw, salt, 32).toString('hex');
const mapping = new Map(maps.map(m => { const [uid, rest] = m.split('='); const [email, pw, name] = rest.split(':'); return [uid, { email, pw, name }]; }));
const ins = db.prepare('INSERT INTO accounts (uid,email,name,salt,hash,created_at) VALUES (?,?,?,?,?,?) ON CONFLICT(uid) DO UPDATE SET email=excluded.email,name=excluded.name,salt=excluded.salt,hash=excluded.hash');
for (const uid of uids) {
  const guess = Object.entries(emailVotes.get(uid) || {}).sort((a, b) => b[1] - a[1])[0]?.[0];
  const m = mapping.get(uid) || (guess ? { email: guess, pw: 'ChangeMe123', name: guess.split('@')[0] } : { email: `old-${uid.slice(0, 8).toLowerCase()}@local.invalid`, pw: crypto.randomBytes(9).toString('base64url'), name: `舊帳號 ${uid.slice(0, 6)}` });
  const salt = crypto.randomBytes(16).toString('hex');
  ins.run(uid, m.email.toLowerCase(), m.name || m.email, salt, hash(m.pw, salt), Date.now());
  console.log(`帳號 ${uid} → ${m.email}${mapping.has(uid) ? '' : `  密碼：${m.pw}（占位帳號，請用 uid=email:密碼:名稱 參數重新指定）`}`);
}
console.log('完成：', path.join(dataDir, 'scrum.db'));
