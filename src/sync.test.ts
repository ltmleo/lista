import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { b64u, createListKeys, parseToken, sign } from './crypto'
import { verifyEntries } from './sync'
import { PRESETS, addItems, getItems, initDoc, setStatuses, toText, updateItem } from './doc'
import { parseList } from './parser'

describe('tokens e assinatura', () => {
  it('editor gera link de leitura com mesmo listId e sem chave privada', async () => {
    const ed = await createListKeys()
    expect(ed.role).toBe('editor')
    const ro = await parseToken(ed.viewerToken)
    expect(ro.role).toBe('viewer')
    expect(ro.signKey).toBeNull()
    expect(ro.listId).toBe(ed.listId)
    const again = await parseToken(ed.editorToken!)
    expect(again.listId).toBe(ed.listId)
  })

  it('rejeita tokens malformados', async () => {
    await expect(parseToken('rabc')).rejects.toThrow('Link inválido')
    await expect(parseToken('x' + 'A'.repeat(87))).rejects.toThrow('Link inválido')
  })

  it('só aceita updates assinados pelo editor da lista', async () => {
    const ed = await createListKeys()
    const other = await createListKeys()
    const ro = await parseToken(ed.viewerToken)
    const doc = new Y.Doc()
    initDoc(doc, 'T', PRESETS.simples.statuses)
    const u = Y.encodeStateAsUpdate(doc)

    const good = { u: b64u(u), s: b64u(await sign(ed.signKey!, u)) }
    const forged = { u: b64u(u), s: b64u(await sign(other.signKey!, u)) }
    const garbage = { u: '!!', s: '??' }

    const known = new Set<string>()
    expect(await verifyEntries(ro, [forged, garbage], known)).toHaveLength(0)
    expect(await verifyEntries(ro, [good], known)).toHaveLength(1)
    expect(await verifyEntries(ro, [good], known)).toHaveLength(0) // já conhecido
  })
})

describe('modelo', () => {
  it('trocar fluxo de status remapeia itens órfãos', () => {
    const doc = new Y.Doc()
    initDoc(doc, 'T', PRESETS.kanban.statuses)
    addItems(doc, [{ text: 'a', status: 'attention' }, { text: 'b', status: 'done' }], 'eu')
    setStatuses(doc, PRESETS.simples.statuses)
    expect(getItems(doc).map((i) => i.status)).toEqual(['todo', 'done'])
  })

  it('edições concorrentes mesclam', () => {
    const a = new Y.Doc()
    initDoc(a, 'T', PRESETS.simples.statuses)
    addItems(a, [{ text: 'x', status: 'todo' }], 'a')
    const b = new Y.Doc()
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
    const id = getItems(a)[0].id
    updateItem(a, id, { status: 'done' }, 'a')
    addItems(b, [{ text: 'y', status: 'todo' }], 'b')
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
    expect(getItems(a)).toEqual(getItems(b))
    expect(getItems(a).map((i) => [i.text, i.status])).toEqual([
      ['x', 'done'],
      ['y', 'todo'],
    ])
  })

  it('exportar texto -> importar é ida e volta', () => {
    const doc = new Y.Doc()
    initDoc(doc, 'Casa', PRESETS.kanban.statuses)
    addItems(doc, [
      { text: 'pintar', status: 'doing' },
      { text: 'luz', status: 'done' },
      { text: 'pia', status: 'todo' },
    ], 'eu')
    const r = parseList(toText(doc), PRESETS.kanban.statuses)
    expect(r.title).toBe('Casa')
    expect(r.items.map((i) => [i.text, i.status])).toEqual([
      ['pintar', 'doing'],
      ['luz', 'done'],
      ['pia', 'todo'],
    ])
  })
})
