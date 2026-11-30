// 伺服器端資料層（LINE webhook / cron 用）：不經 HTTP，直接讀寫 SQLite。
import { makeApi, DbError, type Transport } from '../localdb-core';
import { commit, getDocument, listDocuments, ConflictError, NotFoundError, type WriteOp } from './store';

const transport: Transport = {
  async call(body) {
    try {
      if (body.op === 'get') return { doc: getDocument(String(body.col), String(body.id)) };
      if (body.op === 'list') return { docs: listDocuments(String(body.col), (body.where as never) || []) };
      if (body.op === 'commit') return { revs: commit(body.writes as WriteOp[]) };
    } catch (e) {
      if (e instanceof ConflictError) throw new DbError('conflict');
      if (e instanceof NotFoundError) throw new DbError('not-found', e.message);
      throw e;
    }
    throw new DbError('unknown op');
  },
};

export const {
  db, doc, collection, where, query, getDoc, getDocs, setDoc, updateDoc, deleteDoc,
  onSnapshot, runTransaction, arrayUnion,
} = makeApi(transport);
