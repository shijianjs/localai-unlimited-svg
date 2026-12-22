// IndexedDB-backed archive of finished SVG generations.
//
// History is deliberately separate from the transient workspace: each record
// is one finished attempt (input thumbnail + SVG + params + usage), so a page
// refresh restores the archive without putting images back into the workspace
// where "batch generate" would regenerate them.
//
// Old workspace-shaped rows (with an `attempts` array) are migrated into flat
// attempt records on load, so results saved by earlier versions survive.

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

export async function loadHistory() {
  const db = await openDb()
  if (!db) return []
  const rows = await tx(db, 'readonly', (store) => store.getAll())
  if (!Array.isArray(rows)) return []
  const records = []
  let migrated = false
  for (const row of rows) {
    if (!row || !row.id) continue
    if (row.recordType === 'attempt') {
      records.push(row)
    } else if (Array.isArray(row.attempts)) {
      migrated = true
      const inputMeta = row.prepared
        ? `输入 ${row.prepared.width}×${row.prepared.height}（原图 ${row.prepared.sourceWidth}×${row.prepared.sourceHeight}）`
        : ''
      for (const a of row.attempts) {
        if (!a || (!a.svg && !a.content)) continue
        records.push({
          recordType: 'attempt',
          id: a.id || `${row.id}-${a.seq || 0}`,
          at: a.at || row.createdAt || Date.now(),
          name: row.name || 'image',
          seq: a.seq || 1,
          thumb: row.thumb || '',
          file: row.file || null,
          prepared: row.prepared || null,
          inputMeta,
          svg: a.svg || '',
          content: a.content || '',
          model: a.model || '',
          params: a.params || {},
          usage: a.usage || null,
          elapsedMs: a.elapsedMs || 0,
        })
      }
    }
  }
  if (migrated) {
    await tx(db, 'readwrite', (store) => {
      store.clear()
      for (const r of records) store.put(r)
    })
  }
  return records.sort((a, b) => (b.at || 0) - (a.at || 0))
}

export async function saveRecord(record) {
  const db = await openDb()
  if (!db) return false
  const ok = await tx(db, 'readwrite', (store) => store.put({ ...record, recordType: 'attempt' }))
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
