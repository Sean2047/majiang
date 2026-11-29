// app/idbStore.ts —— KvStore 的 IndexedDB 实现（TASK-042 §1.4）：浏览器专用，Node 测试不覆盖（smoke:web 第④路覆盖）
//
// 库 majiang · 对象仓库 save · 键 current（save.ts SAVE_KEY）与 portraits（portraitStore.ts，TASK-100：同一仓库另设键，库版本不升，☑-1 ①）。值以结构化克隆存入（INV-D10）。
// IndexedDB 不可用（隐私模式 / 被禁 / 无 indexedDB 全局）时每个操作都拒绝；save.ts 的 try/catch 兜住，游戏按无存档运行（EV-7.3）。
// 同一库上的 readwrite 事务按创建顺序执行：写入不等待、连续多次也不会乱序。
// batch（TASK-106 §1.1）：全部请求在同一个 readwrite 事务里发出，oncomplete 才算成；任一请求失败 ⇒ 事务中止、全部不生效。
import type { KvOp, KvStore } from './save.js';

const DB_NAME = 'majiang';
const STORE = 'save';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, DB_VERSION);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error ?? new Error('indexedDB.open failed'));
    r.onblocked = () => reject(new Error('indexedDB.open blocked'));
  });
}

export function idbStore(): KvStore {
  let db: Promise<IDBDatabase> | null = null;
  const run = <T>(mode: IDBTransactionMode, op: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> =>
    (db ??= openDb()).then(
      (d) =>
        new Promise<T>((resolve, reject) => {
          const tx = d.transaction(STORE, mode);
          let req: IDBRequest<T>;
          try {
            req = op(tx.objectStore(STORE));
          } catch (e) {
            // 发请求时同步抛错（如值不可结构化克隆）：已发出的请求不得提交，中止整个事务（TASK-106 batch）
            tx.abort();
            reject(e);
            return;
          }
          tx.oncomplete = () => resolve(req.result);
          tx.onerror = () => reject(tx.error ?? new Error('indexedDB transaction failed'));
          tx.onabort = () => reject(tx.error ?? new Error('indexedDB transaction aborted'));
        }),
    );
  return {
    get: (k) => run('readonly', (s) => s.get(k)),
    put: (k, v) => run('readwrite', (s) => s.put(v, k)).then(() => undefined),
    delete: (k) => run('readwrite', (s) => s.delete(k)),
    batch: (ops: readonly KvOp[]) =>
      run('readwrite', (s) => {
        let last: IDBRequest | null = null;
        for (const op of ops) last = op.t === 'put' ? s.put(op.value, op.key) : s.delete(op.key);
        return last ?? s.count();
      }).then(() => undefined),
  };
}
