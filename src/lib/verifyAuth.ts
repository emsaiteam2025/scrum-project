// 伺服器端驗證登入身分（本地帳號系統，session cookie 或 Authorization: Bearer）。

import { sessionFromRequest } from '@/lib/server/session';

export interface VerifiedUser {
  uid: string;
  email: string;
}

/** 通過回傳 { uid, email }，否則回傳 null（呼叫端一律當成 401）。 */
export async function verifyRequestUser(req: Request): Promise<VerifiedUser | null> {
  const a = await sessionFromRequest(req);
  return a ? { uid: a.uid, email: a.email } : null;
}
