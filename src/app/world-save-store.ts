// Fresh namespace for the seeded weather format. Do not open or overwrite earlier playtest worlds.
export const WORLD_SAVE_DATABASE = 'home-of-woods-save-v3';
const STORE = 'world';
export type SaveRecords = { primary: string | null; backup: string | null };
export interface WorldSaveStore {
  read(): Promise<SaveRecords>;
  compareAndSwap(expected: SaveRecords, next: SaveRecords): Promise<boolean>;
}

// IndexedDB clones legacy object records on every get. Compare their JSON contents,
// not object references. Only the current text format is written back.
function recordText(raw: unknown): string | null {
  if (raw == null) return null;
  return typeof raw === 'string' ? raw : JSON.stringify(raw);
}

/** This adapter owns all durable writes. One IDB transaction commits both records. */
export function createBrowserWorldSaveStore(databaseName = WORLD_SAVE_DATABASE): WorldSaveStore {
  let connection: Promise<IDBDatabase> | null = null;
  const connect = (name: string): Promise<IDBDatabase> => new Promise<IDBDatabase>((resolve, reject) => {
    let blocked = false;
    const request = indexedDB.open(name);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onerror = () => { connection = null; reject(request.error); };
    request.onblocked = () => { blocked = true; connection = null; reject(new Error('存档数据库正被其他页面占用')); };
    request.onsuccess = () => {
      const db = request.result;
      if (blocked) { db.close(); return; }
      if (db.version !== 1 || !db.objectStoreNames.contains(STORE) || db.transaction(STORE).objectStore(STORE).keyPath !== null) {
        db.close();
        // Only an observed schema mismatch warrants a fresh store. Read errors must stay errors.
        if (name === databaseName) resolve(connect(databaseName + '-fresh'));
        else reject(new Error('存档数据库结构不兼容'));
        return;
      }
      db.onversionchange = () => { db.close(); connection = null; };
      resolve(db);
    };
  });
  const open = () => connection ??= connect(databaseName).catch(error => { connection = null; throw error; });
  return {
    async read() {
      const db = await open();
      return new Promise<SaveRecords>((resolve, reject) => {
        const transaction = db.transaction(STORE, 'readonly'), store = transaction.objectStore(STORE);
        const primary = store.get('primary'), backup = store.get('backup');
        transaction.oncomplete = () => {
          try { resolve({ primary: recordText(primary.result), backup: recordText(backup.result) }); }
          catch (error) { reject(error); }
        };
        transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('存档读取失败'));
      });
    },
    async compareAndSwap(expected, next) {
      const db = await open();
      return new Promise<boolean>((resolve, reject) => {
        const transaction = db.transaction(STORE, 'readwrite', { durability: 'strict' }), store = transaction.objectStore(STORE);
        const primary = store.get('primary'), backup = store.get('backup');
        let reads = 0, changed = false;
        const ready = () => {
          if (++reads !== 2) return;
          if (recordText(primary.result) !== expected.primary || recordText(backup.result) !== expected.backup) return;
          // No asynchronous gap between the comparison and these writes.
          store.put(next.primary, 'primary'); store.put(next.backup, 'backup'); changed = true;
        };
        primary.onsuccess = backup.onsuccess = ready;
        transaction.oncomplete = () => resolve(changed);
        transaction.onabort = transaction.onerror = () => reject(transaction.error ?? new Error('存档事务失败'));
      });
    },
  };
}
