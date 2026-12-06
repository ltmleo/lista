import { useEffect, useState } from 'preact/hooks'
import { Home } from './Home'
import { ListView } from './ListView'
import { loadMe, saveMe, type Me } from './prefs'
import { Toaster } from './ui'

export const listUrl = (token: string) => `${location.origin}${location.pathname}#/l/${token}`
export const go = (hash: string) => void (location.hash = hash)

/** Aceita um link completo ou só o token. */
export function tokenFromInput(input: string): string | null {
  const m = input.trim().match(/(?:#\/l\/)?([er][A-Za-z0-9_-]{80,})\s*$/)
  return m ? m[1] : null
}

function useHash() {
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const on = () => setHash(location.hash)
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  return hash
}

export function NameForm(props: { initial?: string; onSave: (me: Me) => void; cta?: string }) {
  const [name, setName] = useState(props.initial ?? '')
  return (
    <form
      class="stack"
      onSubmit={(e) => {
        e.preventDefault()
        if (name.trim()) props.onSave(saveMe(name))
      }}
    >
      <label class="field">
        <span>Como você quer aparecer para os outros?</span>
        <input
          autoFocus
          maxLength={30}
          value={name}
          placeholder="Seu nome ou apelido"
          onInput={(e) => setName(e.currentTarget.value)}
        />
      </label>
      <button class="btn primary" disabled={!name.trim()}>
        {props.cta ?? 'Continuar'}
      </button>
    </form>
  )
}

export function App() {
  const hash = useHash()
  const [me, setMe] = useState<Me | null>(loadMe)

  if (!me) {
    return (
      <main class="page center">
        <div class="card welcome">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width={56} height={56} />
          <h1>Lista</h1>
          <p class="muted">Listas compartilhadas em tempo real. Sem cadastro: quem tem o link participa.</p>
          <NameForm onSave={setMe} />
        </div>
      </main>
    )
  }

  const m = hash.match(/^#\/l\/([er][A-Za-z0-9_-]+)/)
  return (
    <>
      {m ? <ListView key={m[1]} token={m[1]} me={me} onMe={setMe} /> : <Home me={me} onMe={setMe} />}
      <Toaster />
    </>
  )
}
