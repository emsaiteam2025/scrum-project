import { NextResponse } from 'next/server';
import { createAccount } from '@/lib/server/store';
import { signSession, cookieHeader } from '@/lib/server/session';

export async function POST(req: Request) {
  const { email, password, name } = await req.json().catch(() => ({}));
  if (typeof email !== 'string' || !/^\S+@\S+$/.test(email.trim())) {
    return NextResponse.json({ error: '請輸入有效的 Email' }, { status: 400 });
  }
  if (typeof password !== 'string' || password.length < 6) {
    return NextResponse.json({ error: '密碼至少 6 個字元' }, { status: 400 });
  }
  try {
    const acc = createAccount(email, password, typeof name === 'string' ? name.trim() : '');
    const token = await signSession(acc);
    return NextResponse.json({ user: acc, token }, { headers: { 'Set-Cookie': cookieHeader(token) } });
  } catch {
    return NextResponse.json({ error: '這個 Email 已經註冊過了' }, { status: 409 });
  }
}
