// 藍圖節點內容（卡片上直接展開看細節用）。
// 用 POST 是因為要帶一整串 id；語意上是唯讀查詢。
import { NextResponse } from 'next/server';
import { verifyRequestUser } from '@/lib/verifyAuth';
import { callBlueprint, BlueprintUnavailable, type BlueprintNodeDetail } from '@/lib/blueprintServer';

export async function POST(req: Request) {
  const actor = await verifyRequestUser(req);
  if (!actor) {
    return NextResponse.json({ error: '請先登入。' }, { status: 401 });
  }
  let ids: unknown;
  try {
    ids = (await req.json())?.ids;
  } catch {
    return NextResponse.json({ error: '請求格式不正確。' }, { status: 400 });
  }
  if (!Array.isArray(ids) || ids.some(v => typeof v !== 'string')) {
    return NextResponse.json({ error: 'ids 必須是字串陣列。' }, { status: 400 });
  }
  if (ids.length === 0) {
    return NextResponse.json({ nodes: [], missing: [] });
  }
  try {
    const data = await callBlueprint<{ nodes: BlueprintNodeDetail[]; missing: string[] }>('/nodes', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids }),
    });
    return NextResponse.json(data);
  } catch (err) {
    if (err instanceof BlueprintUnavailable) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error('[blueprint/nodes]', err);
    return NextResponse.json({ error: '讀取系統藍圖內容失敗。' }, { status: 500 });
  }
}
