import { NextResponse } from 'next/server';
import { sessionFromRequest, signSession } from '@/lib/server/session';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const acc = await sessionFromRequest(req);
  if (!acc) return NextResponse.json({ user: null });
  return NextResponse.json({ user: acc, token: await signSession(acc) });
}
