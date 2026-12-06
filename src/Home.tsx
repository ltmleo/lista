import { useEffect, useMemo, useState } from 'preact/hooks'
import { createList, presetStatuses } from './actions'
import { go, NameForm, tokenFromInput } from './App'
import { PRESETS, type Status } from './doc'
import { ParseError, parseList } from './parser'
import type { Me } from './prefs'
import { getLists, LISTS_CHANGED, type ListMeta } from './store'
import { Avatar, relTime, Sheet, toast } from './ui'

export function Home(props: { me: Me; onMe: (m: Me) => void }) {
  const [lists, setLists] = useState<ListMeta[] | null>(null)
  const [sheet, setSheet] = useState<'new' | 'open' | 'me' | null>(null)

  useEffect(() => {
    const load = () => getLists().then((l) => setLists(l.sort((a, b) => b.updatedAt - a.updatedAt)))
    void load()
    window.addEventListener(LISTS_CHANGED, load)
    return () => window.removeEventListener(LISTS_CHANGED, load)
  }, [])

  return (
    <main class="page home-page">
      <header class="topbar">
        <h1 class="brand">Minhas listas</h1>
        <button class="icon-btn" aria-label="Meu nome" onClick={() => setSheet('me')}>
          <Avatar name={props.me.name} color={props.me.color} />
        </button>
      </header>

      {lists && !lists.length && (
        <div class="empty">
          <p>Nenhuma lista ainda.</p>
          <p class="muted">Crie uma lista de mercado, tarefas do apê ou checklist de viagem e compartilhe o link.</p>
        </div>
      )}

      <ul class="cards">
        {lists?.map((l) => (
          <li key={l.listId}>
            <a class="card list-card" href={`#/l/${l.token}`}>
              <div class="row between">
                <strong class="ellipsis">{l.title}</strong>
                {l.token.startsWith('r') && <span class="pill">leitura</span>}
              </div>
              <div class="progress" aria-hidden="true">
                <div style={{ width: `${l.total ? (l.done / l.total) * 100 : 0}%` }} />
              </div>
              <div class="row between muted small">
                <span>
                  {l.done}/{l.total} concluídos
                </span>
                <span>{relTime(l.updatedAt)}</span>
              </div>
            </a>
          </li>
        ))}
      </ul>

      <div class="fab-bar">
        <button class="btn" onClick={() => setSheet('open')}>
          Abrir link
        </button>
        <button class="btn primary" onClick={() => setSheet('new')}>
          Nova lista
        </button>
      </div>

      {sheet === 'new' && <NewListSheet me={props.me} onClose={() => setSheet(null)} />}
      {sheet === 'open' && <OpenLinkSheet onClose={() => setSheet(null)} />}
      {sheet === 'me' && (
        <Sheet title="Meu nome" onClose={() => setSheet(null)}>
          <NameForm
            initial={props.me.name}
            cta="Salvar"
            onSave={(m) => {
              props.onMe(m)
              setSheet(null)
            }}
          />
        </Sheet>
      )}
    </main>
  )
}

function OpenLinkSheet(props: { onClose: () => void }) {
  const [v, setV] = useState('')
  const token = tokenFromInput(v)
  return (
    <Sheet title="Abrir lista por link" onClose={props.onClose}>
      <form
        class="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (token) go(`/l/${token}`)
        }}
      >
        <input autoFocus placeholder="Cole o link aqui" value={v} onInput={(e) => setV(e.currentTarget.value)} />
        {v && !token && <p class="error small">Link não reconhecido.</p>}
        <button class="btn primary" disabled={!token}>
          Abrir
        </button>
      </form>
    </Sheet>
  )
}

function NewListSheet(props: { me: Me; onClose: () => void }) {
  const [title, setTitle] = useState('')
  const [preset, setPreset] = useState<keyof typeof PRESETS>('simples')
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const statuses = useMemo(() => presetStatuses(preset), [preset])

  const parsed = useMemo(() => {
    if (!text.trim()) return null
    try {
      return parseList(text, statuses)
    } catch (e) {
      return e instanceof ParseError ? e : null
    }
  }, [text, statuses])
  const ok = parsed && !(parsed instanceof Error) ? parsed : null
  const finalTitle = title.trim() || ok?.title || ''

  async function submit(e: Event) {
    e.preventDefault()
    if (!finalTitle || parsed instanceof Error) return
    setBusy(true)
    try {
      const token = await createList(finalTitle, statuses, ok?.items ?? [], props.me.name)
      go(`/l/${token}`)
    } catch (err) {
      toast('Não foi possível criar a lista')
      console.error(err)
      setBusy(false)
    }
  }

  return (
    <Sheet title="Nova lista" onClose={props.onClose}>
      <form class="stack" onSubmit={submit}>
        <label class="field">
          <span>Nome</span>
          <input
            autoFocus
            maxLength={80}
            value={title}
            placeholder={ok?.title ?? 'Ex.: Mercado da semana'}
            onInput={(e) => setTitle(e.currentTarget.value)}
          />
        </label>

        <fieldset class="field">
          <legend>Status dos itens</legend>
          <div class="segmented">
            {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => (
              <label key={k} class={preset === k ? 'on' : ''}>
                <input type="radio" name="preset" checked={preset === k} onChange={() => setPreset(k)} />
                {PRESETS[k].name}
              </label>
            ))}
          </div>
          <span class="muted small">Dá para mudar ou criar status personalizados depois.</span>
        </fieldset>

        <label class="field">
          <span>Itens (opcional) — cole uma lista em qualquer formato</span>
          <textarea
            rows={5}
            value={text}
            placeholder={'arroz\nfeijão\n- [x] leite\n\nou: arroz, feijão, leite'}
            onInput={(e) => setText(e.currentTarget.value)}
          />
        </label>
        <ParsePreview parsed={parsed} statuses={statuses} />

        <button class="btn primary" disabled={busy || !finalTitle || parsed instanceof Error}>
          {busy ? 'Criando…' : ok ? `Criar com ${ok.items.length} itens` : 'Criar lista'}
        </button>
      </form>
    </Sheet>
  )
}

export function ParsePreview(props: { parsed: ReturnType<typeof parseList> | Error | null; statuses: Status[] }) {
  const p = props.parsed
  const label = (id: string) => props.statuses.find((s) => s.id === id)
  if (!p) return null
  if (p instanceof Error) return <pre class="error-box">{p.message}</pre>
  return (
    <div class="preview">
      <div class="small muted">
        {p.items.length} {p.items.length === 1 ? 'item reconhecido' : 'itens reconhecidos'}
        {p.title ? ` · título: “${p.title}”` : ''}
      </div>
      <ul>
        {p.items.slice(0, 8).map((i, idx) => (
          <li key={idx}>
            {i.text}
            {i.status && i.status !== props.statuses[0]?.id && (
              <span class="pill tiny" style={{ borderColor: label(i.status)?.color }}>
                {label(i.status)?.label}
              </span>
            )}
          </li>
        ))}
        {p.items.length > 8 && <li class="muted">… e mais {p.items.length - 8}</li>}
      </ul>
      {p.warnings.map((w) => (
        <div key={w} class="warn small">
          {w}
        </div>
      ))}
    </div>
  )
}
