import { COLORS } from './doc'

const KEY = 'lista:me'

export interface Me {
  name: string
  color: string
}

export function loadMe(): Me | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? 'null')
    return v && typeof v.name === 'string' && v.name ? v : null
  } catch {
    return null
  }
}

export function saveMe(name: string): Me {
  const prev = loadMe()
  const me = { name: name.trim().slice(0, 30), color: prev?.color ?? COLORS[1 + Math.floor(Math.random() * (COLORS.length - 1))] }
  localStorage.setItem(KEY, JSON.stringify(me))
  return me
}
