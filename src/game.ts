// Lógica de la partida que no depende de React: reconstruir posiciones, resultado, PGN y recuentos.
import { Chess } from 'chess.js'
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

/** Posición tras las primeras `upTo` jugadas (todas si no se indica). Las que no encajen se ignoran. */
export function replay(moves: string[], upTo = moves.length): Chess {
  const chess = new Chess()
  for (const san of moves.slice(0, upTo)) {
    try {
      chess.move(san)
    } catch {
      break
    }
  }
  return chess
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
export function buildPgn(opts: { moves: string[]; white: string; black: string; notes?: Notes; date?: Date }): string {
  const { moves, white, black, notes = {}, date = new Date() } = opts
  const result = resultOf(replay(moves))
  const day = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`
  const headers = [
    ['Event', 'Partida en Xess'],
    ['Site', 'Xess'],
    ['Date', day],
    ['Round', '-'],
    ['White', white],
    ['Black', black],
    ['Result', result],
  ].map(([key, value]) => `[${key} "${pgnText(value)}"]`)

  const tokens: string[] = []
  let afterComment = false
  moves.forEach((san, ply) => {
    if (ply % 2 === 0) tokens.push(`${ply / 2 + 1}.`)
    else if (afterComment) tokens.push(`${Math.floor(ply / 2) + 1}...`)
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

/** Recuento por color de lo que han hecho los modelos en la partida. */
export function sideStats(notes: Notes): Record<Color, SideStats> {
  const empty = (): SideStats => ({ moves: 0, retries: 0, seconds: 0, input: 0, output: 0, cost: null, estimated: false })
  const out = { w: empty(), b: empty() }
  for (const [ply, note] of Object.entries(notes)) {
    const side = out[Number(ply) % 2 === 0 ? 'w' : 'b']
    side.moves++
    side.retries += note.attempts - 1
    side.seconds += note.seconds
    side.input += note.usage?.input ?? 0
    side.output += note.usage?.output ?? 0
    if (note.usage?.cost != null) side.cost = (side.cost ?? 0) + note.usage.cost
    if (note.usage?.estimated) side.estimated = true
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
