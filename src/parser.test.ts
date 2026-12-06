import { describe, expect, it } from 'vitest'
import { parseList, ParseError } from './parser'
import { PRESETS } from './doc'

const K = PRESETS.kanban.statuses
const S = PRESETS.simples.statuses
const texts = (r: ReturnType<typeof parseList>) => r.items.map((i) => i.text)

describe('parseList', () => {
  it('uma linha por item', () => {
    expect(texts(parseList('arroz\nfeijão\n\n2kg carne', S))).toEqual(['arroz', 'feijão', '2kg carne'])
  })

  it('marcadores e números', () => {
    const r = parseList('- arroz\n* feijão\n• leite\n1. pão\n2) ovos\na) café', S)
    expect(texts(r)).toEqual(['arroz', 'feijão', 'leite', 'pão', 'ovos', 'café'])
  })

  it('checklist markdown e emojis', () => {
    const r = parseList('- [ ] arroz\n- [x] feijão\n✅ leite\n☐ pão\n~~ovos~~', S)
    expect(r.items).toEqual([
      { text: 'arroz', status: 'todo' },
      { text: 'feijão', status: 'done' },
      { text: 'leite', status: 'done' },
      { text: 'pão', status: 'todo' },
      { text: 'ovos', status: 'done' },
    ])
  })

  it('linha única separada por vírgula com "e" final', () => {
    expect(texts(parseList('arroz, feijão, pão de queijo e leite', S))).toEqual([
      'arroz',
      'feijão',
      'pão de queijo',
      'leite',
    ])
  })

  it('status explícito com aliases e rótulos', () => {
    const r = parseList('pintar parede (fazendo)\n[atenção] vazamento pia\ntrocar lâmpada - feito\nlimpar - integral', K)
    expect(r.items).toEqual([
      { text: 'pintar parede', status: 'doing' },
      { text: 'vazamento pia', status: 'attention' },
      { text: 'trocar lâmpada', status: 'done' },
      { text: 'limpar - integral', status: undefined },
    ])
  })

  it('status kanban em lista simples cai no final/primeiro quando possível', () => {
    const r = parseList('a (feito)\nb (fazendo)', S)
    expect(r.items).toEqual([
      { text: 'a', status: 'done' },
      { text: 'b (fazendo)', status: undefined },
    ])
  })

  it('título por # ou linha terminada em ":"', () => {
    expect(parseList('# Mercado\n- arroz', S).title).toBe('Mercado')
    const r = parseList('Viagem:\n- passaporte\nFarmácia:\n- protetor', S)
    expect(r.title).toBe('Viagem')
    expect(texts(r)).toEqual(['passaporte', 'protetor'])
    expect(r.warnings[0]).toMatch(/subtítulo/)
  })

  it('exportação do WhatsApp', () => {
    const r = parseList(
      '[06/12/2026 10:30:12] Ana: arroz\n06/12/26 10:31 - João Silva: feijão\n06/12/26 10:32 - João: <Mídia oculta>',
      S,
    )
    expect(texts(r)).toEqual(['arroz', 'feijão'])
  })

  it('CSV com cabeçalho', () => {
    const r = parseList('item;status\narroz;feito\n"feijão; preto";a fazer\nleite;sim', S)
    expect(r.items).toEqual([
      { text: 'arroz', status: 'done' },
      { text: 'feijão; preto', status: 'todo' },
      { text: 'leite', status: 'done' },
    ])
  })

  it('JSON: array de strings, objetos e envelope', () => {
    expect(texts(parseList('["a","b"]', S))).toEqual(['a', 'b'])
    const r = parseList('{"title":"X","items":[{"nome":"a","feito":true},{"text":"b","status":"fazendo"}]}', K)
    expect(r.title).toBe('X')
    expect(r.items).toEqual([
      { text: 'a', status: 'done' },
      { text: 'b', status: 'doing' },
    ])
  })

  it('remove duplicados ignorando acento/caixa', () => {
    const r = parseList('Feijão\nfeijao\narroz', S)
    expect(texts(r)).toEqual(['Feijão', 'arroz'])
    expect(r.warnings.join()).toMatch(/repetido/)
  })

  it('emojis decorativos e separadores', () => {
    expect(texts(parseList('🍎 maçã\n-----\n🥛 leite\n***', S))).toEqual(['maçã', 'leite'])
  })

  it('erro com ajuda de formato quando nada é reconhecido', () => {
    expect(() => parseList('   ', S)).toThrow(ParseError)
    expect(() => parseList('-----\n***\n# Só título', S)).toThrow(/Formatos aceitos/)
  })

  it('itens com vírgula em várias linhas não são quebrados', () => {
    expect(texts(parseList('pão, integral\nleite', S))).toEqual(['pão, integral', 'leite'])
  })
})
