// 本地版：不再使用 Firebase。這個檔名保留是為了讓既有的 import 不用全改。
//   - db   ：本地資料庫（SQLite，經由 /api/db）
//   - auth ：本地帳號系統（email + 密碼，session cookie）

import { db } from './localdb';

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
  getIdToken: () => Promise<string>;
}

type Listener = (u: AuthUser | null) => void;

const listeners = new Set<Listener>();
let token = '';

const auth: { currentUser: AuthUser | null; ready: boolean } = { currentUser: null, ready: false };

function toUser(u: { uid: string; email: string; name?: string }): AuthUser {
  return { uid: u.uid, email: u.email, displayName: u.name || '', getIdToken: async () => token };
}

function setUser(u: AuthUser | null) {
  auth.currentUser = u;
  auth.ready = true;
  listeners.forEach(l => l(u));
}

export function onAuthStateChanged(cb: Listener): () => void {
  listeners.add(cb);
  if (auth.ready) cb(auth.currentUser);
  else if (listeners.size === 1 || !pending) refresh();
  return () => { listeners.delete(cb); };
}

let pending: Promise<void> | null = null;
function refresh() {
  if (pending) return pending;
  pending = fetch('/api/auth/me', { credentials: 'same-origin' })
    .then(r => r.json())
    .then(j => { token = j.token || ''; setUser(j.user ? toUser(j.user) : null); })
    .catch(() => setUser(null))
    .finally(() => { pending = null; });
  return pending;
}

async function post(path: string, body: unknown) {
  const res = await fetch(path, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    credentials: 'same-origin', body: JSON.stringify(body),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(j.error || '操作失敗');
  token = j.token || token;
  setUser(toUser(j.user));
}

export const signIn = (email: string, password: string) => post('/api/auth/login', { email, password });
export const register = (email: string, password: string, name: string) =>
  post('/api/auth/register', { email, password, name });
export async function signOut() {
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
  token = '';
  setUser(null);
}

export { db, auth };
