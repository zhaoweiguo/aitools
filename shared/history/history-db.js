import { sortHistoryRecords } from "./history-utils.js";

const DEFAULT_DB_NAME = "aitools-history";
const STORE_NAME = "records";
const DB_VERSION = 1;

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("IndexedDB request failed"));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error("IndexedDB transaction failed"));
    transaction.onabort = () => reject(transaction.error || new Error("IndexedDB transaction aborted"));
  });
}

function isQuotaError(error) {
  return (
    error?.name === "QuotaExceededError" ||
    error?.code === 22 ||
    /quota/i.test(String(error?.message || ""))
  );
}

export function createHistoryStore(options = {}) {
  const indexedDBFactory = options.indexedDBFactory ?? globalThis.indexedDB;
  const dbName = options.dbName ?? DEFAULT_DB_NAME;
  const maxRecords = options.maxRecords ?? 30;
  let databasePromise = null;

  function openDatabase() {
    if (!indexedDBFactory) {
      return Promise.reject(new Error("当前浏览器不支持 IndexedDB。"));
    }
    if (databasePromise) return databasePromise;
    let blocked = false;
    databasePromise = new Promise((resolve, reject) => {
      const request = indexedDBFactory.open(dbName, DB_VERSION);
      request.onupgradeneeded = () => {
        const database = request.result;
        if (!database.objectStoreNames.contains(STORE_NAME)) {
          const store = database.createObjectStore(STORE_NAME, { keyPath: "id" });
          store.createIndex("toolId", "toolId", { unique: false });
          store.createIndex("updatedAt", "updatedAt", { unique: false });
        }
      };
      request.onsuccess = () => {
        const database = request.result;
        if (blocked) {
          database.close();
          return;
        }
        database.onversionchange = () => {
          databasePromise = null;
          database.close();
        };
        database.onclose = () => {
          databasePromise = null;
        };
        resolve(database);
      };
      request.onerror = () => {
        databasePromise = null;
        reject(request.error || new Error("无法打开历史记录数据库。"));
      };
      request.onblocked = () => {
        blocked = true;
        databasePromise = null;
        reject(new Error("历史记录数据库被其他页面阻塞。"));
      };
    });
    return databasePromise;
  }

  async function list(toolId) {
    const database = await openDatabase();
    const transaction = database.transaction(STORE_NAME, "readonly");
    const request = transaction.objectStore(STORE_NAME).index("toolId").getAll(toolId);
    const records = await requestResult(request);
    await transactionDone(transaction);
    return sortHistoryRecords(records);
  }

  async function remove(id) {
    const database = await openDatabase();
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);
    await transactionDone(transaction);
  }

  async function removeMany(ids) {
    if (!ids.length) return;
    const database = await openDatabase();
    const transaction = database.transaction(STORE_NAME, "readwrite");
    const store = transaction.objectStore(STORE_NAME);
    ids.forEach((id) => store.delete(id));
    await transactionDone(transaction);
  }

  async function trim(toolId, limit = maxRecords) {
    const records = await list(toolId);
    if (records.length > limit) {
      await removeMany(records.slice(limit).map((record) => record.id));
    }
  }

  async function put(record) {
    const database = await openDatabase();
    const transaction = database.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put(record);
    await transactionDone(transaction);
  }

  async function save(record) {
    try {
      await put(record);
    } catch (error) {
      if (!isQuotaError(error)) throw error;
      const existing = await list(record.toolId);
      const removeCount = Math.max(5, Math.ceil(maxRecords / 3));
      await removeMany(existing.slice(-removeCount).map((item) => item.id));
      await put(record);
    }
    await trim(record.toolId);
    return record;
  }

  async function clearTool(toolId) {
    const records = await list(toolId);
    await removeMany(records.map((record) => record.id));
  }

  function close() {
    if (!databasePromise) return Promise.resolve();
    return databasePromise.then((database) => database.close());
  }

  return {
    list,
    save,
    remove,
    clearTool,
    close,
  };
}

export const toolHistoryStore = createHistoryStore();
