import { NextResponse } from 'next/server';
import { cookieHeader } from '@/lib/server/session';

export async function POST() {
  return NextResponse.json({ ok: true }, { headers: { 'Set-Cookie': cookieHeader(null) } });
}
