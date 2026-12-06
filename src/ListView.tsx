import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks'
import { go, listUrl, NameForm } from './App'
import { parseToken } from './crypto'
import {
  addItems,
  getItems,
  getStatuses,
  getTitle,
  removeItem,
  removeItemsByStatus,
  setTitle,
  toText,
  updateItem,
  type Item,
  type Status,
} from './doc'
import { ParsePreview } from './Home'
import { norm, ParseError, parseList } from './parser'
import type { Me } from './prefs'
import { ListSession } from './sync'
import { StatusEditor } from './StatusEditor'
import { Avatar, copyText, relTime, shareOrCopy, Sheet, toast } from './ui'

type SheetKind = 'share' | 'menu' | 'import' | 'statuses' | 'me' | 'people' | { item: string } | null

function useSession(token: string, me: Me) {
  const [session, setSession] = useState<ListSession | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [, tick] = useReducer((x: number) => x + 1, 0)

  useEffect(() => {
    let s: ListSession | null = null
    let unsub = () => {}
    let dead = false
    parseToken(token)
      .then((keys) => {
        if (dead) return
        s = new ListSession(keys, me)
        unsub = s.subscribe(() => tick(0))
        setSession(s)
        return s.start()
      })
      .catch((e) => !dead && setError((e as Error).message || 'Erro ao abrir a lista'))
    return () => {
      dead = true
      unsub()
      void s?.destroy()
    }
  }, [token])

  useEffect(() => session?.setMe(me), [session, me.name, me.color])
  return { session, error }
}

