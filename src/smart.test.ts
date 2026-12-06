import { describe, expect, it } from 'vitest'
import * as Y from 'yjs'
import { buildPrompt, parseSmartResponse, safeUrl, SmartParseError } from './smart'
import { PRESETS, addComment, addItems, getItems, initDoc, removeComment, updateItem } from './doc'

const answer = `Claro! Aqui está:
\`\`\`json
{
  "criterios": ["Capacidade", "Potência"],
  "top5": [
    { "posicao": 2, "nome": "Mondial AF-30", "preco": 399.9, "loja": "Magalu", "link": "https://magalu.com/x", "porque": "Barata", "destaques": ["leve"], "atencao": "cesto pequeno" },
    { "posicao": 1, "Nome": "Philips Walita", "Preço": "R$ 599,00", "Loja": "Amazon", "Link": "javascript:alert(1)", "Por que": "Durável", "Pontos fortes": "silenciosa; fácil de limpar" },
  ]
}
\`\`\`
Espero ter ajudado!`

describe('smart item', () => {
  it('prompt inclui produto, contexto e formato JSON', () => {
    const p = buildPrompt('air fryer', 'até R$ 600, família de 4')
    expect(p).toContain('"air fryer"')
    expect(p).toContain('até R$ 600')
    expect(p).toContain('"top5"')
    expect(buildPrompt('x', '  ')).not.toContain('Contexto')
  })

  it('interpreta resposta com texto ao redor, chaves variadas, vírgula sobrando e ordena', () => {
    const r = parseSmartResponse(answer, 'Ana')
    expect(r.criteria).toEqual(['Capacidade', 'Potência'])
    expect(r.products.map((p) => p.name)).toEqual(['Philips Walita', 'Mondial AF-30'])
    expect(r.products[0]).toMatchObject({ rank: 1, price: 'R$ 599,00', store: 'Amazon', url: null, why: 'Durável' })
    expect(r.products[0].highlights).toEqual(['silenciosa', 'fácil de limpar'])
    expect(r.products[1].price).toMatch(/R\$\s?399,90/)
    expect(r.products[1].url).toBe('https://magalu.com/x')
    expect(r.by).toBe('Ana')
  })

  it('aceita array puro e envelope aninhado, limita a 5', () => {
    const arr = JSON.stringify(Array.from({ length: 7 }, (_, i) => ({ name: `P${i}` })))
    expect(parseSmartResponse(arr, 'x').products).toHaveLength(5)
    const nested = '{"resultado": {"produtos": [{"modelo": "A"}]}}'
    expect(parseSmartResponse(nested, 'x').products[0].name).toBe('A')
  })

  it('erro explicativo quando não há JSON utilizável', () => {
    expect(() => parseSmartResponse('1. Philips\n2. Mondial', 'x')).toThrow(SmartParseError)
    expect(() => parseSmartResponse('{"top5": [{"preco": 1}]}', 'x')).toThrow(/top5/)
  })

  it('safeUrl só aceita http(s)', () => {
    expect(safeUrl('https://a.com')).toBe('https://a.com/')
    expect(safeUrl('javascript:alert(1)')).toBeNull()
    expect(safeUrl('data:text/html,x')).toBeNull()
    expect(safeUrl('nada')).toBeNull()
  })
})

describe('comentários e smart no modelo', () => {
  it('adiciona/remove comentários e guarda resultado do smart item', () => {
    const doc = new Y.Doc()
    initDoc(doc, 'T', PRESETS.simples.statuses)
    const [id] = addItems(doc, [{ text: 'air fryer', status: 'todo', kind: 'smart' }], 'Ana')
    addComment(doc, id, 'olhar a Philips', 'Ana')
    addComment(doc, id, 'ok', 'Bia')
    let it = getItems(doc)[0]
    expect(it.kind).toBe('smart')
    expect(it.comments!.map((c) => c.text)).toEqual(['olhar a Philips', 'ok'])
    removeComment(doc, id, it.comments![0].id)
    updateItem(doc, id, { result: parseSmartResponse(answer, 'Ana'), context: 'até 600' }, 'Ana')
    it = getItems(doc)[0]
    expect(it.comments).toHaveLength(1)
    expect(it.result!.products).toHaveLength(2)
    updateItem(doc, id, { kind: undefined, result: undefined }, 'Ana')
    expect(getItems(doc)[0].kind).toBeUndefined()
  })

  it('comentários concorrentes de dois editores mesclam', () => {
    const a = new Y.Doc()
    initDoc(a, 'T', PRESETS.simples.statuses)
    const [id] = addItems(a, [{ text: 'x', status: 'todo' }], 'a')
    const b = new Y.Doc()
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a))
    addComment(a, id, 'de A', 'a')
    addComment(b, id, 'de B', 'b')
    Y.applyUpdate(a, Y.encodeStateAsUpdate(b))
    expect(getItems(a)[0].comments!.map((c) => c.text).sort()).toEqual(['de A', 'de B'])
  })
})

describe('resposta cortada', () => {
  const full = {
    criterios: ['A', 'B'],
    top5: [1, 2, 3, 4, 5].map((n) => ({ posicao: n, nome: `Produto ${n}`, preco: `R$ ${n}00`, link: `https://x.com/${n}`, porque: 'bom', destaques: ['x', 'y'] })),
  }
  const json = JSON.stringify(full, null, 2)

  it('recupera os produtos completos quando o texto é cortado no meio', () => {
    const cut = '```json\n' + json.slice(0, json.indexOf('Produto 4') + 5) // corta dentro do 4º
    const r = parseSmartResponse(cut, 'x')
    expect(r.partial).toBe(true)
    expect(r.products.map((p) => p.name)).toEqual(['Produto 1', 'Produto 2', 'Produto 3'])
    expect(r.criteria).toEqual(['A', 'B'])
  })

  it('corte logo após uma lista interna mantém o produto com o que veio', () => {
    const cut = json.slice(0, json.indexOf(']', json.indexOf('Produto 2')) + 1)
    const r = parseSmartResponse(cut, 'x')
    expect(r.products.map((p) => p.name)).toEqual(['Produto 1', 'Produto 2'])
  })

  it('resposta completa não é marcada como parcial', () => {
    expect(parseSmartResponse('```json\n' + json + '\n```', 'x').partial).toBeUndefined()
  })

  it('aspas tipográficas e espaço não separável (cópia do app no celular)', () => {
    const mobile = json.replace(/"/g, (_m, i) => (i % 2 ? '“' : '”')).replace(/ /g, ' ')
    expect(parseSmartResponse(mobile, 'x').products).toHaveLength(5)
  })

  it('corte antes do primeiro produto completo dá erro explicativo', () => {
    expect(() => parseSmartResponse(json.slice(0, json.indexOf('Produto 1')), 'x')).toThrow(SmartParseError)
  })
})

it('aspas tipográficas legítimas dentro do texto são preservadas', () => {
  const r = parseSmartResponse('{"top5":[{"nome":"Modelo “XL”"}]}', 'x')
  expect(r.products[0].name).toBe('Modelo “XL”')
})

it('prompt pede JSON minificado em uma linha e textos curtos', () => {
  const p = buildPrompt('x', '')
  expect(p).toMatch(/UMA ÚNICA LINHA/)
  expect(p).toMatch(/no máximo 15 palavras/)
})
