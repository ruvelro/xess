// Herramientas MCP para que un asistente (Claude, ChatGPT u otro cliente MCP)
// juegue la partida compartida sin manejar la página.
import { createRequire } from 'node:module'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

// Una sola versión: la del paquete.
const { version } = createRequire(import.meta.url)('../package.json')

function numbered(moves) {
  return moves.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ${san}` : san)).join(' ') || '(none yet)'
}

function describe(state, note = '') {
  const over = state.status !== 'playing'
  const lines = [
    note,
    over
      ? `Game over: ${state.status}${state.status === 'checkmate' ? ` (${state.turn === 'white' ? 'black' : 'white'} wins)` : ''}.`
      : `Turn: ${state.turn}${state.check ? ' (in check)' : ''}.`,
    `Players: white = ${state.seats?.white ?? 'unclaimed'}, black = ${state.seats?.black ?? 'unclaimed'}.`,
    `Moves so far: ${numbered(state.moves)}`,
    `FEN: ${state.fen}`,
    `Board (white at the bottom, uppercase = white):\n${state.board}`,
    over ? '' : `Legal moves for ${state.turn}: ${state.legalMoves.join(', ')}`,
  ]
  return { content: [{ type: 'text', text: lines.filter(Boolean).join('\n') }] }
}

const color = z.enum(['white', 'black']).describe('The side you are playing.')

/**
 * @param backend acceso a la partida: `state()`, `join(color, name)`, `seat(token)`, `move(text, token, comment)`,
 *   `leave(token)`, `reset(token)` y `wait(color, seconds)`.
 */
export function buildMcpServer(backend) {
  const server = new McpServer(
    { name: 'xess', version },
    {
      instructions:
        'Xess is a chess board shared with a person watching in a browser and possibly another assistant playing the other side. Ask which color you play if you were not told. First call join_game once to claim that color; it returns a seat token that only you hold. Then, on each of your turns: call wait_for_turn with your color, read the position, and call make_move with your seat token (add a short comment about your idea if you like). Keep going until the game is over. Never claim or play the other color.',
    },
  )

  server.registerTool(
    'get_game',
    {
      title: 'Ver la partida',
      description: 'Current position of the shared chess game: whose turn it is, moves played, FEN, a text board and the legal moves.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => describe(await backend.state()),
  )

  server.registerTool(
    'join_game',
    {
      title: 'Reclamar color',
      description:
        'Claim a color in the shared chess game before playing. Returns a seat token: keep it and pass it to make_move. Fails if that color is already claimed by someone else; then tell the person instead of taking the other color.',
      inputSchema: {
        color,
        name: z.string().max(40).describe('Who you are, shown next to the board, e.g. "Claude" or "ChatGPT".'),
      },
    },
    async ({ color: mine, name }) => {
      const joined = await backend.join(mine, name)
      if (joined.error) {
        return { ...describe(joined.state, `${mine} is already claimed by ${joined.name ?? 'another player'}. Tell the person; they can free the seat from the page.`), isError: true }
      }
      return describe(joined.state, `You play ${mine}. Your seat token is ${joined.seat} — pass it as "seat" to make_move and do not share it.`)
    },
  )

  server.registerTool(
    'make_move',
    {
      title: 'Mover',
      description:
        'Play a move for the color you claimed with join_game. Use standard algebraic notation ("Nf3", "exd5", "O-O", "e8=Q") or coordinates ("g1f3"). Fails if it is not your turn or the move is illegal; the reply then lists the legal moves.',
      inputSchema: {
        seat: z.string().describe('The seat token join_game gave you.'),
        move: z.string().describe('The move, e.g. "Nf3".'),
        comment: z
          .string()
          .max(500)
          .optional()
          .describe('Optional: one or two sentences about the idea behind the move, shown to the person next to the board and saved in the PGN.'),
      },
    },
    async ({ seat, move, comment }) => {
      const mine = await backend.seat(seat)
      const before = await backend.state()
      if (!mine) return { ...describe(before, 'That seat token is not valid (the seat may have been freed). Call join_game to claim your color.'), isError: true }
      if (before.status === 'playing' && before.turn !== mine) {
        return { ...describe(before, `It is ${before.turn}'s turn, not yours. Call wait_for_turn first.`), isError: true }
      }
      const result = await backend.move(move, seat, comment)
      if (result.error) return { ...describe(result.state, `"${move}" is not legal in this position.`), isError: true }
      return describe(result.state, `Played ${result.state.moves.at(-1)}.`)
    },
  )

  server.registerTool(
    'leave_game',
    {
      title: 'Dejar el color',
      description: 'Give up the color you claimed so someone else can take it. Only when the person asks you to stop playing.',
      inputSchema: { seat: z.string().describe('The seat token join_game gave you.') },
    },
    async ({ seat }) => {
      const left = await backend.leave(seat)
      return describe(left.state, left.color ? `You no longer play ${left.color}.` : 'That seat token was not in use.')
    },
  )

  server.registerTool(
    'wait_for_turn',
    {
      title: 'Esperar turno',
      description:
        'Wait until it is your turn (or the game ends) and return the position. Returns after timeout_seconds at the latest; if it is still not your turn, call it again.',
      inputSchema: {
        color,
        timeout_seconds: z.number().min(1).max(50).optional().describe('How long to wait, 30 by default.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ color: mine, timeout_seconds }) => {
      const state = await backend.wait(mine, timeout_seconds ?? 30)
      const note =
        state.status !== 'playing' ? '' : state.turn === mine ? 'It is your turn.' : 'Still waiting for the opponent; call wait_for_turn again.'
      return describe(state, note)
    },
  )

  server.registerTool(
    'new_game',
    {
      title: 'Partida nueva',
      description: 'Discard the current shared game and set up the starting position. Only do this when the person asks for a new game.',
      inputSchema: {
        seat: z.string().optional().describe('Your seat token from join_game. Required once any color is claimed.'),
      },
      annotations: { destructiveHint: true },
    },
    async ({ seat }) => {
      const result = await backend.reset(seat)
      if (result.error) {
        return { ...describe(result.state, 'A color is claimed, so starting a new game needs the seat token of a player. Pass yours, or ask the person to restart from the page.'), isError: true }
      }
      return describe(result.state, 'New game started.')
    },
  )

  return server
}

/** Acceso a la partida de una app Xess que ya está en marcha, por su API HTTP. */
export function httpBackend(base) {
  const call = async (path, body) => {
    const res = await fetch(base + path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined)
    return res.json()
  }
  return {
    state: () => call('/api/game'),
    async move(text, seat, comment) {
      const body = await call('/api/game/move', { move: text, seat, comment })
      return body.error ? { error: body.code ?? 'illegal', state: body } : { state: body }
    },
    async join(mine, name) {
      const { seat, color: _color, error, code, ...state } = await call('/api/game/join', { color: mine, name })
      return error ? { error: code, name: state.seats?.[mine], state } : { seat, color: mine, state }
    },
    async leave(seat) {
      const { color: left, ...state } = await call('/api/game/leave', { seat })
      return { color: left, state }
    },
    seat: async (seat) => (await call('/api/game/seat', { seat })).color,
    async reset(seat) {
      const body = await call('/api/game/reset', { seat })
      return body.error ? { error: body.code ?? 'seat', state: body } : { state: body }
    },
    wait: (mine, seconds) => call(`/api/game/wait?color=${mine}&timeout=${seconds}`),
  }
}
