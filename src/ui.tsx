import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'
import { Icon } from './icons'

export function Sheet(props: { title: string; onClose: () => void; children: ComponentChildren }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && props.onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [props.onClose])
  return (
    <div class="backdrop" onClick={(e) => e.target === e.currentTarget && props.onClose()}>
      <div class="sheet" role="dialog" aria-modal="true" aria-label={props.title}>
        <div class="sheet-head">
          <h2>{props.title}</h2>
          <button class="icon-btn" aria-label="Fechar" onClick={props.onClose}>
            <Icon name="x" />
          </button>
        </div>
        <div class="sheet-body">{props.children}</div>
      </div>
    </div>
  )
}

export function Avatar(props: { name: string; color: string; viewer?: boolean; title?: string }) {
  const initials = props.name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('')
  return (
    <span class="avatar" style={{ background: props.color }} title={props.title ?? props.name}>
      {initials || '?'}
      {props.viewer && (
        <span class="avatar-badge">
          <Icon name="eye" size={10} label="somente leitura" />
        </span>
      )}
    </span>
  )
}

const rtf = new Intl.RelativeTimeFormat('pt-BR', { numeric: 'auto', style: 'short' })
export function relTime(ts: number): string {
  const s = Math.round((ts - Date.now()) / 1000)
  const abs = Math.abs(s)
  if (abs < 45) return 'agora'
  if (abs < 3600) return rtf.format(Math.round(s / 60), 'minute')
  if (abs < 86400) return rtf.format(Math.round(s / 3600), 'hour')
  return rtf.format(Math.round(s / 86400), 'day')
}

let toastSet: ((m: string | null) => void) | null = null
export function toast(msg: string) {
  toastSet?.(msg)
}
export function Toaster() {
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => {
    toastSet = setMsg
    return () => void (toastSet = null)
  }, [])
  useEffect(() => {
    if (!msg) return
    const t = setTimeout(() => setMsg(null), 2200)
    return () => clearTimeout(t)
  }, [msg])
  return msg ? (
    <div class="toast" role="status">
      {msg}
    </div>
  ) : null
}

export async function copyText(text: string, okMsg = 'Copiado!') {
  try {
    await navigator.clipboard.writeText(text)
    toast(okMsg)
  } catch {
    window.prompt('Copie o texto:', text)
  }
}

export async function shareOrCopy(url: string, title: string, text: string) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  await copyText(url, 'Link copiado!')
}
