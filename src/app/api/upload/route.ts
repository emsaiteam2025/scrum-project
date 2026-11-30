import { NextResponse } from 'next/server';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { DATA_DIR } from '@/lib/server/store';
import { verifyRequestUser } from '@/lib/verifyAuth';

const UPLOAD_ROOT = path.join(DATA_DIR, 'uploads');

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED = new Set([
  'image/png', 'image/jpeg', 'image/gif', 'image/webp',
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/zip',
  'application/x-zip-compressed',
]);

export async function POST(req: Request) {
  // 先驗身分再做其他事：這個端點會消耗儲存空間並可刪檔，不能對未登入者開放
  const actor = await verifyRequestUser(req);
  if (!actor) {
    return NextResponse.json({ error: '請先登入後再上傳檔案。' }, { status: 401 });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: '無法解析上傳內容。' }, { status: 400 });
  }

  const file = form.get('file');
  const sprintId = String(form.get('sprintId') || 'unknown').replace(/[^A-Za-z0-9_-]/g, '_') || 'unknown';
  // 記錄上傳者一律採用驗證過的身分，不採信表單送來的值（否則可冒名）
  const uploadedBy = actor.email || actor.uid;

  if (!(file instanceof File)) {
    return NextResponse.json({ error: '請選擇要上傳的檔案。' }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: '檔案超過 10 MB 上限。' }, { status: 400 });
  }
  if (!ALLOWED.has(file.type)) {
    return NextResponse.json(
      { error: `不支援的檔案類型：${file.type || '未知'}。僅接受圖片、PDF、Office 文件與 zip。` },
      { status: 400 }
    );
  }

  try {
    const safeName = file.name.replace(/[^\w.\-一-龥]/g, '_');
    const pathname = `scrum/${sprintId}/${crypto.randomBytes(5).toString('hex')}-${safeName}`;
    const full = path.join(UPLOAD_ROOT, pathname);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, Buffer.from(await file.arrayBuffer()));
    const blob = { url: `/api/blob?p=${encodeURIComponent(pathname)}`, pathname };

    return NextResponse.json({
      id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: file.name,
      url: blob.url,
      pathname: blob.pathname,
      size: file.size,
      contentType: file.type,
      uploadedBy,
      uploadedAt: Date.now(),
    });
  } catch (err) {
    console.error('[upload] 失敗', err);
    return NextResponse.json({ error: '上傳失敗，請稍後再試。' }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const actor = await verifyRequestUser(req);
  if (!actor) {
    return NextResponse.json({ error: '請先登入後再刪除檔案。' }, { status: 401 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: '無法解析刪除請求內容。' }, { status: 400 });
  }

  // private store 一律用 pathname 識別（url 對外不可直接存取，也不該當識別碼）
  const pathname = (body as { pathname?: unknown } | null)?.pathname;
  if (!pathname || typeof pathname !== 'string') {
    return NextResponse.json({ error: '缺少要刪除的檔案路徑。' }, { status: 400 });
  }

  try {
    const full = path.resolve(UPLOAD_ROOT, pathname);
    if (!full.startsWith(UPLOAD_ROOT + path.sep)) {
      return NextResponse.json({ error: '檔案路徑不正確。' }, { status: 400 });
    }
    fs.rmSync(full, { force: true });
    return NextResponse.json({ ok: true });
  } catch (err) {
    console.error('[upload] 刪除失敗', err);
    return NextResponse.json({ error: '刪除失敗，請稍後再試。' }, { status: 500 });
  }
}
