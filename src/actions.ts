import * as Y from 'yjs'
import { createListKeys, sign } from './crypto'
import { PRESETS, addItems, initDoc, type Status } from './doc'
import { entryId } from './sync'
import { putEntries, putList } from './store'
import type { ParsedItem } from './parser'

/** Cria a lista localmente (primeira entrada já assinada) e devolve o token de editor. */
export async function createList(title: string, statuses: Status[], items: ParsedItem[], by: string): Promise<string> {
  const keys = await createListKeys()
  const doc = new Y.Doc()
  initDoc(doc, title, statuses)
  if (items.length) addItems(doc, items.map((i) => ({ text: i.text, status: i.status ?? statuses[0].id })), by)
  const u = Y.encodeStateAsUpdate(doc)
  await putEntries([{ listId: keys.listId, id: await entryId(u), u, s: await sign(keys.signKey!, u) }])
  const final = new Set(statuses.filter((s) => s.final).map((s) => s.id))
  await putList({
    listId: keys.listId,
    token: keys.editorToken!,
    title,
    total: items.length,
    done: items.filter((i) => i.status && final.has(i.status)).length,
    updatedAt: Date.now(),
  })
  doc.destroy()
  return keys.editorToken!
}

export const presetStatuses = (k: keyof typeof PRESETS): Status[] => PRESETS[k].statuses.map((s) => ({ ...s }))
