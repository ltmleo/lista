/**
 * Converte texto livre em itens de lista, com o máximo de tolerância a formato.
 * Suporta: uma linha por item, marcadores (- * • 1. a)), checklists ([ ], [x], ✅, ☐),
 * texto riscado (~~x~~ / ~x~), exportação do WhatsApp, linha única separada por
 * vírgula/ponto e vírgula, CSV/TSV com cabeçalho e JSON.
 */

export interface ParsedItem {
  text: string
  /** id do status, quando foi possível inferir */
  status?: string
}

export interface ParseResult {
  title?: string
  items: ParsedItem[]
  warnings: string[]
}

export interface StatusRef {
  id: string
  label: string
  final: boolean
}

export class ParseError extends Error {}

export const FORMAT_HELP = `Não encontrei itens no texto. Formatos aceitos:

• Um item por linha
    arroz
    feijão

• Lista com marcadores ou números
    - arroz      * arroz      1. arroz

• Checklist (marcados entram como concluídos)
    - [ ] arroz
    - [x] feijão

• Tudo numa linha, separado por vírgula ou ponto e vírgula
    arroz, feijão, 2kg de carne

• Status no fim do item, entre parênteses
    pintar parede (fazendo)

• CSV com cabeçalho (item;status) ou JSON (["arroz", "feijão"])

Linhas terminadas em ":" ou iniciadas com "#" viram o título.`

const MAX_ITEMS = 500
const MAX_LEN = 300

export const norm = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()

const STATUS_ALIASES: Record<string, string[]> = {
  todo: ['a fazer', 'todo', 'to do', 'pendente', 'fazer', 'aberto'],
  doing: ['fazendo', 'doing', 'em andamento', 'andamento', 'em progresso', 'progresso', 'wip'],
  attention: ['atencao', 'attention', 'bloqueado', 'blocked', 'problema', 'urgente', '!'],
  done: ['feito', 'done', 'ok', 'concluido', 'pronto', 'comprado', 'finalizado', 'x'],
}

function statusMatcher(statuses: StatusRef[]) {
  const map = new Map<string, string>()
  const finalId = statuses.find((s) => s.final)?.id
  const firstId = statuses[0]?.id
  for (const s of statuses) {
    map.set(norm(s.label), s.id)
    map.set(norm(s.id), s.id)
    for (const a of STATUS_ALIASES[s.id] ?? []) if (!map.has(a)) map.set(a, s.id)
  }
  // aliases genéricos de concluído/pendente mapeiam para o status final/primeiro
  for (const a of STATUS_ALIASES.done) if (finalId && !map.has(a)) map.set(a, finalId)
  for (const a of STATUS_ALIASES.todo) if (firstId && !map.has(a)) map.set(a, firstId)
  return {
    find: (label: string) => map.get(norm(label)),
    finalId,
    firstId,
  }
}

type Matcher = ReturnType<typeof statusMatcher>

// ---------- JSON ----------
const TEXT_KEYS = ['text', 'item', 'nome', 'name', 'title', 'titulo', 'descricao', 'description', 'task', 'tarefa']
const STATUS_KEYS = ['status', 'estado', 'state']
const DONE_KEYS = ['done', 'feito', 'checked', 'completed', 'concluido']