export function ListView(props: { token: string; me: Me; onMe: (m: Me) => void }) {
  const { session, error } = useSession(props.token, props.me)
  const [sheet, setSheet] = useState<SheetKind>(null)
  const [filter, setFilter] = useState<string | null>(null)
  const [hideDone, setHideDone] = useState(false)
  const [editing, setEditing] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [importText, setImportText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const editText = useRef('')

  if (error)
    return (
      <main class="page center">
        <div class="card">
          <p class="error">{error}</p>
          <button class="btn" onClick={() => go('/')}>
            Voltar
          </button>
        </div>
      </main>
    )
  if (!session) return <main class="page center muted">Abrindo…</main>

  const doc = session.doc
  const statuses = getStatuses(doc)
  const items = getItems(doc)
  const title = getTitle(doc)
  const byId = new Map(statuses.map((s) => [s.id, s]))
  const finalIds = new Set(statuses.filter((s) => s.final).map((s) => s.id))
  const done = items.filter((i) => finalIds.has(i.status)).length
  const canEdit = session.canEdit
  const isEditor = session.keys.role === 'editor'
  const people = session.participants()

  const visible = items
    .filter((i) => (filter ? i.status === filter : true))
    .filter((i) => !(hideDone && !filter && finalIds.has(i.status)))
    // concluídos descem, o resto mantém a ordem de inserção
    .sort((a, b) => Number(finalIds.has(a.status)) - Number(finalIds.has(b.status)))

  const name = props.me.name

  function add(e: Event) {
    e.preventDefault()
    const text = draft.trim()
    if (!text || !canEdit) return
    addItems(doc, [{ text, status: statuses[0].id }], name)
    setDraft('')
    inputRef.current?.focus()
  }

  function onStatusTap(it: Item) {
    if (!canEdit) return
    if (statuses.length === 2) {
      const next = statuses.find((s) => s.id !== it.status) ?? statuses[0]
      updateItem(doc, it.id, { status: next.id }, name)
    } else setSheet({ item: it.id })
  }

  function commitEdit(it: Item) {
    const t = editText.current.trim()
    setEditing(null)
    if (!t) removeItem(doc, it.id)
    else if (t !== it.text) updateItem(doc, it.id, { text: t }, name)
  }

  const conn = !session.online
    ? { cls: 'off', label: 'Offline · só consulta' }
    : session.peers === 0
      ? { cls: 'idle', label: 'Ninguém mais online' }
      : { cls: 'on', label: `${session.peers + 1} online` }

  return (
    <main class="page list-page">
      <header class="topbar sticky">
        <button class="icon-btn" aria-label="Voltar" onClick={() => go('/')}>
          ←
        </button>
        <div class="title-wrap">
          <h1
            class="list-title ellipsis"
            onClick={() => {
              if (!canEdit) return
              const t = window.prompt('Nome da lista', title)
              if (t?.trim()) setTitle(doc, t.trim().slice(0, 80))
            }}
          >
            {title || (session.hasData ? 'Lista sem nome' : 'Sincronizando…')}
          </h1>
          <div class="small muted">
            {done}/{items.length} concluídos
          </div>
        </div>
        <button class="icon-btn" aria-label="Compartilhar" onClick={() => setSheet('share')}>
          ⤴
        </button>
        <button class="icon-btn" aria-label="Mais opções" onClick={() => setSheet('menu')}>
          ⋯
        </button>
      </header>

      <button class="presence" onClick={() => setSheet('people')} aria-label="Quem está na lista">
        <span class="avatars">
          {people.slice(0, 6).map((p) => (
            <Avatar key={p.id} name={p.name} color={p.color} viewer={p.role === 'viewer'} />
          ))}
          {people.length > 6 && <span class="avatar more">+{people.length - 6}</span>}
        </span>
        <span class={`conn ${conn.cls}`}>
          <i />
          {conn.label}
        </span>
      </button>

      {!isEditor && <div class="banner">👁 Você está no modo leitura</div>}
      {isEditor && !session.online && <div class="banner warn">Sem conexão — edição volta quando a internet voltar</div>}
      {!session.hasData && (
        <div class="banner">
          Aguardando alguém da lista ficar online para sincronizar. Mantenha esta tela aberta.
        </div>
      )}

      {items.length > 0 && (
        <nav class="chips" aria-label="Filtrar por status">
          <button class={`chip ${filter === null ? 'on' : ''}`} onClick={() => setFilter(null)}>
            Todos <b>{items.length}</b>
          </button>
          {statuses.map((s) => {
            const n = items.filter((i) => i.status === s.id).length
            return (
              <button
                key={s.id}
                class={`chip ${filter === s.id ? 'on' : ''}`}
                style={{ '--c': s.color }}
                onClick={() => setFilter(filter === s.id ? null : s.id)}
              >
                <i class="dot" />
                {s.label} <b>{n}</b>
              </button>
            )
          })}
          <label class="chip toggle">
            <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.currentTarget.checked)} />
            Ocultar concluídos
          </label>
        </nav>
      )}

      <ul class="items">
        {visible.map((it) => {
          const st = byId.get(it.status) ?? statuses[0]
          const isFinal = finalIds.has(it.status)
          return (
            <li key={it.id} class={`item ${isFinal ? 'final' : ''}`} style={{ '--c': st?.color }}>
              <button
                class="status-btn"
                disabled={!canEdit}
                aria-label={`Status: ${st?.label}. Alterar`}
                onClick={() => onStatusTap(it)}
              >
                {isFinal ? '✓' : ''}
              </button>
              {editing === it.id ? (
                <input
                  class="edit-input"
                  autoFocus
                  defaultValue={it.text}
                  onInput={(e) => (editText.current = e.currentTarget.value)}
                  onBlur={() => commitEdit(it)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur()
                    if (e.key === 'Escape') setEditing(null)
                  }}
                />
              ) : (
                <div
                  class="item-main"
                  onClick={() => {
                    if (!canEdit) return
                    editText.current = it.text
                    setEditing(it.id)
                  }}
                >
                  <span class="item-text">{it.text}</span>
                  <span class="item-meta">
                    {statuses.length > 2 && <span class="st-label">{st?.label}</span>}
                    {it.by} · {relTime(it.at)}
                  </span>
                </div>
              )}
              {canEdit && editing !== it.id && (
                <button class="icon-btn del" aria-label={`Remover ${it.text}`} onClick={() => removeItem(doc, it.id)}>
                  ✕
                </button>
              )}
            </li>
          )
        })}
      </ul>
      {session.hasData && !items.length && (
        <p class="empty muted">{canEdit ? 'Lista vazia. Adicione itens abaixo ou importe um texto.' : 'Lista vazia.'}</p>
      )}

      {canEdit && (
        <form class="add-bar" onSubmit={add}>
          <button type="button" class="icon-btn" aria-label="Importar texto" onClick={() => setSheet('import')}>
            📋
          </button>
          <input
            ref={inputRef}
            value={draft}
            maxLength={300}
            placeholder="Adicionar item"
            enterKeyHint="done"
            onInput={(e) => setDraft(e.currentTarget.value)}
            onPaste={(e) => {
              const t = e.clipboardData?.getData('text') ?? ''
              if (/\n/.test(t.trim())) {
                e.preventDefault()
                setImportText(t)
                setSheet('import')
              }
            }}
          />
          <button class="btn primary" disabled={!draft.trim()}>
            +
          </button>
        </form>
      )}

      {typeof sheet === 'object' && sheet && (
        <Sheet title="Mudar status" onClose={() => setSheet(null)}>
          <div class="status-list">
            {statuses.map((s) => {
              const it = items.find((i) => i.id === sheet.item)
              return (
                <button
                  key={s.id}
                  class={`status-opt ${it?.status === s.id ? 'on' : ''}`}
                  style={{ '--c': s.color }}
                  onClick={() => {
                    updateItem(doc, sheet.item, { status: s.id }, name)
                    setSheet(null)
                  }}
                >
                  <i class="dot" />
                  {s.label}
                  {s.final && <span class="muted small"> · conclui</span>}
                </button>
              )
            })}
          </div>
        </Sheet>
      )}

      {sheet === 'share' && (
        <ShareSheet session={session} title={title} onClose={() => setSheet(null)} />
      )}

      {sheet === 'people' && (
        <Sheet title="Na lista agora" onClose={() => setSheet(null)}>
          <ul class="people">
            {people.map((p) => (
              <li key={p.id}>
                <Avatar name={p.name} color={p.color} />
                <span>
                  {p.name}
                  {p.self && <span class="muted"> (você)</span>}
                </span>
                <span class="pill">{p.role === 'editor' ? 'editor' : 'leitor'}</span>
              </li>
            ))}
          </ul>
          <p class="muted small">Nomes são autodeclarados. Só aparecem pessoas com a lista aberta agora.</p>
        </Sheet>
      )}

      {sheet === 'import' && (
        <ImportSheet
          statuses={statuses}
          initial={importText}
          onClose={() => {
            setImportText('')
            setSheet(null)
          }}
          onImport={(list) => {
            addItems(doc, list.map((i) => ({ text: i.text, status: i.status ?? statuses[0].id })), name)
            toast(`${list.length} itens adicionados`)
            setImportText('')
            setSheet(null)
          }}
          existing={items}
        />
      )}

      {sheet === 'statuses' && (
        <StatusEditor doc={doc} statuses={statuses} items={items} onClose={() => setSheet(null)} />
      )}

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

      {sheet === 'menu' && (
        <Sheet title="Opções" onClose={() => setSheet(null)}>
          <div class="menu">
            <button onClick={() => void copyText(toText(doc), 'Lista copiada como texto')}>📄 Copiar como texto</button>
            {canEdit && <button onClick={() => setSheet('import')}>📋 Importar itens</button>}
            {canEdit && <button onClick={() => setSheet('statuses')}>🏷 Configurar status</button>}
            {canEdit && done > 0 && (
              <button
                onClick={() => {
                  if (!confirm(`Remover ${done} itens concluídos?`)) return
                  removeItemsByStatus(doc, (s) => finalIds.has(s))
                  setSheet(null)
                }}
              >
                🧹 Remover concluídos
              </button>
            )}
            <button onClick={() => setSheet('me')}>👤 Meu nome</button>
            <button
              class="danger"
              onClick={async () => {
                if (!confirm('Remover esta lista deste aparelho? Quem tem o link continua com ela.')) return
                await session.forget()
                go('/')
              }}
            >
              🗑 Remover deste aparelho
            </button>
          </div>
        </Sheet>
      )}
    </main>
  )
}

