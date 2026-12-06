/**
 * Smart item: gera um prompt para a IA do próprio usuário montar um Top 5
 * e interpreta a resposta colada de volta (JSON tolerante a variações).
 */
import { norm } from './parser'

export interface SmartProduct {
  rank: number
  name: string
  price: string
  store: string
  url: string | null
  why: string
  highlights: string[]
  caution: string
}

export interface SmartResult {
  criteria: string[]
  products: SmartProduct[]
  by: string
  at: number
}

export class SmartParseError extends Error {}

export function buildPrompt(product: string, context: string): string {
  const ctx = context.trim()
  return `Você é um consultor de compras independente. Monte um TOP 5 de "${product.trim()}" para comprar no Brasil hoje.
${ctx ? `\nContexto de quem vai comprar: ${ctx}\n` : ''}
Instruções:
1. Antes do ranking, liste de 3 a 6 critérios que mais importam ao avaliar esse tipo de produto.
2. Para cada produto informe: modelo exato, preço aproximado em R$, loja, link direto para a página do produto em uma loja brasileira confiável (ex.: loja oficial, Amazon, Mercado Livre, Magalu, Kabum), por que ele está no top 5, até 3 destaques e 1 ponto de atenção.
3. Se você não tiver acesso à internet agora, deixe claro no campo "preco" que é estimativa e use o link de busca da loja.
4. Ordene do melhor custo-benefício para o contexto acima (posição 1 = melhor escolha).

Responda APENAS com um bloco de código JSON, sem texto fora dele, exatamente neste formato:
\`\`\`json
{
  "criterios": ["..."],
  "top5": [
    {
      "posicao": 1,
      "nome": "Marca Modelo",
      "preco": "R$ 0,00",
      "loja": "Nome da loja",
      "link": "https://...",
      "porque": "Por que está no top 5, em 1 ou 2 frases",
      "destaques": ["...", "..."],
      "atencao": "Ponto de atenção"
    }
  ]
}
\`\`\``
}

export const AI_TARGETS = [
  { id: 'chatgpt', label: 'ChatGPT', url: (p: string) => `https://chatgpt.com/?q=${encodeURIComponent(p)}` },
  { id: 'claude', label: 'Claude', url: (p: string) => `https://claude.ai/new?q=${encodeURIComponent(p)}` },
] as const

export const SMART_HELP = `Não consegui ler a resposta. Cole a resposta completa da IA: ela precisa ter um bloco JSON com "top5" (ou "produtos"), e cada produto com pelo menos "nome".

Se a IA respondeu em texto corrido, peça a ela: "responda de novo apenas com o JSON no formato pedido".`

/** Só aceita http(s): impede javascript:/data: vindos do texto colado. */
export function safeUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null
  try {
    const u = new URL(raw.trim())
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null
  } catch {
    return null
  }
}

function extractJson(text: string): unknown {
  const fenced = [...text.matchAll(/```(?:json|JSON)?\s*([\s\S]*?)```/g)].map((m) => m[1])
  const candidates = [...fenced, text.trim()]
  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  if (first >= 0 && last > first) candidates.push(text.slice(first, last + 1))
  for (const c of candidates) {
    try {
      return JSON.parse(c.replace(/[“”]/g, '"').replace(/,\s*([}\]])/g, '$1'))
    } catch {
      /* tenta o próximo */
    }
  }
  return null
}

const pick = (o: Record<string, unknown>, keys: string[]): unknown => {
  for (const k of keys) if (o[k] !== undefined && o[k] !== null && o[k] !== '') return o[k]
  return undefined
}
const str = (v: unknown, max = 400) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '')
const strList = (v: unknown, n: number) =>
  (Array.isArray(v) ? v : typeof v === 'string' ? v.split(/;|\n/) : [])
    .map((x) => str(x, 160))
    .filter(Boolean)
    .slice(0, n)
const normKeys = (o: unknown): Record<string, unknown> =>
  o && typeof o === 'object' && !Array.isArray(o)
    ? Object.fromEntries(Object.entries(o).map(([k, v]) => [norm(k).replace(/[\s-]/g, '_'), v]))
    : {}

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })

export function parseSmartResponse(text: string, by: string): SmartResult {
  const data = extractJson(text)
  let root = normKeys(data)
  let list: unknown = Array.isArray(data) ? data : pick(root, ['top5', 'top_5', 'produtos', 'products', 'ranking', 'itens', 'items'])
  if (!Array.isArray(list)) {
    // alguns assistentes aninham: { "resultado": { "top5": [...] } }
    const inner = Object.values(root).find((v) => v && typeof v === 'object' && !Array.isArray(v))
    root = normKeys(inner)
    list = pick(root, ['top5', 'top_5', 'produtos', 'products', 'ranking'])
  }
  if (!Array.isArray(list)) throw new SmartParseError(SMART_HELP)

  const products: SmartProduct[] = []
  for (const raw of list) {
    const o = normKeys(raw)
    const name = str(pick(o, ['nome', 'name', 'modelo', 'produto', 'product', 'titulo', 'title']), 160)
    if (!name) continue
    const p = pick(o, ['preco', 'price', 'valor', 'preco_aproximado'])
    products.push({
      rank: Number(pick(o, ['posicao', 'position', 'rank', 'ranking'])) || products.length + 1,
      name,
      price: typeof p === 'number' ? brl.format(p) : str(p, 60),
      store: str(pick(o, ['loja', 'store', 'vendedor', 'seller']), 60),
      url: safeUrl(pick(o, ['link', 'url', 'link_compra', 'onde_comprar'])),
      why: str(pick(o, ['porque', 'por_que', 'why', 'motivo', 'justificativa', 'reason'])),
      highlights: strList(pick(o, ['destaques', 'pontos_fortes', 'pros', 'vantagens', 'highlights', 'avaliar']), 3),
      caution: str(pick(o, ['atencao', 'ponto_de_atencao', 'contras', 'cons', 'caution', 'desvantagem']), 200),
    })
  }
  if (!products.length) throw new SmartParseError(SMART_HELP)
  products.sort((a, b) => a.rank - b.rank)

  return {
    criteria: strList(pick(root, ['criterios', 'criteria', 'o_que_avaliar', 'avaliar']), 6),
    products: products.slice(0, 5).map((p, i) => ({ ...p, rank: i + 1 })),
    by,
    at: Date.now(),
  }
}
