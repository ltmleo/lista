/**
 * Sessão de uma lista: Y.Doc + log de alterações assinadas + sala P2P.
 *
 * Por que um LOG de updates assinados (e não só o estado Yjs)?
 * Qualquer peer — inclusive um de leitura — repassa dados. Se ele repassasse
 * um estado mesclado, não haveria como provar quem o produziu. Repassando
 * os updates originais com a assinatura do editor, todo receptor verifica
 * cada pedaço independentemente de quem entregou.
 */
import * as Y from 'yjs'
import { joinRoom } from 'trystero'
import type { Room, UserState } from 'trystero'
import { b64u, fromB64u, roomSecret, sha256, sign, verify, type ListKeys, type Role } from './crypto'
import { deleteList, getEntries, getList, putEntries, putList, type Entry } from './store'
import { getItems, getStatuses, getTitle } from './doc'

const APP_ID = 'ltmleo-lista-v1'
const REMOTE = Symbol('remote')

/** Relays próprios (opcional): localStorage 'lista:relays' = "wss://a,wss://b". */
function customRelays(): string[] | undefined {
  try {
    const v = localStorage.getItem('lista:relays')
    const urls = v?.split(',').map((s) => s.trim()).filter((s) => /^wss?:\/\//.test(s))
    return urls?.length ? urls : undefined
  } catch {
    return undefined
  }
}
const LOAD = Symbol('load')

export interface Presence {
  name: string
  color: string
  role: Role
}

export interface Participant extends Presence {
  id: string
  self: boolean
}

type WireEntry = { u: string; s: string }

export async function entryId(u: Uint8Array): Promise<string> {
  return b64u((await sha256(u)).slice(0, 16))
}

/** Verifica e devolve apenas as entradas válidas (assinadas pelo editor da lista). */
export async function verifyEntries(
  keys: Pick<ListKeys, 'listId' | 'verifyKey'>,
  wire: WireEntry[],
  known: Set<string>,
): Promise<Entry[]> {
  const out: Entry[] = []
  for (const w of wire) {
    let u: Uint8Array, s: Uint8Array
    try {
      u = fromB64u(w.u)
      s = fromB64u(w.s)
    } catch {
      continue
    }
    const id = await entryId(u)
    if (known.has(id)) continue
    if (!(await verify(keys.verifyKey, s, u))) continue
    known.add(id)
    out.push({ listId: keys.listId, id, u, s })
  }
  return out
}

export class ListSession {
  readonly doc = new Y.Doc()
  readonly keys: ListKeys
  private ids = new Set<string>()
  private entries: Entry[] = []
  private room: Room | null = null
  private presence: UserState<Presence> | null = null
  private sendHave: ((ids: string[], target: string) => Promise<void>) | null = null
  private sendEnts: ((e: WireEntry[], target?: string) => Promise<void>) | null = null
  private signQueue: Promise<void> = Promise.resolve()
  private listeners = new Set<() => void>()
  private metaTimer: ReturnType<typeof setTimeout> | undefined
  private me: Presence
  private selfId = ''
  private closed = false
  peers = 0
  online = typeof navigator === 'undefined' ? true : navigator.onLine

  constructor(keys: ListKeys, me: Omit<Presence, 'role'>) {
    this.keys = keys
    this.me = { ...me, role: keys.role }
    this.doc.on('update', (u: Uint8Array, origin: unknown) => {
      if (origin !== REMOTE && origin !== LOAD) this.onLocalUpdate(u)
      this.scheduleMeta()
      this.emit()
    })
  }

  get canEdit() {
    return this.keys.role === 'editor' && this.online
  }

  get hasData() {
    return this.ids.size > 0
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  private emit() {
    for (const fn of this.listeners) fn()
  }

  async start(): Promise<void> {
    this.entries = await getEntries(this.keys.listId)
    for (const e of this.entries) this.ids.add(e.id)
    if (this.entries.length) {
      this.doc.transact(() => {
        for (const e of this.entries) Y.applyUpdate(this.doc, e.u, LOAD)
      }, LOAD)
    }
    this.emit()
    // registra na tela inicial já ao abrir o link, mesmo antes de sincronizar
    if (!(await getList(this.keys.listId))) await this.saveMeta()

    window.addEventListener('online', this.onNet)
    window.addEventListener('offline', this.onNet)
    await this.join()
  }

  private onNet = () => {
    this.online = navigator.onLine
    this.emit()
  }

  private async join() {
    const urls = customRelays()
    const room = joinRoom(
      {
        appId: APP_ID,
        password: await roomSecret(this.keys.pub),
        ...(urls && { relayConfig: { urls, redundancy: urls.length } }),
      },
      this.keys.listId,
    )
    this.room = room

    const have = room.makeAction<string[]>('have')
    const ents = room.makeAction<WireEntry[]>('ents')
    this.sendHave = (ids, target) => have.send(ids, { target })
    this.sendEnts = (e, target) => ents.send(e, { target: target ?? null })

    have.onMessage((theirIds, { peerId }) => {
      if (!Array.isArray(theirIds)) return
      const theirs = new Set(theirIds)
      const missing = this.entries.filter((e) => !theirs.has(e.id))
      if (missing.length) void this.sendEnts!(missing.map(toWire), peerId)
    })

    ents.onMessage(async (wire) => {
      if (!Array.isArray(wire) || this.closed) return
      const fresh = await verifyEntries(this.keys, wire, this.ids)
      if (!fresh.length || this.closed) return
      this.entries.push(...fresh)
      await putEntries(fresh)
      this.doc.transact(() => {
        for (const e of fresh) Y.applyUpdate(this.doc, e.u, REMOTE)
      }, REMOTE)
    })

    room.onPeerJoin(({ peerId }) => {
      this.peers = Object.keys(room.getPeers()).length
      void this.sendHave!([...this.ids], peerId)
      this.emit()
    })
    room.onPeerLeave(() => {
      this.peers = Object.keys(room.getPeers()).length
      this.emit()
    })

    this.presence = room.makeUserState<Presence>('presence', this.me, {
      maxBytes: 512,
      validate: (p) => !!p && typeof p.name === 'string' && p.name.length <= 40,
    })
    this.presence.onChange(() => this.emit())
    // o initialValue é só padrão local: é o set() que publica a presença para os peers
    void this.presence.set(this.me)
    room.getSelf().then((s) => {
      this.selfId = s.userId
      this.emit()
    })
  }

  participants(): Participant[] {
    const all = this.presence?.getAll() ?? {}
    const list: Participant[] = [{ ...this.me, id: this.selfId || 'self', self: true }]
    for (const [id, p] of Object.entries(all)) {
      if (id === this.selfId || !p) continue
      const meta = this.presence!.getMeta(id)
      if (meta && !meta.online) continue
      list.push({ id, name: p.name, color: p.color, role: p.role === 'editor' ? 'editor' : 'viewer', self: false })
    }
    return list
  }

  setMe(p: Omit<Presence, 'role'>) {
    this.me = { ...p, role: this.keys.role }
    void this.presence?.set(this.me)
    this.emit()
  }

  private onLocalUpdate(u: Uint8Array) {
    const key = this.keys.signKey
    if (!key) return // leitor: alteração local é ignorada (a UI já bloqueia)
    this.signQueue = this.signQueue.then(async () => {
      const s = await sign(key, u)
      const e: Entry = { listId: this.keys.listId, id: await entryId(u), u, s }
      if (this.ids.has(e.id)) return
      this.ids.add(e.id)
      this.entries.push(e)
      await putEntries([e])
      void this.sendEnts?.([toWire(e)])
    })
  }

  /** Throttle com borda inicial: salva já (sobrevive a fechar a aba) e no máx. 1x a cada 400ms. */
  private metaDirty = false
  private scheduleMeta() {
    if (this.metaTimer !== undefined) {
      this.metaDirty = true
      return
    }
    void this.saveMeta()
    this.metaTimer = setTimeout(() => {
      this.metaTimer = undefined
      if (this.metaDirty) {
        this.metaDirty = false
        this.scheduleMeta()
      }
    }, 400)
  }

  async saveMeta() {
    if (this.closed) return
    const final = new Set(getStatuses(this.doc).filter((s) => s.final).map((s) => s.id))
    const items = getItems(this.doc)
    const prev = await getList(this.keys.listId)
    await putList({
      listId: this.keys.listId,
      // nunca rebaixa um token de editor salvo para o de leitura
      token: prev?.token?.startsWith('e') ? prev.token : (this.keys.editorToken ?? this.keys.viewerToken),
      title: getTitle(this.doc) || prev?.title || 'Lista sem nome',
      total: items.length,
      done: items.filter((i) => final.has(i.status)).length,
      updatedAt: Date.now(),
    })
  }

  /** Remove a lista deste aparelho (os outros participantes mantêm a cópia deles). */
  async forget() {
    this.closed = true
    clearTimeout(this.metaTimer)
    await this.signQueue
    await deleteList(this.keys.listId)
  }

  async destroy() {
    if (this.metaDirty && !this.closed) await this.saveMeta()
    this.closed = true
    clearTimeout(this.metaTimer)
    window.removeEventListener('online', this.onNet)
    window.removeEventListener('offline', this.onNet)
    await this.signQueue
    await this.room?.leave()
    this.doc.destroy()
    this.listeners.clear()
  }
}

const toWire = (e: Entry): WireEntry => ({ u: b64u(e.u), s: b64u(e.s) })
