// 資料庫存取端點（取代瀏覽器直連 Firestore）。
// 權限規則沿用原 firestore.rules：登入者可讀寫全部；
// lineUsers 任何人可寫、lineSchedule 與 sprints 任何人可讀。

import { NextResponse } from 'next/server';
import { sessionFromRequest, internalKey } from '@/lib/server/session';
import { commit, getDocument, listDocuments, ConflictError, NotFoundError, type WriteOp } from '@/lib/server/store';

export const dynamic = 'force-dynamic';

const PUBLIC_READ = new Set(['sprints', 'lineSchedule']);
const PUBLIC_WRITE = new Set(['lineUsers']);

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return NextResponse.json({ error: 'bad json' }, { status: 400 }); }

  const internal = req.headers.get('x-internal-key') === internalKey();
  const authed = internal || !!(await sessionFromRequest(req));
  const op = String(body.op);

  const canRead = (col: string) => authed || PUBLIC_READ.has(col);
  const canWrite = (col: string) => authed || PUBLIC_WRITE.has(col);
  const denied = () => NextResponse.json({ error: 'permission-denied' }, { status: authed ? 403 : 401 });

  try {
    if (op === 'get') {
      const col = String(body.col);
      if (!canRead(col)) return denied();
      const d = getDocument(col, String(body.id));
      return NextResponse.json({ doc: d });
    }
    if (op === 'list') {
      const col = String(body.col);
      if (!canRead(col)) return denied();
      return NextResponse.json({ docs: listDocuments(col, (body.where as never) || []) });
    }
    if (op === 'commit') {
      const writes = (body.writes as WriteOp[]) || [];
      if (!writes.every(w => canWrite(w.col))) return denied();
      return NextResponse.json({ revs: commit(writes) });
    }
    return NextResponse.json({ error: 'unknown op' }, { status: 400 });
  } catch (e) {
    if (e instanceof ConflictError) return NextResponse.json({ error: 'conflict' }, { status: 409 });
    if (e instanceof NotFoundError) return NextResponse.json({ error: 'not-found', message: e.message }, { status: 404 });
    console.error('[db]', e);
    return NextResponse.json({ error: 'internal' }, { status: 500 });
  }
}
