// 附件讀取：檔案存在本機 DATA_DIR/uploads，驗過登入身分才串回。
// 前端不能在 <img src> 帶 header，所以由 fetch 取回後轉成 object URL
// （見 src/components/AttachmentBox.tsx）。

import fs from 'fs';
import path from 'path';
import { NextResponse } from 'next/server';
import { verifyRequestUser } from '@/lib/verifyAuth';
import { DATA_DIR } from '@/lib/server/store';

const TYPES: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  pdf: 'application/pdf', zip: 'application/zip',
};

export async function GET(req: Request) {
  const actor = await verifyRequestUser(req);
  if (!actor) {
    return NextResponse.json({ error: '請先登入後再檢視檔案。' }, { status: 401 });
  }

  const pathname = new URL(req.url).searchParams.get('p');
  if (!pathname) {
    return NextResponse.json({ error: '缺少檔案路徑。' }, { status: 400 });
  }

  const root = path.join(DATA_DIR, 'uploads');
  const full = path.resolve(root, pathname);
  if (!full.startsWith(root + path.sep)) {
    return NextResponse.json({ error: '檔案路徑不正確。' }, { status: 400 });
  }
  if (!fs.existsSync(full)) {
    return NextResponse.json({ error: '找不到這個檔案。' }, { status: 404 });
  }

  const ext = path.extname(full).slice(1).toLowerCase();
  return new Response(fs.readFileSync(full), {
    headers: {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Cache-Control': 'private, max-age=300',
    },
  });
}
