import type * as Y from 'yjs'
import { useState } from 'preact/hooks'
import { presetStatuses } from './actions'
import { COLORS, PRESETS, setStatuses, uid, type Item, type Status } from './doc'
import { Icon } from './icons'
import { Sheet, toast } from './ui'

export function StatusEditor(props: { doc: Y.Doc; statuses: Status[]; items: Item[]; onClose: () => void }) {
  const [draft, setDraft] = useState<Status[]>(() => props.statuses.map((s) => ({ ...s })))
  const count = (id: string) => props.items.filter((i) => i.status === id).length

  const patch = (i: number, p: Partial<Status>) => setDraft(draft.map((s, j) => (j === i ? { ...s, ...p } : s)))
  const move = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= draft.length) return
    const next = [...draft]
    ;[next[i], next[j]] = [next[j], next[i]]
    setDraft(next)
  }

  /** Ao aplicar um preset, tenta manter itens no status equivalente (por id ou rótulo). */
  function applyPreset(k: keyof typeof PRESETS) {
    const next = presetStatuses(k)
    // reaproveita ids atuais quando o rótulo coincide, para não perder o status dos itens
    for (const n of next) {
      const same = draft.find((d) => d.label.toLowerCase() === n.label.toLowerCase())
      if (same) n.id = same.id
    }
    setDraft(next)
  }

  const labels = draft.map((s) => s.label.trim().toLowerCase())
  const invalid =
    !draft.length || labels.some((l) => !l) || new Set(labels).size !== labels.length || !draft.some((s) => !s.final)

  function save() {
    // itens de status removidos: finais vão para o primeiro status final, os outros para o primeiro
    const firstFinal = draft.find((s) => s.final)?.id
    const remap: Record<string, string> = {}
    for (const old of props.statuses)
      if (!draft.some((d) => d.id === old.id)) remap[old.id] = old.final && firstFinal ? firstFinal : draft[0].id
    setStatuses(
      props.doc,
      draft.map((s) => ({ ...s, label: s.label.trim().slice(0, 24) })),
      remap,
    )
    toast('Status atualizados')
    props.onClose()
  }

  return (
    <Sheet title="Configurar status" onClose={props.onClose}>
      <div class="stack">
        <div class="row wrap">
          <span class="small muted">Modelos:</span>
          {(Object.keys(PRESETS) as (keyof typeof PRESETS)[]).map((k) => (
            <button key={k} class="btn small" onClick={() => applyPreset(k)}>
              {PRESETS[k].name}
            </button>
          ))}
        </div>

        <ol class="status-edit">
          {draft.map((s, i) => (
            <li key={s.id}>
              <button
                class="swatch"
                style={{ background: s.color }}
                aria-label="Trocar cor"
                onClick={() => patch(i, { color: COLORS[(COLORS.indexOf(s.color) + 1) % COLORS.length] })}
              />
              <input value={s.label} maxLength={24} onInput={(e) => patch(i, { label: e.currentTarget.value })} />
              <label class="small final-toggle" title="Conta como concluído">
                <input type="checkbox" checked={s.final} onChange={(e) => patch(i, { final: e.currentTarget.checked })} />
                conclui
              </label>
              <div class="row tight">
                <button class="icon-btn" aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)}>
                  <Icon name="chevron" size={18} class="rot-up" />
                </button>
                <button class="icon-btn" aria-label="Descer" disabled={i === draft.length - 1} onClick={() => move(i, 1)}>
                  <Icon name="chevron" size={18} class="rot-down" />
                </button>
                <button
                  class="icon-btn del"
                  aria-label="Remover status"
                  disabled={draft.length <= 1}
                  onClick={() => setDraft(draft.filter((_, j) => j !== i))}
                >
                  <Icon name="trash" size={18} />
                </button>
              </div>
              {count(s.id) > 0 && <span class="small muted count">{count(s.id)} {count(s.id) === 1 ? 'item' : 'itens'}</span>}
            </li>
          ))}
        </ol>

        <button
          class="btn"
          onClick={() =>
            setDraft([...draft, { id: uid(), label: '', color: COLORS[draft.length % COLORS.length], final: false }])
          }
        >
          Novo status
        </button>

        <p class="muted small">
          O primeiro status é o padrão para itens novos. Itens de status removidos vão para o primeiro status (ou para
          o primeiro “conclui”, se já estavam concluídos). Com exatamente 2 status, tocar no círculo alterna entre eles.
        </p>
        {invalid && (
          <p class="error small">Cada status precisa de um nome único, e ao menos um não pode ser “conclui”.</p>
        )}
        <button class="btn primary" disabled={invalid} onClick={save}>
          Salvar
        </button>
      </div>
    </Sheet>
  )
}
