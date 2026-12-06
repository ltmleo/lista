import { useEffect, useMemo, useReducer, useRef, useState } from 'preact/hooks'
import { go, listUrl, NameForm } from './App'
import { parseToken } from './crypto'
import {
  addItems,
  getItems,
  getStatuses,
  getTitle,
  removeItemsByStatus,
  setTitle,
  toText,
  updateItem,
  type Item,
  type Status,
} from './doc'
import { ParsePreview } from './Home'
import { Icon } from './icons'
import { ItemDetail } from './ItemDetail'
import { norm, ParseError, parseList } from './parser'
import type { Me } from './prefs'
import { ListSession } from './sync'
import { StatusEditor } from './StatusEditor'
import { Avatar, copyText, relTime, shareOrCopy, Sheet, toast } from './ui'

type SheetKind = 'share' | 'menu' | 'import' | 'statuses' | 'me' | 'people' | 'rename' | { item: string } | null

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

let openedFromList = false

export function ListView(props: { token: string; itemId: string | null; me: Me; onMe: (m: Me) => void }) {
  const { session, error } = useSession(props.token, props.me)
  const [sheet, setSheet] = useState<SheetKind>(null)
  const [filter, setFilter] = useState<string | null>(null)
  const [hideDone, setHideDone] = useState(false)
  const [draft, setDraft] = useState('')
  const [smartMode, setSmartMode] = useState(false)
  const [importText, setImportText] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  if (error)
    return (
      <main class="page center">
        <div class="stack">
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
  const canEdit = session.canEdit
  const name = props.me.name

  if (props.itemId) {
    return (
      <ItemDetail
        doc={doc}
        item={items.find((i) => i.id === props.itemId)}
        statuses={statuses}
        canEdit={canEdit}
        me={name}
        onBack={() => {
          if (openedFromList) {
            openedFromList = false
            history.back()
          } else location.replace(`#/l/${props.token}`)
        }}
      />
    )
  }

  const title = getTitle(doc)
  const byId = new Map(statuses.map((s) => [s.id, s]))
  const finalIds = new Set(statuses.filter((s) => s.final).map((s) => s.id))
  const done = items.filter((i) => finalIds.has(i.status)).length
  const isEditor = session.keys.role === 'editor'
  const people = session.participants()

  const visible = items
    .filter((i) => (filter ? i.status === filter : true))
    .filter((i) => !(hideDone && !filter && finalIds.has(i.status)))
    // concluídos descem, o resto mantém a ordem de inserção
    .sort((a, b) => Number(finalIds.has(a.status)) - Number(finalIds.has(b.status)))

  const openItem = (id: string) => {
    openedFromList = true
    go(`/l/${props.token}/i/${id}`)
  }

  function add(e: Event) {
    e.preventDefault()
    const text = draft.trim()
    if (!text || !canEdit) return
    const [id] = addItems(doc, [{ text, status: statuses[0].id, ...(smartMode && { kind: 'smart' as const }) }], name)
    setDraft('')
    if (smartMode) {
      setSmartMode(false)
      openItem(id)
    } else inputRef.current?.focus()
  }

  function onStatusTap(it: Item) {
    if (!canEdit) return
    if (statuses.length === 2) {
      const next = statuses.find((s) => s.id !== it.status) ?? statuses[0]
      updateItem(doc, it.id, { status: next.id }, name)
    } else setSheet({ item: it.id })
  }

  const conn = !session.online
    ? { cls: 'off', label: 'Offline · só consulta' }
    : session.peers === 0
      ? { cls: 'idle', label: 'Só você agora' }
      : { cls: 'on', label: `${session.peers + 1} online` }

  return (
    <main class={`page list-page ${canEdit ? 'with-bar' : ''}`}>
      <header class="topbar sticky">
        <button class="icon-btn" aria-label="Voltar" onClick={() => go('/')}>
          <Icon name="back" />
        </button>
        <div class="title-wrap">
          <h1 class="list-title ellipsis">{title || (session.hasData ? 'Lista sem nome' : 'Sincronizando…')}</h1>
          <div class="sub">
            {done} de {items.length} concluídos
          </div>
        </div>
        <button class="icon-btn" aria-label="Compartilhar" onClick={() => setSheet('share')}>
          <Icon name="share" />
        </button>
        <button class="icon-btn" aria-label="Mais opções" onClick={() => setSheet('menu')}>
          <Icon name="more" />
        </button>
      </header>

      <button class="presence" onClick={() => setSheet('people')} aria-label="Quem está na lista">
        <span class="avatars">
          {people.slice(0, 5).map((p) => (
            <Avatar key={p.id} name={p.name} color={p.color} viewer={p.role === 'viewer'} />
          ))}
          {people.length > 5 && <span class="avatar more">+{people.length - 5}</span>}
        </span>
        <span class={`conn ${conn.cls}`}>
          {conn.cls === 'off' ? <Icon name="wifiOff" size={14} /> : <i />}
          {conn.label}
        </span>
      </button>

      {!isEditor && (
        <p class="note">
          <Icon name="eye" size={16} /> Somente leitura
        </p>
      )}
      {isEditor && !session.online && <p class="note warn">Sem conexão. A edição volta quando a internet voltar.</p>}
      {!session.hasData && (
        <p class="note">Aguardando alguém da lista ficar online para sincronizar. Mantenha esta tela aberta.</p>
      )}

      {items.length > 0 && (
        <nav class="filters" aria-label="Filtrar por status">
          <button class={filter === null ? 'on' : ''} onClick={() => setFilter(null)}>
            Todos <span>{items.length}</span>
          </button>
          {statuses.map((s) => (
            <button
              key={s.id}
              class={filter === s.id ? 'on' : ''}
              style={{ '--c': s.color }}
              onClick={() => setFilter(filter === s.id ? null : s.id)}
            >
              <i class="dot" />
              {s.label} <span>{items.filter((i) => i.status === s.id).length}</span>
            </button>
          ))}
          <label class="hide-done">
            <input type="checkbox" checked={hideDone} onChange={(e) => setHideDone(e.currentTarget.checked)} />
            Ocultar concluídos
          </label>
        </nav>
      )}

      <ul class="items">
        {visible.map((it) => {
          const st = byId.get(it.status) ?? statuses[0]
          const isFinal = finalIds.has(it.status)
          const nComments = it.comments?.length ?? 0
          return (
            <li key={it.id} class={`item ${isFinal ? 'final' : ''}`} style={{ '--c': st?.color }}>
              <button
                class="status-btn"
                disabled={!canEdit}
                aria-label={`Status: ${st?.label}${canEdit ? '. Alterar' : ''}`}
                onClick={() => onStatusTap(it)}
              >
                {isFinal && <Icon name="check" size={14} />}
              </button>
              <button class="item-main" onClick={() => openItem(it.id)}>
                <span class="item-text">{it.text}</span>
                <span class="item-meta">
                  {statuses.length > 2 && !isFinal && it.status !== statuses[0].id && (
                    <span class="st-label">{st?.label}</span>
                  )}
                  {it.kind === 'smart' && (
                    <span class={`meta-ic ${it.result ? 'ready' : ''}`} title={it.result ? 'Top 5 pronto' : 'Top 5 pendente'}>
                      <Icon name="trophy" size={14} />
                      {it.result ? 'Top 5' : 'pesquisar'}
                    </span>
                  )}
                  {nComments > 0 && (
                    <span class="meta-ic" title={`${nComments} comentários`}>
                      <Icon name="comment" size={14} />
                      {nComments}
                    </span>
                  )}
                  <span>
                    {it.by} · {relTime(it.at)}
                  </span>
                </span>
              </button>
              <Icon name="chevron" size={18} class="chev" />
            </li>
          )
        })}
      </ul>
      {session.hasData && !items.length && (
        <p class="empty muted">{canEdit ? 'Lista vazia. Adicione itens abaixo ou cole um texto.' : 'Lista vazia.'}</p>
      )}

      {canEdit && (
        <form class={`add-bar ${smartMode ? 'smart' : ''}`} onSubmit={add}>
          <button
            type="button"
            class={`icon-btn toggle ${smartMode ? 'on' : ''}`}
            aria-pressed={smartMode}
            aria-label="Smart item (Top 5)"
            title="Smart item: pesquisa Top 5"
            onClick={() => {
              setSmartMode(!smartMode)
              inputRef.current?.focus()
            }}
          >
            <Icon name="trophy" />
          </button>
          <input
            ref={inputRef}
            value={draft}
            maxLength={300}
            placeholder={smartMode ? 'Produto para o Top 5 (ex.: air fryer)' : 'Adicionar item'}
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
          <button class="btn primary add-btn" aria-label="Adicionar" disabled={!draft.trim()}>
            <Icon name="plus" />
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
                  {it?.status === s.id && <Icon name="check" size={18} class="push-right" />}
                </button>
              )
            })}
          </div>
        </Sheet>
      )}

      {sheet === 'share' && <ShareSheet session={session} title={title} onClose={() => setSheet(null)} />}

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
                <span class="muted small">{p.role === 'editor' ? 'Editor' : 'Leitor'}</span>
              </li>
            ))}
          </ul>
          <p class="muted small">Nomes são escolhidos por cada pessoa. Só aparece quem está com a lista aberta.</p>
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

      {sheet === 'rename' && (
        <RenameSheet
          initial={title}
          onClose={() => setSheet(null)}
          onSave={(t) => {
            setTitle(doc, t)
            setSheet(null)
          }}
        />
      )}

      {sheet === 'statuses' && (
        <StatusEditor doc={doc} statuses={statuses} items={items} onClose={() => setSheet(null)} />
      )}

      {sheet === 'me' && (
        <Sheet title="Seu nome" onClose={() => setSheet(null)}>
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
            {canEdit && (
              <button onClick={() => setSheet('rename')}>
                <Icon name="text" /> Renomear lista
              </button>
            )}
            {canEdit && (
              <button onClick={() => setSheet('import')}>
                <Icon name="paste" /> Colar itens
              </button>
            )}
            {canEdit && (
              <button onClick={() => setSheet('statuses')}>
                <Icon name="sliders" /> Configurar status
              </button>
            )}
            <button onClick={() => void copyText(toText(doc), 'Lista copiada como texto')}>
              <Icon name="copy" /> Copiar como texto
            </button>
            {canEdit && done > 0 && (
              <button
                onClick={() => {
                  if (!confirm(`Excluir ${done} itens concluídos?`)) return
                  removeItemsByStatus(doc, (s) => finalIds.has(s))
                  setSheet(null)
                }}
              >
                <Icon name="broom" /> Excluir concluídos
              </button>
            )}
            <button onClick={() => setSheet('me')}>
              <Icon name="user" /> Seu nome
            </button>
            <button
              class="danger"
              onClick={async () => {
                if (!confirm('Remover esta lista deste aparelho? Quem tem o link continua com ela.')) return
                await session.forget()
                go('/')
              }}
            >
              <Icon name="trash" /> Remover deste aparelho
            </button>
          </div>
        </Sheet>
      )}
    </main>
  )
}

function RenameSheet(props: { initial: string; onClose: () => void; onSave: (t: string) => void }) {
  const [v, setV] = useState(props.initial)
  const t = v.trim().slice(0, 80)
  return (
    <Sheet title="Renomear lista" onClose={props.onClose}>
      <form
        class="stack"
        onSubmit={(e) => {
          e.preventDefault()
          if (t && t !== props.initial) props.onSave(t)
        }}
      >
        <input autoFocus maxLength={80} value={v} onInput={(e) => setV(e.currentTarget.value)} />
        <button class="btn primary" disabled={!t || t === props.initial}>
          Salvar
        </button>
      </form>
    </Sheet>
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
