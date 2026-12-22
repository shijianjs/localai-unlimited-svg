// IndexedDB-backed history for the SVG workbench.
//
// Each item (original File + prepared 2048x2048 input + all attempts, including
// the full SVG text) is stored as a single record so a page refresh restores
// the exact workspace. IndexedDB is used instead of localStorage because a
// prepared PNG data URL plus several 6-10 KB SVGs per item easily exceeds the
// ~5 MB localStorage quota.
//
// If IndexedDB is unavailable (private mode / blocked storage), every function
// resolves to a harmless no-op so the workbench still works in-memory.

const DB_NAME = 'unlimited-svg-image-to-svg-history'
const DB_VERSION = 1
const STORE = 'items'

let dbPromise = null

function openDb() {
  if (dbPromise) return dbPromise
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null)
      return
    }
    let req
    try {
      req = indexedDB.open(DB_NAME, DB_VERSION)
    } catch (_e) {
      resolve(null)
      return
    }
    req.onupgradeneeded = () => {
      const db = req.result
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'id' })
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(null)
    req.onblocked = () => resolve(null)
  })
  return dbPromise
}

function tx(db, mode, fn) {
  return new Promise((resolve) => {
    let transaction
    try {
      transaction = db.transaction(STORE, mode)
    } catch (_e) {
      resolve(null)
      return
    }
    const store = transaction.objectStore(STORE)
    let result = null
    let req
    try {
      req = fn(store)
    } catch (_e) {
      resolve(null)
      return
    }
    if (req && typeof req.onsuccess !== 'undefined') {
      req.onsuccess = () => { result = req.result }
    }
    transaction.oncomplete = () => resolve(result)
    transaction.onerror = () => resolve(null)
    transaction.onabort = () => resolve(null)
  })
}

// Strip the runtime-only Blob URL; the original File is stored separately.
export function serializeItem(item) {
  return {
    id: item.id,
    name: item.name,
    size: item.size,
    createdAt: item.createdAt || Date.now(),
    file: item.file || null,
    prepared: item.prepared || null,
    attempts: item.attempts || [],
  }
}

export async function loadHistory() {
  const db = await openDb()
  if (!db) return []
  const rows = await tx(db, 'readonly', (store) => store.getAll())
  if (!Array.isArray(rows)) return []
  return rows.sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0))
}

export async function saveItem(item) {
  const db = await openDb()
  if (!db) return false
  const ok = await tx(db, 'readwrite', (store) => store.put(serializeItem(item)))
  return ok !== null
}

export async function deleteHistoryItem(id) {
  const db = await openDb()
  if (!db) return false
  const ok = await tx(db, 'readwrite', (store) => store.delete(id))
  return ok !== null
}

export async function clearHistory() {
  const db = await openDb()
  if (!db) return false
  const ok = await tx(db, 'readwrite', (store) => store.clear())
  return ok !== null
}
