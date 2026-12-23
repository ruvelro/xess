import type { ProviderId } from './ai'
import type { Notes } from './game'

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
  /** Segundos que puede tardar un modelo en una jugada; 0 = sin límite. */
  maxSeconds: number
  /** IA contra IA: se pausa sola cada tantas jugadas completas; 0 = nunca. */
  pauseEvery: number
}

/** Partida en curso contra modelos, para que sobreviva a recargar la página. */
export interface SavedGame {
  moves: string[]
  notes: Notes
}

const KEYS = 'xess.keys'
const SETUP = 'xess.setup'
const GAME = 'xess.game'

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? { ...fallback, ...JSON.parse(raw) } : fallback
  } catch {
    return fallback
  }
}

function write(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value))
    return true
  } catch {
    // Almacenamiento lleno o bloqueado: la app sigue, solo que sin recordar.
    return false
  }
}

export const loadKeys = () => read<Keys>(KEYS, {})
export const saveKeys = (keys: Keys) => void write(KEYS, keys)

export const loadSetup = () =>
  read<Setup>(SETUP, {
    w: { kind: 'human' },
    b: { kind: 'ai', provider: 'local', modelId: 'azar', effort: '' },
    giveLegalMoves: true,
    shared: false,
    maxSeconds: 600,
    pauseEvery: 40,
  })
export const saveSetup = (setup: Setup) => void write(SETUP, setup)

export function loadGame(): SavedGame | null {
  try {
    const saved = JSON.parse(localStorage.getItem(GAME) ?? 'null') as Partial<SavedGame> | null
    if (!saved || !Array.isArray(saved.moves) || !saved.moves.every((m) => typeof m === 'string')) return null
    return { moves: saved.moves, notes: saved.notes && typeof saved.notes === 'object' ? saved.notes : {} }
  } catch {
    return null
  }
}

export function saveGame(game: SavedGame) {
  if (write(GAME, game)) return
  // Lo que más ocupa es el razonamiento: si no cabe, se guarda la partida sin él.
  const light = Object.fromEntries(Object.entries(game.notes).map(([ply, note]) => [ply, { ...note, thinking: '' }]))
  write(GAME, { moves: game.moves, notes: light })
}

export const clearGame = () => localStorage.removeItem(GAME)
