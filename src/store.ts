/** Persistência local (IndexedDB): registro de listas + log de alterações assinadas. */

export interface ListMeta {
  listId: string
  token: string
  title: string
  total: number
  done: number
  updatedAt: number
}

export interface Entry {
  listId: string
  id: string
  u: Uint8Array // update Yjs
  s: Uint8Array // assinatura
}

const DB = 'lista'
let dbp: Promise<IDBDatabase> | null = null

function db(): Promise<IDBDatabase> {
  return (dbp ??= new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => {
      const d = req.result
      d.createObjectStore('lists', { keyPath: 'listId' })
      const e = d.createObjectStore('entries', { keyPath: ['listId', 'id'] })
      e.createIndex('byList', 'listId')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
}

function run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const tx = d.transaction(store, mode)
        const req = fn(tx.objectStore(store))
        tx.oncomplete = () => resolve(req ? req.result : (undefined as T))
        tx.onerror = () => reject(tx.error)
      }),
  )
}

export const getLists = () => run<ListMeta[]>('lists', 'readonly', (s) => s.getAll())
export const getList = (id: string) => run<ListMeta | undefined>('lists', 'readonly', (s) => s.get(id))
/** Notifica telas interessadas (ex.: Home) quando o registro de listas muda. */
export const LISTS_CHANGED = 'lista:lists-changed'
const notify = () => typeof window !== 'undefined' && window.dispatchEvent(new Event(LISTS_CHANGED))

export const putList = (m: ListMeta) => run('lists', 'readwrite', (s) => void s.put(m)).then(notify)

export async function deleteList(listId: string): Promise<void> {
  await run('lists', 'readwrite', (s) => void s.delete(listId))
  await run('entries', 'readwrite', (s) => void s.delete(IDBKeyRange.bound([listId, ''], [listId, '\uffff'])))
  notify()
}

export const getEntries = (listId: string) =>
  run<Entry[]>('entries', 'readonly', (s) => s.index('byList').getAll(listId))

export function putEntries(entries: Entry[]): Promise<void> {
  if (!entries.length) return Promise.resolve()
  return run('entries', 'readwrite', (s) => {
    for (const e of entries) s.put(e)
  })
}