function parseJson(src: string, m: Matcher): ParseResult | null {
  if (!/^\s*[[{]/.test(src)) return null
  let data: unknown
  try {
    data = JSON.parse(src)
  } catch {
    return null
  }
  let title: string | undefined
  if (data && !Array.isArray(data) && typeof data === 'object') {
    const o = data as Record<string, unknown>
    if (typeof o.title === 'string') title = o.title
    else if (typeof o.titulo === 'string') title = o.titulo
    data = o.items ?? o.itens ?? o.list ?? o.lista
  }
  if (!Array.isArray(data)) return null
  const items: ParsedItem[] = []
  for (const el of data) {
    if (typeof el === 'string' || typeof el === 'number') {
      items.push({ text: String(el) })
    } else if (el && typeof el === 'object') {
      const o = Object.fromEntries(Object.entries(el).map(([k, v]) => [norm(k), v]))
      const tk = TEXT_KEYS.find((k) => typeof o[k] === 'string' || typeof o[k] === 'number')
      if (!tk) continue
      let status: string | undefined
      const sk = STATUS_KEYS.find((k) => typeof o[k] === 'string')
      if (sk) status = m.find(o[sk] as string)
      const dk = DONE_KEYS.find((k) => typeof o[k] === 'boolean')
      if (!status && dk) status = o[dk] ? m.finalId : m.firstId
      items.push({ text: String(o[tk]), status })
    }
  }
  return { title, items, warnings: [] }
}

// ---------- CSV ----------
function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = []
  let cur = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]
    if (q) {
      if (c === '"' && line[i + 1] === '"') (cur += '"'), i++
      else if (c === '"') q = false
      else cur += c
    } else if (c === '"') q = true
    else if (c === sep) out.push(cur), (cur = '')
    else cur += c
  }
  out.push(cur)
  return out.map((s) => s.trim())
}

function parseCsv(lines: string[], m: Matcher): ParseResult | null {
  if (lines.length < 2) return null
  const head = lines[0]
  const sep = ['\t', ';', ','].find((s) => head.includes(s))
  if (!sep) return null
  const cols = splitCsvLine(head, sep).map(norm)
  const ti = cols.findIndex((c) => TEXT_KEYS.includes(c))
  if (ti < 0) return null
  const si = cols.findIndex((c) => STATUS_KEYS.includes(c) || DONE_KEYS.includes(c))
  const items: ParsedItem[] = []
  for (const line of lines.slice(1)) {
    const cells = splitCsvLine(line, sep)
    const text = cells[ti]
    if (!text) continue
    let status: string | undefined
    if (si >= 0 && cells[si]) {
      const v = cells[si]
      status = m.find(v)
      if (!status && /^(true|sim|s|1|yes|y)$/i.test(v)) status = m.finalId
      if (!status && /^(false|nao|não|n|0|no)$/i.test(v)) status = m.firstId
    }
    items.push({ text, status })
  }
  return { items, warnings: [] }
}

// ---------- texto livre ----------
// [06/12/2026 10:30] Fulano: texto   |   06/12/26 10:30 - Fulano: texto
const WHATSAPP = /^\[?\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4},?\s+\d{1,2}:\d{2}(?::\d{2})?(?:\s?[ap]\.?m\.?)?\]?\s*(?:-\s*)?[^:]{1,60}:\s*/i
const BULLET = /^(?:[-*•·+–—▪◦‣>→➤►]|\d{1,3}[.)º°-]|[a-z][.)])\s+/i
const CHECK_DONE = /^(?:\[[xX✓✔*]\]|[☑✅✔✓☒🟢]\uFE0F?)\s*/u
const CHECK_TODO = /^(?:\[\s?\]|[☐⬜□🔲◻▫❌⭕🔴]\uFE0F?)\s*/u
const SEPARATOR = /^[-=_*~.·•\s]{3,}$/
const EMOJI_LEAD = /^(?:\p{Extended_Pictographic}\uFE0F?\s*)+/u

