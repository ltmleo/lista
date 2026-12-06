/**
 * Controle de acesso sem servidor.
 *
 * Cada lista tem um par de chaves ECDSA P-256:
 *  - link de LEITURA carrega só a chave pública  -> verifica edições
 *  - link de EDITOR carrega também a privada      -> assina edições
 * Peers descartam qualquer alteração sem assinatura válida, então quem
 * tem só o link de leitura não consegue alterar a lista de ninguém.
 */

const subtle = globalThis.crypto.subtle
const ALG = { name: 'ECDSA', namedCurve: 'P-256' } as const
const SIGN = { name: 'ECDSA', hash: 'SHA-256' } as const

export type Role = 'editor' | 'viewer'

export interface ListKeys {
  listId: string
  role: Role
  /** chave pública crua (65 bytes, formato não comprimido) */
  pub: Uint8Array
  verifyKey: CryptoKey
  signKey: CryptoKey | null
  editorToken: string | null
  viewerToken: string
}

// ---------- base64url ----------
export function b64u(bytes: Uint8Array): string {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export function fromB64u(str: string): Uint8Array {
  const s = str.replace(/-/g, '+').replace(/_/g, '/')
  const bin = atob(s + '='.repeat((4 - (s.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out
}

export async function sha256(data: Uint8Array | string): Promise<Uint8Array> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data
  return new Uint8Array(await subtle.digest('SHA-256', bytes as BufferSource))
}

// ---------- tokens ----------
// viewer: "r" + b64u(pub[65])
// editor: "e" + b64u(d[32] + pub[65])
const PUB_LEN = 65
const D_LEN = 32

export async function createListKeys(): Promise<ListKeys> {
  const pair = await subtle.generateKey(ALG, true, ['sign', 'verify'])
  const jwk = await subtle.exportKey('jwk', pair.privateKey)
  const pub = new Uint8Array(await subtle.exportKey('raw', pair.publicKey))
  const d = fromB64u(jwk.d!)
  const raw = new Uint8Array(D_LEN + PUB_LEN)
  raw.set(d, 0)
  raw.set(pub, D_LEN)
  return parseToken('e' + b64u(raw))
}

export async function parseToken(token: string): Promise<ListKeys> {
  const kind = token[0]
  let raw: Uint8Array
  try {
    raw = fromB64u(token.slice(1))
  } catch {
    throw new Error('Link inválido')
  }

  let pub: Uint8Array
  let d: Uint8Array | null = null
  if (kind === 'r' && raw.length === PUB_LEN) pub = raw
  else if (kind === 'e' && raw.length === D_LEN + PUB_LEN) {
    d = raw.slice(0, D_LEN)
    pub = raw.slice(D_LEN)
  } else throw new Error('Link inválido')

  if (pub[0] !== 4) throw new Error('Link inválido')

  const x = b64u(pub.slice(1, 33))
  const y = b64u(pub.slice(33, 65))
  const verifyKey = await subtle.importKey(
    'jwk',
    { kty: 'EC', crv: 'P-256', x, y, ext: true },
    ALG,
    true,
    ['verify'],
  )
  const signKey = d
    ? await subtle.importKey(
        'jwk',
        { kty: 'EC', crv: 'P-256', x, y, d: b64u(d), ext: true },
        ALG,
        false,
        ['sign'],
      )
    : null

  const listId = b64u((await sha256(pub)).slice(0, 12))
  const viewerToken = 'r' + b64u(pub)
  return {
    listId,
    role: d ? 'editor' : 'viewer',
    pub,
    verifyKey,
    signKey,
    editorToken: d ? token : null,
    viewerToken,
  }
}

/** Senha do canal P2P: derivada da chave pública, logo todo participante a conhece
 *  mas os relays públicos (que só veem o roomId) não. */
export async function roomSecret(pub: Uint8Array): Promise<string> {
  const p = new Uint8Array(PUB_LEN + 4)
  p.set(pub)
  p.set(new TextEncoder().encode('room'), PUB_LEN)
  return b64u(await sha256(p))
}

export async function sign(key: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
  return new Uint8Array(await subtle.sign(SIGN, key, data as BufferSource))
}

export async function verify(key: CryptoKey, sig: Uint8Array, data: Uint8Array): Promise<boolean> {
  try {
    return await subtle.verify(SIGN, key, sig as BufferSource, data as BufferSource)
  } catch {
    return false
  }
}
