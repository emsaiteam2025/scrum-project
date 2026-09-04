// 藍圖節點清單（挑選器用）。節點只有幾十個，一次全給，讓前端做跨層搜尋。
import { NextResponse } from 'next/server';
import { verifyRequestUser } from '@/lib/verifyAuth';
import { callBlueprint, BlueprintUnavailable, type BlueprintNodeSummary } from '@/lib/blueprintServer';

export async function GET(req: Request) {
  const actor = await verifyRequestUser(req);
  if (!actor) {
    return NextResponse.json({ error: '請先登入。' }, { status: 401 });
  }
  try {
    const data = await callBlueprint<{ nodes: BlueprintNodeSummary[] }>('/tree');
    return NextResponse.json(data, {
      // 藍圖結構不會秒秒在變，短快取讓挑選器開第二次是瞬間的
      headers: { 'Cache-Control': 'private, max-age=60' },
    });
  } catch (err) {
    if (err instanceof BlueprintUnavailable) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    console.error('[blueprint/tree]', err);
    return NextResponse.json({ error: '讀取系統藍圖失敗。' }, { status: 500 });
  }
}
