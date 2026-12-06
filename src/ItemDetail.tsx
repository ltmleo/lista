import { useMemo, useState } from 'preact/hooks'
import type * as Y from 'yjs'
import { addComment, removeComment, removeItem, updateItem, type Item, type Status } from './doc'
import { Icon } from './icons'
import { AI_TARGETS, buildPrompt, parseSmartResponse, SmartParseError, type SmartResult } from './smart'
import { copyText, relTime, toast } from './ui'

/** Texto colado que parece a resposta da IA (e não um contexto curto). */
const looksLikeAnswer = (t: string) => t.length > 300 || (/[{[]/.test(t) && /"(top5|nome|produtos|criterios)"/i.test(t))

interface Props {
  doc: Y.Doc
  item: Item | undefined
  statuses: Status[]
  canEdit: boolean
  me: string
  onBack: () => void
}

export function ItemDetail(props: Props) {
  const { item } = props
  if (!item)
    return (
      <main class="page">
        <header class="topbar">
          <button class="icon-btn" aria-label="Voltar" onClick={props.onBack}>
            <Icon name="back" />
          </button>
        </header>
        <p class="empty muted">Este item não existe mais.</p>
      </main>
    )
  // remonta o formulário se outro item for aberto
  return <Detail key={item.id} {...props} item={item} />
}

function Detail({ doc, item, statuses, canEdit, me, onBack }: Props & { item: Item }) {
  // rascunho local: nada é gravado até tocar em "Salvar"
  const [text, setText] = useState(item.text)
  const [status, setStatus] = useState(item.status)
  const [smart, setSmart] = useState(item.kind === 'smart')
  const [context, setContext] = useState(item.context ?? '')
  const [answer, setAnswer] = useState('')

  const dirty =
    text.trim() !== item.text ||
    status !== item.status ||
    smart !== (item.kind === 'smart') ||
    context.trim() !== (item.context ?? '')
  const valid = text.trim().length > 0

  function save() {
    if (!dirty || !valid) return
    updateItem(
      doc,
      item.id,
      {
        text: text.trim().slice(0, 300),
        status,
        kind: smart ? 'smart' : undefined,
        context: smart && context.trim() ? context.trim().slice(0, 500) : undefined,
      },
      me,
    )
    toast('Item salvo')
  }

  function del() {
    if (!confirm(`Excluir “${item.text}”?`)) return
    removeItem(doc, item.id)
    onBack()
  }

  function back() {
    if (dirty && !confirm('Descartar alterações não salvas?')) return
    onBack()
  }

  const statusById = new Map(statuses.map((s) => [s.id, s]))

  return (
    <main class="page detail-page">
      <header class="topbar sticky">
        <button class="icon-btn" aria-label="Voltar" onClick={back}>
          <Icon name="back" />
        </button>
        <div class="title-wrap">
          <div class="eyebrow">{item.kind === 'smart' ? 'Smart item' : 'Item'}</div>
        </div>
      </header>

      <section class="section">
        {canEdit ? (
          <div class="stack">
            <label class="field">
              <span>{smart ? 'Produto' : 'Descrição'}</span>
              <input value={text} maxLength={300} onInput={(e) => setText(e.currentTarget.value)} />
            </label>

            <div class="field">
              <span>Status</span>
              <div class="status-pick">
                {statuses.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    class={status === s.id ? 'on' : ''}
                    style={{ '--c': s.color }}
                    aria-pressed={status === s.id}
                    onClick={() => setStatus(s.id)}
                  >
                    <i class="dot" />
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <label class="switch-row">
              <span>
                <Icon name="trophy" size={18} />
                <span>
                  <strong>Smart item</strong>
                  <span class="muted small block">Pesquisa um Top 5 com preço e link na sua IA</span>
                </span>
              </span>
              <input type="checkbox" role="switch" checked={smart} onChange={(e) => setSmart(e.currentTarget.checked)} />
            </label>

            {smart && (
              <label class="field">
                <span>Contexto da pesquisa (opcional)</span>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={context}
                  placeholder="Ex.: até R$ 600, para 4 pessoas, fácil de limpar"
                  onInput={(e) => setContext(e.currentTarget.value)}
                  onPaste={(e) => {
                    // resposta da IA colada no campo errado: desvia para "Cole a resposta"
                    const t = e.clipboardData?.getData('text') ?? ''
                    if (!looksLikeAnswer(t)) return
                    e.preventDefault()
                    if (item.kind !== 'smart') {
                      toast('Salve o item primeiro e cole a resposta no passo 2')
                      return
                    }
                    setAnswer(t)
                    toast('Resposta movida para o campo certo')
                    requestAnimationFrame(() =>
                      document.getElementById('smart-answer')?.scrollIntoView({ behavior: 'smooth', block: 'center' }),
                    )
                  }}
                />
              </label>
            )}

            <div class="row">
              <button class="btn danger-ghost" onClick={del}>
                <Icon name="trash" size={18} /> Excluir
              </button>
              <span class="grow" />
              {dirty && (
                <button
                  class="btn ghost"
                  onClick={() => {
                    setText(item.text)
                    setStatus(item.status)
                    setSmart(item.kind === 'smart')
                    setContext(item.context ?? '')
                  }}
                >
                  Desfazer
                </button>
              )}
              <button class="btn primary" disabled={!dirty || !valid} onClick={save}>
                Salvar
              </button>
            </div>
          </div>
        ) : (
          <div class="stack tight">
            <h1 class="detail-title">{item.text}</h1>
            <div class="row small">
              <span class="status-tag" style={{ '--c': statusById.get(item.status)?.color }}>
                <i class="dot" />
                {statusById.get(item.status)?.label}
              </span>
              <span class="muted">
                {item.by} · {relTime(item.at)}
              </span>
            </div>
            {item.context && <p class="muted small">{item.context}</p>}
          </div>
        )}
      </section>

      {item.kind === 'smart' && (
        <SmartPanel
          doc={doc}
          item={item}
          canEdit={canEdit}
          me={me}
          dirty={dirty}
          answer={answer}
          setAnswer={setAnswer}
        />
      )}

      <Comments doc={doc} item={item} canEdit={canEdit} me={me} />
    </main>
  )
}

// ---------------- Smart item ----------------

type AnswerState = { answer: string; setAnswer: (v: string) => void }

function SmartPanel(props: { doc: Y.Doc; item: Item; canEdit: boolean; me: string; dirty: boolean } & AnswerState) {
  const { item } = props
  const [redo, setRedo] = useState(false)
  // uma resposta desviada do campo Contexto também abre os passos
  const showSteps = props.canEdit && (!item.result || redo || !!props.answer)

  return (
    <section class="section">
      <h2 class="section-title">
        <Icon name="trophy" size={18} /> Top 5
      </h2>

      {showSteps && (
        <SmartSteps
          {...props}
          onSaved={() => {
            setRedo(false)
            props.setAnswer('')
          }}
          onCancel={
            item.result
              ? () => {
                  setRedo(false)
                  props.setAnswer('')
                }
              : undefined
          }
        />
      )}

      {!showSteps && !item.result && <p class="muted small">Ainda não pesquisado.</p>}

      {item.result && !showSteps && (
        <>
          <SmartResultView result={item.result} />
          {props.canEdit && (
            <div class="row">
              <button class="btn ghost" onClick={() => setRedo(true)}>
                <Icon name="refresh" size={18} /> Refazer pesquisa
              </button>
              <span class="grow" />
              <button
                class="btn danger-ghost"
                onClick={() => {
                  if (confirm('Remover o Top 5 deste item?')) updateItem(props.doc, item.id, { result: undefined }, props.me)
                }}
              >
                <Icon name="trash" size={18} /> Remover
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

function SmartSteps(
  props: {
    doc: Y.Doc
    item: Item
    me: string
    dirty: boolean
    onSaved: () => void
    onCancel?: () => void
  } & AnswerState,
) {
  const { answer, setAnswer } = props

  async function pasteFromClipboard() {
    try {
      const t = await navigator.clipboard.readText()
      if (!t.trim()) toast('A área de transferência está vazia')
      else setAnswer(t)
    } catch {
      toast('Sem permissão para colar: toque e segure no campo abaixo')
    }
  }
  const prompt = buildPrompt(props.item.text, props.item.context ?? '')
  const parsed = useMemo(() => {
    if (!answer.trim()) return null
    try {
      return parseSmartResponse(answer, props.me)
    } catch (e) {
      return e instanceof SmartParseError ? e : null
    }
  }, [answer])

  return (
    <div class="stack">
      {props.dirty && <p class="note">Salve o item antes: a pesquisa usa o produto e o contexto salvos.</p>}
      <ol class="steps">
        <li>
          <strong>Envie a pesquisa para a sua IA</strong>
          <div class="row wrap">
            <button class="btn" onClick={() => void copyText(prompt, 'Prompt copiado')}>
              <Icon name="copy" size={18} /> Copiar prompt
            </button>
            {AI_TARGETS.map((t) => (
              <a key={t.id} class="btn" href={t.url(prompt)} target="_blank" rel="noopener noreferrer">
                {t.label} <Icon name="link" size={16} />
              </a>
            ))}
          </div>
          <details class="small">
            <summary class="muted">Ver prompt</summary>
            <pre class="prompt">{prompt}</pre>
          </details>
        </li>
        <li>
          <strong>Traga a resposta de volta</strong>
          <p class="muted small">Na sua IA, copie a resposta inteira (ou só o bloco de código) e toque em Colar resposta.</p>
          <button class="btn" onClick={() => void pasteFromClipboard()}>
            <Icon name="paste" size={18} /> Colar resposta
          </button>
          <textarea
            id="smart-answer"
            rows={5}
            value={answer}
            placeholder="…ou cole aqui manualmente"
            onInput={(e) => setAnswer(e.currentTarget.value)}
          />
          {answer && (
            <p class="muted small">{answer.length.toLocaleString('pt-BR')} caracteres colados</p>
          )}
          {parsed instanceof Error && <pre class="error-box">{parsed.message}</pre>}
          {parsed && !(parsed instanceof Error) && (
            <p class={`small ${parsed.partial ? 'warn' : 'muted'}`}>
              <Icon name={parsed.partial ? 'alert' : 'check'} size={14} /> {parsed.products.length}{' '}
              {parsed.products.length === 1 ? 'produto reconhecido' : 'produtos reconhecidos'}
              {parsed.partial && ' — a resposta parece cortada; dá para salvar assim ou copiar de novo'}
            </p>
          )}
        </li>
      </ol>
      <div class="row">
        {props.onCancel && (
          <button class="btn ghost" onClick={props.onCancel}>
            Cancelar
          </button>
        )}
        <span class="grow" />
        <button
          class="btn primary"
          disabled={!parsed || parsed instanceof Error}
          onClick={() => {
            if (!parsed || parsed instanceof Error) return
            updateItem(props.doc, props.item.id, { result: parsed }, props.me)
            toast('Top 5 salvo')
            props.onSaved()
          }}
        >
          Salvar resultado
        </button>
      </div>
    </div>
  )
}

export function SmartResultView({ result }: { result: SmartResult }) {
  return (
    <div class="stack">
      {result.criteria.length > 0 && (
        <div class="criteria">
          <div class="label-row">
            <Icon name="criteria" size={16} /> O que avaliar
          </div>
          <ul>
            {result.criteria.map((c) => (
              <li key={c}>{c}</li>
            ))}
          </ul>
        </div>
      )}

      <ol class="products">
        {result.products.map((p) => (
          <li key={p.rank} class="product">
            <div class="product-head">
              <span class="rank">{p.rank}</span>
              <strong>{p.name}</strong>
            </div>
            <dl>
              {p.price && (
                <div>
                  <dt>
                    <Icon name="tag" size={16} label="Preço" />
                  </dt>
                  <dd class="price">{p.price}</dd>
                </div>
              )}
              {(p.store || p.url) && (
                <div>
                  <dt>
                    <Icon name="store" size={16} label="Loja" />
                  </dt>
                  <dd>
                    {p.url ? (
                      <a href={p.url} target="_blank" rel="noopener noreferrer nofollow" class="ext">
                        {p.store || new URL(p.url).hostname.replace(/^www\./, '')}
                        <Icon name="link" size={14} />
                      </a>
                    ) : (
                      p.store
                    )}
                  </dd>
                </div>
              )}
              {p.why && (
                <div>
                  <dt>
                    <Icon name="why" size={16} label="Por que está no Top 5" />
                  </dt>
                  <dd>{p.why}</dd>
                </div>
              )}
              {p.highlights.length > 0 && (
                <div>
                  <dt>
                    <Icon name="plusCircle" size={16} label="Destaques" />
                  </dt>
                  <dd>{p.highlights.join(' · ')}</dd>
                </div>
              )}
              {p.caution && (
                <div>
                  <dt>
                    <Icon name="alert" size={16} label="Ponto de atenção" />
                  </dt>
                  <dd>{p.caution}</dd>
                </div>
              )}
            </dl>
          </li>
        ))}
      </ol>
      <p class="muted small">
        Pesquisado por {result.by} · {relTime(result.at)}.
        {result.partial && ' Resposta veio incompleta.'} Preços e links vêm da IA: confira antes de comprar.
      </p>
    </div>
  )
}

// ---------------- Comentários ----------------

function Comments(props: { doc: Y.Doc; item: Item; canEdit: boolean; me: string }) {
  const [text, setText] = useState('')
  const comments = props.item.comments ?? []
  return (
    <section class="section">
      <h2 class="section-title">
        <Icon name="comment" size={18} /> Comentários {comments.length > 0 && <span class="count">{comments.length}</span>}
      </h2>
      {comments.length === 0 && <p class="muted small">Nenhum comentário.</p>}
      <ul class="comments">
        {comments.map((c) => (
          <li key={c.id}>
            <div class="comment-head">
              <strong>{c.by}</strong>
              <span class="muted">{relTime(c.at)}</span>
              {props.canEdit && c.by === props.me && (
                <button
                  class="icon-btn sm"
                  aria-label="Apagar comentário"
                  onClick={() => confirm('Apagar este comentário?') && removeComment(props.doc, props.item.id, c.id)}
                >
                  <Icon name="trash" size={16} />
                </button>
              )}
            </div>
            <p>{c.text}</p>
          </li>
        ))}
      </ul>
      {props.canEdit && (
        <div class="stack tight">
          <textarea
            rows={2}
            maxLength={1000}
            value={text}
            placeholder="Escreva um comentário"
            onInput={(e) => setText(e.currentTarget.value)}
          />
          <div class="row">
            <span class="grow" />
            <button
              class="btn primary"
              disabled={!text.trim()}
              onClick={() => {
                addComment(props.doc, props.item.id, text.trim(), props.me)
                setText('')
              }}
            >
              Comentar
            </button>
          </div>
        </div>
      )}
    </section>
  )
}
