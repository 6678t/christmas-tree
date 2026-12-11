// ============================================================
// photo-db.js — 「回忆」照片的本地持久化（IndexedDB）
// 上传的图片以 Blob 形式存在浏览器里，刷新 / 下次打开自动恢复。
// 注意：数据只属于「当前浏览器 + 当前地址」，换设备、清缓存、
//      换用 localhost / 127.0.0.1 另一个地址都会看不到。
// ============================================================
const DB_NAME = "xmas-photos";
const DB_VERSION = 1;
const STORE = "photos";

const hasIDB = typeof indexedDB !== "undefined";

function openDB() {
  return new Promise((resolve, reject) => {
    if (!hasIDB) { reject(new Error("IndexedDB 不可用")); return; }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "key" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("打开 IndexedDB 失败"));
    req.onblocked = () => reject(new Error("IndexedDB 被其它标签页占用"));
  });
}

async function withStore(mode, fn) {
  const db = await openDB();
  try {
    return await new Promise((resolve, reject) => {
      const t = db.transaction(STORE, mode);
      const store = t.objectStore(STORE);
      let result;
      try {
        result = fn(store);
      } catch (e) {
        reject(e);
        return;
      }
      t.oncomplete = () => resolve(result);
      t.onerror = () => reject(t.error || new Error("IndexedDB 事务失败"));
      t.onabort = () => reject(t.error || new Error("IndexedDB 事务中断"));
    });
  } finally {
    db.close();
  }
}

export function saveStoredPhoto(rec) {
  return withStore("readwrite", (store) => store.put({
    key: rec.key,
    type: rec.type || "blob",
    blob: rec.blob,
    src: rec.src || "",
    caption: rec.caption || "",
    addedAt: Date.now(),
  }));
}

export function loadStoredPhotos() {
  return withStore("readonly", (store) => {
    const out = [];
    store.openCursor().onsuccess = (e) => {
      const cursor = e.target.result;
      if (cursor) { out.push(cursor.value); cursor.continue(); }
    };
    return out;
  });
}

export function deleteStoredPhoto(key) {
  return withStore("readwrite", (store) => store.delete(key));
}
