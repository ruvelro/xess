// Lógica de la partida que no depende de React: reconstruir posiciones, resultado, PGN y recuentos.
import { Chess, DEFAULT_POSITION, validateFen } from 'chess.js'
import type { Usage } from './ai/types'

export type Color = 'w' | 'b'

/** Lo que dejó un modelo al hacer una jugada. La clave es el número de medio movimiento (0 = primera de blancas). */
export interface Note {
  comment: string
  thinking: string
  seconds: number
  attempts: number
  usage?: Usage
}
export type Notes = Record<number, Note>

/** Con qué color y en qué número de jugada empieza una partida (la normal o una posición dada en FEN). */
export function firstMove(start?: string) {
  const parts = (start || DEFAULT_POSITION).split(/\s+/)
  return { black: parts[1] === 'b', number: Number(parts[5]) || 1 }
}

/** Color que hace el medio movimiento `ply` (0 = el primero de la partida). */
export function sideAt(ply: number, start?: string): Color {
  return (ply + (firstMove(start).black ? 1 : 0)) % 2 === 0 ? 'w' : 'b'
}

/** Número de jugada del medio movimiento `ply`. */
export function moveNumber(ply: number, start?: string): number {
  const first = firstMove(start)
  return first.number + Math.floor((ply + (first.black ? 1 : 0)) / 2)
}

/** «12.» para las blancas y «12…» para las negras. */
export const moveLabel = (ply: number, start?: string) =>
  `${moveNumber(ply, start)}${sideAt(ply, start) === 'w' ? '.' : '…'}`

/** Jugadas numeradas en una línea: «1. e4 e5 2. Nf3». */
export function movetext(moves: string[], start?: string): string {
  return moves
    .map((san, ply) =>
      sideAt(ply, start) === 'w' ? `${moveNumber(ply, start)}. ${san}` : ply === 0 ? `${moveNumber(ply, start)}... ${san}` : san,
    )
    .join(' ')
}

/** Posición tras las primeras `upTo` jugadas (todas si no se indica). Las que no encajen se ignoran. */
export function replay(moves: string[], upTo = moves.length, start?: string): Chess {
  let chess: Chess
  try {
    chess = new Chess(start || DEFAULT_POSITION)
  } catch {
    chess = new Chess()
  }
  for (const san of moves.slice(0, upTo)) {
    try {
      chess.move(san)
    } catch {
      break
    }
  }
  return chess
}

/**
 * Lee lo que el jugador pegue como punto de partida: un FEN (se empieza desde esa posición) o un
 * PGN (se sigue desde donde acaba). Vacío es la posición inicial; null, que no se entiende.
 */
export function parsePosition(text: string): { start?: string; moves: string[] } | null {
  const value = text.trim()
  if (!value) return { moves: [] }
  if (validateFen(value).ok) {
    try {
      new Chess(value)
      return { start: value, moves: [] }
    } catch {
      return null
    }
  }
  try {
    const chess = new Chess()
    chess.loadPgn(value)
    const headers = chess.getHeaders()
    const moves = chess.history()
    const start = headers.FEN && headers.SetUp !== '0' ? headers.FEN : undefined
    if (!moves.length && !start) return null
    // Las jugadas tienen que poder repetirse tal cual desde el punto de partida.
    if (replay(moves, moves.length, start).history().length !== moves.length) return null
    return { start, moves }
  } catch {
    return null
  }
}

export type Result = '1-0' | '0-1' | '1/2-1/2' | '*'

export function resultOf(chess: Chess): Result {
  if (chess.isCheckmate()) return chess.turn() === 'w' ? '0-1' : '1-0'
  if (chess.isGameOver()) return '1/2-1/2'
  return '*'
}

export function statusText(chess: Chess): string {
  const turn = chess.turn()
  if (chess.isCheckmate()) return `Jaque mate. Ganan las ${turn === 'w' ? 'negras' : 'blancas'}.`
  if (chess.isStalemate()) return 'Tablas por ahogado.'
  if (chess.isThreefoldRepetition()) return 'Tablas por triple repetición.'
  if (chess.isInsufficientMaterial()) return 'Tablas por material insuficiente.'
  if (chess.isDraw()) return 'Tablas por la regla de los 50 movimientos.'
  return `Juegan las ${turn === 'w' ? 'blancas' : 'negras'}${chess.isCheck() ? ' · jaque' : ''}`
}

