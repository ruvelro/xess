import type { ProviderId, Usage } from './ai'
import type { Color, Notes, Result, SideStats } from './game'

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
  /** IA contra IA: partidas seguidas alternando colores; 1 = una sola. */
  games: number
  /** FEN o PGN desde el que empezar; vacío = posición inicial. */
  position: string
  /** Evaluar las jugadas con Stockfish. */
  analysis: boolean
}

/** Partida en curso contra modelos, para que sobreviva a recargar la página. */
export interface SavedGame {
  id: string
  /** FEN de partida si no es la posición inicial. */
  start?: string
  moves: string[]
  notes: Notes
  /** Gastado por color en respuestas que no acabaron en jugada. */
  lost: Partial<Record<Color, Usage>>
  /** En una serie: los colores van cambiados respecto a la configuración. */
  swapped: boolean
}

/** Partida terminada que se guarda para volver a verla. */
export interface HistoryGame {
  id: string
  date: number
  white: string
  black: string
  result: Result
  start?: string
  moves: string[]
  notes: Notes
}

export interface SeriesGame {
  id: string
  /** El primer participante (el que se configuró con blancas) jugó esta con negras. */
  swapped: boolean
  result: Result
  plies: number
  pgn: string
  stats: Record<Color, SideStats>
}

/** Varias partidas seguidas entre los mismos dos modelos. */
export interface Series {
  total: number
  games: SeriesGame[]
}

const KEYS = 'xess.keys'
const SETUP = 'xess.setup'
const GAME = 'xess.game'
const HISTORY = 'xess.history'
const SERIES = 'xess.series'
const HISTORY_MAX = 30
const PROVIDER_IDS: ProviderId[] = ['anthropic', 'openai', 'chatgpt', 'openrouter', 'local']

function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) ?? fallback : fallback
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

function remove(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {
    /* bloqueado: no había nada que borrar */
  }
}

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value)

export function loadKeys(): Keys {
  const saved = read<unknown>(KEYS, null)
  if (!isObject(saved)) return {}
  return Object.fromEntries(Object.entries(saved).filter(([id, key]) => PROVIDER_IDS.includes(id as ProviderId) && typeof key === 'string'))
}
export const saveKeys = (keys: Keys) => void write(KEYS, keys)

const DEFAULT_SETUP: Setup = {
  w: { kind: 'human' },
  b: { kind: 'ai', provider: 'local', modelId: 'azar', effort: '' },
  giveLegalMoves: true,
  shared: false,
  maxSeconds: 0,
  pauseEvery: 0,
  games: 1,
  position: '',
  analysis: false,
}

function player(value: unknown, fallback: PlayerConfig): PlayerConfig {
  if (!isObject(value)) return fallback
  if (value.kind === 'human') return { kind: 'human' }
  if (value.kind !== 'ai' || !PROVIDER_IDS.includes(value.provider as ProviderId)) return fallback
  return {
    kind: 'ai',
    provider: value.provider as ProviderId,
    modelId: typeof value.modelId === 'string' ? value.modelId : '',
    effort: typeof value.effort === 'string' ? value.effort : '',
  }
}

/** Lo guardado puede venir de otra versión o estar estropeado: se toma solo lo que tenga la forma esperada. */
export function loadSetup(): Setup {
  const saved = read<unknown>(SETUP, null)
  if (!isObject(saved)) return DEFAULT_SETUP
  const bool = (key: keyof Setup) => (typeof saved[key] === 'boolean' ? (saved[key] as boolean) : (DEFAULT_SETUP[key] as boolean))
  const count = (key: keyof Setup) =>
    typeof saved[key] === 'number' && Number.isFinite(saved[key]) && (saved[key] as number) >= 0
      ? (saved[key] as number)
      : (DEFAULT_SETUP[key] as number)
  return {
    w: player(saved.w, DEFAULT_SETUP.w),
    b: player(saved.b, DEFAULT_SETUP.b),
    giveLegalMoves: bool('giveLegalMoves'),
    shared: bool('shared'),
    maxSeconds: count('maxSeconds'),
    pauseEvery: count('pauseEvery'),
    games: Math.max(1, Math.round(count('games'))),
    position: typeof saved.position === 'string' ? saved.position : '',
    analysis: bool('analysis'),
  }
}
export const saveSetup = (setup: Setup) => void write(SETUP, setup)

const isMoves = (value: unknown): value is string[] => Array.isArray(value) && value.every((m) => typeof m === 'string')

export function loadGame(): SavedGame | null {
  const saved = read<unknown>(GAME, null)
  if (!isObject(saved) || !isMoves(saved.moves)) return null
  return {
    id: typeof saved.id === 'string' ? saved.id : newId(),
    start: typeof saved.start === 'string' ? saved.start : undefined,
    moves: saved.moves,
    notes: isObject(saved.notes) ? (saved.notes as Notes) : {},
    lost: isObject(saved.lost) ? (saved.lost as SavedGame['lost']) : {},
    swapped: saved.swapped === true,
  }
}

/** Lo que más ocupa es el razonamiento: sin él las partidas caben de sobra. */
const light = (notes: Notes): Notes =>
  Object.fromEntries(Object.entries(notes).map(([ply, note]) => [ply, { ...note, thinking: '' }]))

export function saveGame(game: SavedGame) {
  if (write(GAME, game)) return
  write(GAME, { ...game, notes: light(game.notes) })
}

export const clearGame = () => remove(GAME)

export const newId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export function loadHistory(): HistoryGame[] {
  const saved = read<unknown>(HISTORY, null)
  if (!Array.isArray(saved)) return []
  return saved.filter(
    (g): g is HistoryGame =>
      isObject(g) && typeof g.id === 'string' && isMoves(g.moves) && typeof g.white === 'string' && typeof g.black === 'string',
  )
}

function writeHistory(list: HistoryGame[]): HistoryGame[] {
  let kept = list.slice(0, HISTORY_MAX)
  // Si no cabe, se van cayendo las más antiguas.
  while (!write(HISTORY, kept) && kept.length) kept = kept.slice(0, -1)
  return kept
}

/** Guarda una partida terminada (o la actualiza si ya estaba) y devuelve la lista, de la más reciente a la más antigua. */
export function saveToHistory(game: HistoryGame): HistoryGame[] {
  const list = loadHistory()
  const previous = list.find((g) => g.id === game.id)
  const entry = { ...game, date: previous?.date ?? game.date, notes: light(game.notes) }
  return writeHistory([entry, ...list.filter((g) => g.id !== game.id)].sort((a, b) => b.date - a.date))
}

export const removeFromHistory = (id: string) => writeHistory(loadHistory().filter((g) => g.id !== id))

export function loadSeries(): Series | null {
  const saved = read<unknown>(SERIES, null)
  if (!isObject(saved) || typeof saved.total !== 'number' || !Array.isArray(saved.games)) return null
  return { total: saved.total, games: saved.games.filter((g) => isObject(g) && typeof g.id === 'string' && isObject(g.stats)) as SeriesGame[] }
}

export function saveSeries(series: Series | null) {
  if (series) write(SERIES, series)
  else remove(SERIES)
}
