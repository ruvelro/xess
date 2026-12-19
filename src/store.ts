import type { ProviderId } from './ai'

export type Keys = Partial<Record<ProviderId, string>>

export type PlayerConfig =
  | { kind: 'human' }
  | { kind: 'ai'; provider: ProviderId; modelId: string; effort: string }

export interface Setup {
  w: PlayerConfig
  b: PlayerConfig
  giveLegalMoves: boolean
  /** Solo en la app local: la partida vive en el servidor y la ven todas las ventanas. */
  shared: boolean
}

const KEYS = 'xess.keys'
const SETUP = 'xess.setup'

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback
  } catch {
    return fallback
  }
}

export const loadKeys = () => read<Keys>(KEYS, {})
export const saveKeys = (keys: Keys) => localStorage.setItem(KEYS, JSON.stringify(keys))

export const loadSetup = () =>
  read<Setup>(SETUP, {
    w: { kind: 'human' },
    b: { kind: 'ai', provider: 'local', modelId: 'azar', effort: '' },
    giveLegalMoves: true,
    shared: false,
  })
export const saveSetup = (setup: Setup) => localStorage.setItem(SETUP, JSON.stringify(setup))
