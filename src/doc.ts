/** Modelo de dados da lista sobre Yjs (CRDT: edições concorrentes mesclam sem conflito). */
import * as Y from 'yjs'

export interface Status {
  id: string
  label: string
  color: string
  /** conta como concluído (progresso, "ocultar concluídos", checkbox) */
  final: boolean
}

export interface Item {
  id: string
  text: string
  status: string
  by: string
  at: number
}

export const COLORS = ['#64748b', '#3b82f6', '#f59e0b', '#ef4444', '#22c55e', '#a855f7', '#ec4899', '#14b8a6']

export const PRESETS: Record<'simples' | 'kanban', { name: string; statuses: Status[] }> = {
  simples: {
    name: 'A fazer / Feito',
    statuses: [
      { id: 'todo', label: 'A fazer', color: '#64748b', final: false },
      { id: 'done', label: 'Feito', color: '#22c55e', final: true },
    ],
  },
  kanban: {
    name: 'A fazer / Fazendo / Atenção / Feito',
    statuses: [
      { id: 'todo', label: 'A fazer', color: '#64748b', final: false },
      { id: 'doing', label: 'Fazendo', color: '#3b82f6', final: false },
      { id: 'attention', label: 'Atenção', color: '#f59e0b', final: false },
      { id: 'done', label: 'Feito', color: '#22c55e', final: true },
    ],
  },
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4)

const meta = (doc: Y.Doc) => doc.getMap<string>('meta')
const statusArr = (doc: Y.Doc) => doc.getArray<Y.Map<unknown>>('statuses')
const itemArr = (doc: Y.Doc) => doc.getArray<Y.Map<unknown>>('items')

function toMap(obj: object): Y.Map<unknown> {
  const m = new Y.Map<unknown>()
  for (const [k, v] of Object.entries(obj)) m.set(k, v)
  return m
}

// ---------- leitura ----------
export const getTitle = (doc: Y.Doc) => meta(doc).get('title') ?? ''
export const getStatuses = (doc: Y.Doc): Status[] => statusArr(doc).toArray().map((m) => m.toJSON() as Status)
export const getItems = (doc: Y.Doc): Item[] => itemArr(doc).toArray().map((m) => m.toJSON() as Item)

// ---------- escrita ----------
export function initDoc(doc: Y.Doc, title: string, statuses: Status[]) {
  doc.transact(() => {
    meta(doc).set('title', title)
    statusArr(doc).push(statuses.map(toMap))
  })
}

export const setTitle = (doc: Y.Doc, title: string) => meta(doc).set('title', title)

export function addItems(doc: Y.Doc, items: { text: string; status: string }[], by: string) {
  const at = Date.now()
  itemArr(doc).push(items.map((i) => toMap({ id: uid(), text: i.text, status: i.status, by, at })))
}

function findItem(doc: Y.Doc, id: string): [number, Y.Map<unknown>] | null {
  const arr = itemArr(doc)
  for (let i = 0; i < arr.length; i++) if (arr.get(i).get('id') === id) return [i, arr.get(i)]
  return null
}

export function updateItem(doc: Y.Doc, id: string, patch: Partial<Pick<Item, 'text' | 'status'>>, by: string) {
  const f = findItem(doc, id)
  if (!f) return
  doc.transact(() => {
    for (const [k, v] of Object.entries(patch)) f[1].set(k, v)
    f[1].set('by', by)
    f[1].set('at', Date.now())
  })
}

export function removeItem(doc: Y.Doc, id: string) {
  const f = findItem(doc, id)
  if (f) itemArr(doc).delete(f[0], 1)
}

export function removeItemsByStatus(doc: Y.Doc, pred: (statusId: string) => boolean) {
  const arr = itemArr(doc)
  doc.transact(() => {
    for (let i = arr.length - 1; i >= 0; i--) if (pred(arr.get(i).get('status') as string)) arr.delete(i, 1)
  })
}

/**
 * Substitui o fluxo de status. Itens cujo status deixou de existir vão
 * para o primeiro status (ou para o `remap` informado).
 */
export function setStatuses(doc: Y.Doc, next: Status[], remap: Record<string, string> = {}) {
  if (!next.length) throw new Error('É preciso ao menos um status')
  const valid = new Set(next.map((s) => s.id))
  doc.transact(() => {
    const arr = statusArr(doc)
    // atualiza in-place o que existe (preserva identidade CRDT), remove e insere o resto
    for (let i = arr.length - 1; i >= 0; i--) if (!valid.has(arr.get(i).get('id') as string)) arr.delete(i, 1)
    next.forEach((s, idx) => {
      const cur = arr.toArray().findIndex((m) => m.get('id') === s.id)
      if (cur === idx) {
        const m = arr.get(idx)
        for (const [k, v] of Object.entries(s)) if (m.get(k) !== v) m.set(k, v)
      } else {
        if (cur >= 0) arr.delete(cur, 1)
        arr.insert(idx, [toMap(s)])
      }
    })
    for (const m of itemArr(doc).toArray()) {
      const st = m.get('status') as string
      if (!valid.has(st)) m.set('status', remap[st] && valid.has(remap[st]) ? remap[st] : next[0].id)
    }
  })
}

/** Exporta como texto (compatível com o importador). */
export function toText(doc: Y.Doc): string {
  const statuses = getStatuses(doc)
  const byId = new Map(statuses.map((s) => [s.id, s]))
  const two = statuses.length === 2
  const lines = getItems(doc).map((i) => {
    const s = byId.get(i.status)
    if (two || !s) return `- [${s?.final ? 'x' : ' '}] ${i.text}`
    return `- [${s.final ? 'x' : ' '}] ${i.text}${s.final || s.id === statuses[0].id ? '' : ` (${s.label})`}`
  })
  return `# ${getTitle(doc)}\n${lines.join('\n')}\n`
}
