import { NextResponse } from 'next/server';
import { verifyAccount } from '@/lib/server/store';
import { signSession, cookieHeader } from '@/lib/server/session';

export async function POST(req: Request) {
  const { email, password } = await req.json().catch(() => ({}));
  const acc = typeof email === 'string' && typeof password === 'string' ? verifyAccount(email, password) : null;
  if (!acc) return NextResponse.json({ error: '帳號或密碼錯誤' }, { status: 401 });
  const token = await signSession(acc);
  return NextResponse.json({ user: acc, token }, { headers: { 'Set-Cookie': cookieHeader(token) } });
}