const pgnText = (value: string) => value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
// Un comentario PGN acaba en la primera llave de cierre y no admite saltos de línea con sentido.
const pgnComment = (value: string) => value.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim()

/** PGN completo: quién jugaba, resultado y lo que dijo cada modelo como comentario de su jugada. */
export function buildPgn(opts: { moves: string[]; white: string; black: string; notes?: Notes; date?: Date; start?: string }): string {
  const { moves, white, black, notes = {}, date = new Date(), start } = opts
  const result = resultOf(replay(moves, moves.length, start))
  const day = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
  const headers = [
    ['Event', 'Partida en Xess'],
    ['Site', 'Xess'],
    ['Date', day],
    ['Round', '-'],
    ['White', white],
    ['Black', black],
    ['Result', result],
    ...(start ? [['SetUp', '1'], ['FEN', start]] : []),
  ].map(([key, value]) => `[${key} "${pgnText(value)}"]`)

  const tokens: string[] = []
  let afterComment = false
  moves.forEach((san, ply) => {
    if (sideAt(ply, start) === 'w') tokens.push(`${moveNumber(ply, start)}.`)
    else if (afterComment || ply === 0) tokens.push(`${moveNumber(ply, start)}...`)
    tokens.push(san)
    const comment = pgnComment(notes[ply]?.comment ?? '')
    afterComment = !!comment
    if (comment) tokens.push(`{${comment}}`)
  })
  tokens.push(result)

  // Líneas de 80 caracteres como mucho, como pide el formato.
  const lines: string[] = []
  let line = ''
  for (const token of tokens) {
    if (line && line.length + 1 + token.length > 80) {
      lines.push(line)
      line = token
    } else line = line ? `${line} ${token}` : token
  }
  if (line) lines.push(line)
  return `${headers.join('\n')}\n\n${lines.join('\n')}\n`
}

export interface SideStats {
  moves: number
  /** Respuestas que no traían una jugada legal y hubo que pedir de nuevo. */
  retries: number
  seconds: number
  input: number
  output: number
  /** null si ningún movimiento trajo coste. */
  cost: number | null
  /** Parte del coste es una estimación por precio de lista. */
  estimated: boolean
}

/**
 * Recuento por color de lo que han hecho los modelos en la partida. `lost` es lo gastado en
 * respuestas que no acabaron en jugada (errores, tiempo agotado, pausas): cuenta en tokens y coste.
 */
export function sideStats(notes: Notes, start?: string, lost: Partial<Record<Color, Usage>> = {}): Record<Color, SideStats> {
  const empty = (): SideStats => ({ moves: 0, retries: 0, seconds: 0, input: 0, output: 0, cost: null, estimated: false })
  const out = { w: empty(), b: empty() }
  for (const [ply, note] of Object.entries(notes)) {
    const side = out[sideAt(Number(ply), start)]
    side.moves++
    side.retries += note.attempts - 1
    side.seconds += note.seconds
    side.input += note.usage?.input ?? 0
    side.output += note.usage?.output ?? 0
    if (note.usage?.cost != null) side.cost = (side.cost ?? 0) + note.usage.cost
    if (note.usage?.estimated) side.estimated = true
  }
  for (const color of ['w', 'b'] as const) {
    const usage = lost[color]
    if (!usage) continue
    out[color].input += usage.input
    out[color].output += usage.output
    if (usage.cost != null) out[color].cost = (out[color].cost ?? 0) + usage.cost
    if (usage.estimated) out[color].estimated = true
  }
  return out
}

export function formatTokens(n: number): string {
  if (n < 1000) return String(n)
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)}k`
  return `${(n / 1_000_000).toFixed(2)}M`
}

export function formatCost(usd: number, estimated = false): string {
  return `${estimated ? '≈ ' : ''}$${usd < 0.01 ? usd.toFixed(4) : usd.toFixed(2)}`
}

export function formatUsage(usage: Usage | undefined): string {
  if (!usage || (!usage.input && !usage.output)) return ''
  const tokens = `${formatTokens(usage.input)} → ${formatTokens(usage.output)} tokens`
  return usage.cost != null ? `${tokens} · ${formatCost(usage.cost, usage.estimated)}` : tokens
}
