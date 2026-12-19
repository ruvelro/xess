// Herramientas MCP para que un asistente (Claude, ChatGPT u otro cliente MCP)
// juegue la partida compartida sin manejar la página.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'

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
    `Moves so far: ${numbered(state.moves)}`,
    `FEN: ${state.fen}`,
    `Board (white at the bottom, uppercase = white):\n${state.board}`,
    over ? '' : `Legal moves for ${state.turn}: ${state.legalMoves.join(', ')}`,
  ]
  return { content: [{ type: 'text', text: lines.filter(Boolean).join('\n') }] }
}

const color = z.enum(['white', 'black']).describe('The side you are playing.')

/**
 * @param backend acceso a la partida: `state()`, `move(text)`, `reset()` y `wait(color, seconds)`.
 */
export function buildMcpServer(backend) {
  const server = new McpServer(
    { name: 'xess', version: '0.1.0' },
    {
      instructions:
        'Xess is a chess board shared with a person watching in a browser and possibly another assistant playing the other side. Ask which color you play if you were not told. On each of your turns: call wait_for_turn with your color, read the position, then call make_move. Keep going until the game is over.',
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
    'make_move',
    {
      title: 'Mover',
      description:
        'Play a move for your color in the shared chess game. Use standard algebraic notation ("Nf3", "exd5", "O-O", "e8=Q") or coordinates ("g1f3"). Fails if it is not your turn or the move is illegal; the reply then lists the legal moves.',
      inputSchema: { color, move: z.string().describe('The move, e.g. "Nf3".') },
    },
    async ({ color: mine, move }) => {
      const before = await backend.state()
      if (before.status === 'playing' && before.turn !== mine) {
        return { ...describe(before, `It is ${before.turn}'s turn, not yours. Call wait_for_turn first.`), isError: true }
      }
      const result = await backend.move(move)
      if (result.error) return { ...describe(result.state, `"${move}" is not legal in this position.`), isError: true }
      return describe(result.state, `Played ${result.state.moves.at(-1)}.`)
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
      inputSchema: {},
      annotations: { destructiveHint: true },
    },
    async () => describe(await backend.reset(), 'New game started.'),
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
    async move(text) {
      const body = await call('/api/game/move', { move: text })
      return body.error ? { error: body.error, state: body } : { state: body }
    },
    reset: () => call('/api/game/reset', {}),
    wait: (mine, seconds) => call(`/api/game/wait?color=${mine}&timeout=${seconds}`),
  }
}
