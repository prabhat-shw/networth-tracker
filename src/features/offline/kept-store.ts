/**
 * IndexedDB home of the device copy (ADR-0132): the server's last answers about who is signed in,
 * their vault and their household key, so the app can unlock with the server off. Every entry is
 * already ciphertext, ids or the email; keys are `session` and `<userId>:<kind>`.
 */

const DB = "nwt-kept";
const STORE = "kept";

export interface KeptStore {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  /** Every entry of one user. */
  clearUser(userId: string): Promise<void>;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function run<T>(
  mode: IDBTransactionMode,
  op: (store: IDBObjectStore) => IDBRequest,
): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = op(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req.result as T);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

export const keptStore: KeptStore = {
  get: (key) => run("readonly", (s) => s.get(key)),
  async set(key, value) {
    await run("readwrite", (s) => s.put(value, key));
  },
  async delete(key) {
    await run("readwrite", (s) => s.delete(key));
  },
  async clearUser(userId) {
    await run("readwrite", (s) =>
      s.delete(IDBKeyRange.bound(`${userId}:`, `${userId}:\uffff`)),
    );
  },
};

/** An in-memory store, for tests. */
export function memoryKeptStore(): KeptStore & {
  entries: Map<string, unknown>;
} {
  const entries = new Map<string, unknown>();
  return {
    entries,
    get: async (key) => entries.get(key),
    set: async (key, value) => {
      entries.set(key, value);
    },
    delete: async (key) => {
      entries.delete(key);
    },
    clearUser: async (userId) => {
      for (const key of [...entries.keys()])
        if (key.startsWith(`${userId}:`)) entries.delete(key);
    },
  };
}
