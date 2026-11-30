// 瀏覽器端資料層：透過 /api/db 存取本地資料庫。
// 介面與 firebase/firestore 相容，頁面只需把 import 來源換成 '@/lib/localdb'。

import { makeApi, DbError, type Transport } from './localdb-core';

export type { DocSnap } from './localdb-core';

const transport: Transport = {
  async call(body) {
    // 伺服器端渲染階段不應讀資料；真的需要時請用 @/lib/server/localdb-direct
    const res = await fetch('/api/db', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify(body),
    });
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new DbError(j.error || `http-${res.status}`, j.message);
    return j;
  },
};

const api = makeApi(transport);

export const {
  db, doc, collection, where, query, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  onSnapshot, runTransaction, arrayUnion, arrayRemove, increment, serverTimestamp, deleteField,
} = api;
