// 登入工作階段：HS256 JWT 放在 httpOnly cookie。
// 簽章金鑰優先用環境變數 AUTH_SECRET，否則在資料目錄自動產生並保存。

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { SignJWT, jwtVerify } from 'jose';
import { DATA_DIR, getAccount, type Account } from './store';

export const COOKIE = 'scrum_session';
const MAX_AGE = 60 * 60 * 24 * 30;

let secret: Uint8Array | null = null;
function getSecret(): Uint8Array {
  if (secret) return secret;
  let s = process.env.AUTH_SECRET || '';
  if (!s) {
    const f = path.join(DATA_DIR, '.auth-secret');
    fs.mkdirSync(DATA_DIR, { recursive: true });
    if (!fs.existsSync(f)) fs.writeFileSync(f, crypto.randomBytes(32).toString('hex'), { mode: 0o600 });
    s = fs.readFileSync(f, 'utf8').trim();
  }
  secret = new TextEncoder().encode(s);
  return secret;
}

/** 伺服器內部呼叫（line-cron / line-webhook 讀寫資料庫）用的金鑰。 */
export function internalKey(): string {
  return crypto.createHash('sha256').update('internal:' + Buffer.from(getSecret()).toString('hex')).digest('hex');
}

export async function signSession(a: Account): Promise<string> {
  return new SignJWT({ email: a.email, name: a.name })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(a.uid)
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(getSecret());
}

export function cookieHeader(token: string | null): string {
  const base = `${COOKIE}=${token ?? ''}; Path=/; HttpOnly; SameSite=Lax`;
  return token ? `${base}; Max-Age=${MAX_AGE}` : `${base}; Max-Age=0`;
}

function readToken(req: Request): string {
  const h = req.headers.get('authorization') || '';
  if (h.startsWith('Bearer ')) return h.slice(7).trim();
  const m = (req.headers.get('cookie') || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? m[1] : '';
}

export async function sessionFromRequest(req: Request): Promise<Account | null> {
  const token = readToken(req);
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getSecret());
    const uid = typeof payload.sub === 'string' ? payload.sub : '';
    if (!uid) return null;
    return getAccount(uid);
  } catch {
    return null;
  }
}