function ShareSheet(props: { session: ListSession; title: string; onClose: () => void }) {
  const { keys } = props.session
  const links = [
    keys.editorToken && {
      label: 'Convidar como editor',
      desc: 'Pode adicionar, editar, mudar status e repassar convites.',
      url: listUrl(keys.editorToken),
    },
    {
      label: 'Convidar como leitor',
      desc: 'Só acompanha a lista e quem está online.',
      url: listUrl(keys.viewerToken),
    },
  ].filter(Boolean) as { label: string; desc: string; url: string }[]

  return (
    <Sheet title="Compartilhar" onClose={props.onClose}>
      <div class="stack">
        {links.map((l) => (
          <div key={l.url} class="share-row">
            <div>
              <strong>{l.label}</strong>
              <div class="muted small">{l.desc}</div>
            </div>
            <div class="row">
              <button class="btn" onClick={() => void copyText(l.url, 'Link copiado!')}>
                Copiar
              </button>
              <button
                class="btn primary"
                onClick={() => void shareOrCopy(l.url, props.title, `Lista “${props.title}”`)}
              >
                Enviar
              </button>
            </div>
          </div>
        ))}
        <p class="muted small">
          O link é a chave: quem tiver o link de editor edita para sempre. Os dados ficam só nos aparelhos dos
          participantes e sincronizam quando duas pessoas estão com a lista aberta ao mesmo tempo.
        </p>
      </div>
    </Sheet>
  )
}

function ImportSheet(props: {
  statuses: Status[]
  initial: string
  existing: Item[]
  onClose: () => void
  onImport: (items: { text: string; status?: string }[]) => void
}) {
  const [text, setText] = useState(props.initial)
  const [skipExisting, setSkipExisting] = useState(true)
  const parsed = useMemo(() => {
    if (!text.trim()) return null
    try {
      return parseList(text, props.statuses)
    } catch (e) {
      return e instanceof ParseError ? e : null
    }
  }, [text, props.statuses])
  const ok = parsed && !(parsed instanceof Error) ? parsed : null
  const have = new Set(props.existing.map((i) => norm(i.text)))
  const toAdd = ok
    ? ok.items.filter((i) => !skipExisting || !have.has(norm(i.text)))
    : []

  return (
    <Sheet title="Importar itens" onClose={props.onClose}>
      <div class="stack">
        <textarea
          autoFocus
          rows={8}
          value={text}
          placeholder={'Cole aqui: uma linha por item, lista do WhatsApp, checklist, CSV…'}
          onInput={(e) => setText(e.currentTarget.value)}
        />
        <ParsePreview parsed={parsed} statuses={props.statuses} />
        {ok && props.existing.length > 0 && (
          <label class="row small">
            <input type="checkbox" checked={skipExisting} onChange={(e) => setSkipExisting(e.currentTarget.checked)} />
            Ignorar itens que já estão na lista ({ok.items.length - toAdd.length})
          </label>
        )}
        <button class="btn primary" disabled={!toAdd.length} onClick={() => props.onImport(toAdd)}>
          Adicionar {toAdd.length || ''} itens
        </button>
      </div>
    </Sheet>
  )
}