function cleanLine(raw: string, m: Matcher): { text: string; status?: string; heading?: boolean } | null {
  let s = raw.replace(WHATSAPP, '').trim()
  if (!s || SEPARATOR.test(s)) return null
  if (/^<m[íi]dia oculta>$|^<media omitted>$/i.test(s)) return null

  // títulos markdown
  const h = s.match(/^#{1,6}\s+(.+)$/)
  if (h) return { text: h[1].trim(), heading: true }

  let status: string | undefined
  // até 3 passes para cobrir combinações como "- [x] 1. item"
  for (let i = 0; i < 3; i++) {
    const before = s
    s = s.replace(BULLET, '')
    if (CHECK_DONE.test(s)) (s = s.replace(CHECK_DONE, '')), (status = m.finalId)
    else if (CHECK_TODO.test(s)) (s = s.replace(CHECK_TODO, '')), (status ??= m.firstId)
    s = s.trim()
    if (s === before) break
  }

  // riscado = concluído
  const strike = s.match(/^~~?(.+?)~~?$/)
  if (strike) (s = strike[1].trim()), (status = m.finalId)

  // status explícito: "item (fazendo)" | "item [fazendo]" | "[fazendo] item" | "item - feito"
  const tail = s.match(/^(.+?)\s*[([]([^()[\]]{1,25})[)\]]$/) ?? s.match(/^(.+?)\s+[-–—|]\s+([^-–—|]{1,25})$/)
  if (tail) {
    const st = m.find(tail[2])
    if (st) (s = tail[1].trim()), (status = st)
  }
  const lead = s.match(/^[([]([^()[\]]{1,25})[)\]]\s*(.+)$/)
  if (lead) {
    const st = m.find(lead[1])
    if (st) (s = lead[2].trim()), (status = st)
  }

  s = s.replace(/^\*\*(.+)\*\*$/, '$1').replace(/^\*(.+)\*$/, '$1').trim()

  // "Mercado:" sozinho na linha é cabeçalho
  if (/^[^:]{1,60}:$/.test(s) && raw.trim() === s) return { text: s.slice(0, -1).trim(), heading: true }

  const withoutEmoji = s.replace(EMOJI_LEAD, '').trim()
  if (withoutEmoji) s = withoutEmoji
  if (!/[\p{L}\p{N}]/u.test(s)) return null
  return { text: s, status }
}

/** Separa "arroz, feijão e carne" -> 3 itens (só quando há vírgulas/; na linha). */
function splitInline(line: string): string[] {
  const sep = line.includes(';') ? ';' : ','
  const parts = line.split(sep).map((p) => p.trim()).filter(Boolean)
  const last = parts[parts.length - 1]
  const e = last?.match(/^(.+?)\s+e\s+(.+)$/i)
  if (e) parts.splice(parts.length - 1, 1, e[1], e[2])
  return parts
}

export function parseList(input: string, statuses: StatusRef[]): ParseResult {
  const m = statusMatcher(statuses)
  const src = input.replace(/\r\n?/g, '\n').replace(/\u200e|\u200f|\u202a|\u202c/g, '').trim()
  if (!src) throw new ParseError(FORMAT_HELP)

  let result = parseJson(src, m)
  const lines = src.split('\n').map((l) => l.trim()).filter(Boolean)
  if (!result) result = parseCsv(lines, m)

  if (!result) {
    const warnings: string[] = []
    let title: string | undefined
    let headings = 0
    const items: ParsedItem[] = []

    // linha única com vírgulas -> vários itens
    const expanded =
      lines.length === 1 && /[,;]/.test(lines[0]) && !BULLET.test(lines[0]) ? splitInline(lines[0]) : lines

    for (const line of expanded) {
      const c = cleanLine(line, m)
      if (!c) continue
      if (c.heading) {
        if (!title && !items.length) title = c.text
        else headings++
        continue
      }
      items.push({ text: c.text, status: c.status })
    }
    if (headings) warnings.push(`${headings} subtítulo(s) ignorado(s) — seções ainda não são suportadas.`)
    result = { title, items, warnings }
  }

  // normalização final, deduplicação e limites
  const seen = new Set<string>()
  let dup = 0
  let long = 0
  const items: ParsedItem[] = []
  for (const it of result.items) {
    let text = it.text.replace(/\s+/g, ' ').trim()
    if (!text) continue
    if (text.length > MAX_LEN) (text = text.slice(0, MAX_LEN) + '…'), long++
    const key = norm(text)
    if (seen.has(key)) {
      dup++
      continue
    }
    seen.add(key)
    items.push({ text, status: it.status })
  }
  if (dup) result.warnings.push(`${dup} item(ns) repetido(s) removido(s).`)
  if (long) result.warnings.push(`${long} item(ns) muito longo(s) foram cortados.`)
  if (items.length > MAX_ITEMS) {
    result.warnings.push(`Só os primeiros ${MAX_ITEMS} itens foram considerados.`)
    items.length = MAX_ITEMS
  }
  if (!items.length) throw new ParseError(FORMAT_HELP)

  return { title: result.title?.trim() || undefined, items, warnings: result.warnings }
}
