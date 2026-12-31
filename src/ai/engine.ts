import { Chess } from 'chess.js'
import { loadProvider } from './index'
import { movetext } from '../game'
import type { ModelInfo, MoveSession, SessionOptions, Usage } from './types'

const MAX_ATTEMPTS = 3

export interface MoveRequest {
  apiKey: string
  model: ModelInfo
  effort: string
  fen: string
  history: string[]
  /** FEN desde el que empezó la partida, si no fue la posición inicial. */
  start?: string
  giveLegalMoves: boolean
  signal: AbortSignal
  onThinking: (delta: string) => void
  onText: (delta: string) => void
  onAttempt: (n: number) => void
  /** Para pruebas: sustituye al proveedor del modelo. */
  startSession?: (opts: SessionOptions) => MoveSession | Promise<MoveSession>
}

export interface MoveResult {
  san: string
  comment: string
  attempts: number
  usage: Usage
}

function systemPrompt(color: 'white' | 'black') {
  return `You are playing a serious game of chess as ${color}, against an opponent who chose to face you. Play the strongest move you can find.

On each turn you receive the current position as FEN plus the moves played so far. The FEN is the source of truth for where the pieces are.

Your reply is shown to your opponent next to the board, so keep it short: one or two sentences in Spanish about the idea behind your move, and then a final line in exactly this form:

MOVE: <your move>

Write the move in standard algebraic notation, for example "MOVE: Nf3", "MOVE: exd5", "MOVE: O-O" or "MOVE: e8=Q". The game only continues if that line contains a legal move.`
}

/** Intenta aplicar lo que haya escrito el modelo, en SAN o en coordenadas (e2e4). */
export function tryMove(fen: string, raw: string): string | null {
  const text = raw.replace(/[*`"'.,;!?]+$/g, '').replace(/^[*`"']+/, '')
  const chess = new Chess(fen)
  try {
    return chess.move(text).san
  } catch {
    /* quizá venga en coordenadas */
  }
  const uci = /^([a-h][1-8])-?([a-h][1-8])=?([qrbn])?$/i.exec(text)
  if (uci) {
    try {
      return chess.move({ from: uci[1].toLowerCase(), to: uci[2].toLowerCase(), promotion: uci[3]?.toLowerCase() }).san
    } catch {
      /* ilegal */
    }
  }
  return null
}

export function parseReply(reply: string) {
  // Entre la etiqueta y la jugada puede haber espacios y marcas de negrita o código.
  const matches = [...reply.matchAll(/MOVE:[\s*`_]*([^\s*`_]+)/gi)]
  const last = matches[matches.length - 1]
  if (!last) return { raw: null, comment: reply.trim() }
  return { raw: last[1], comment: reply.slice(0, last.index).trim() }
}

export async function requestMove(req: MoveRequest): Promise<MoveResult> {
  const chess = new Chess(req.fen)
  const color = chess.turn() === 'w' ? 'white' : 'black'
  const legal = chess.moves()
  const startSession = req.startSession ?? (await loadProvider(req.model.provider)).startSession
  const session = await startSession({
    apiKey: req.apiKey,
    model: req.model,
    effort: req.effort,
    system: systemPrompt(color),
    fen: req.fen,
    signal: req.signal,
  })

  let prompt = [
    `FEN: ${req.fen}`,
    `Moves so far: ${req.history.length ? movetext(req.history, req.start) : '(none, this is the first move)'}`,
    req.giveLegalMoves ? `Legal moves: ${legal.join(', ')}` : '',
    `It is ${color}'s turn. Your move.`,
  ]
    .filter(Boolean)
    .join('\n')

  try {
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      req.onAttempt(attempt)
      const reply = await session.send(prompt, { onThinking: req.onThinking, onText: req.onText })
      const { raw, comment } = parseReply(reply)
      const san = raw ? tryMove(req.fen, raw) : null
      if (san) return { san, comment, attempts: attempt, usage: { ...session.usage } }
      prompt = raw
        ? `"${raw}" is not a legal move in this position. The legal moves are: ${legal.join(', ')}. Choose one of them and end with the line "MOVE: <your move>".`
        : `I could not find the "MOVE: <your move>" line in your reply. Please answer again and end with it. The legal moves are: ${legal.join(', ')}.`
    }
    throw new Error(`El modelo no ha dado una jugada legal tras ${MAX_ATTEMPTS} intentos.`)
  } catch (err) {
    // Lo gastado en respuestas que no sirvieron también cuenta: viaja con el error.
    throw Object.assign(err instanceof Error ? err : new Error(String(err)), { usage: { ...session.usage } })
  }
}
