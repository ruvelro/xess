import { describe, expect, it } from 'vitest'
import { parseReply, requestMove, tryMove, type MoveRequest } from '../src/ai/engine'
import type { MoveSession } from '../src/ai/types'

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'
const PROMOTION = '8/P7/8/8/8/8/8/k6K w - - 0 1'

describe('tryMove', () => {
  it('acepta notación algebraica y coordenadas', () => {
    expect(tryMove(START, 'Nf3')).toBe('Nf3')
    expect(tryMove(START, 'e2e4')).toBe('e4')
    expect(tryMove(START, 'g1-f3')).toBe('Nf3')
    expect(tryMove(START, 'E2E4')).toBe('e4')
  })

  it('quita adornos que los modelos añaden alrededor', () => {
    expect(tryMove(START, '**e4**')).toBe('e4')
    expect(tryMove(START, '`Nf3`.')).toBe('Nf3')
    expect(tryMove(START, '"e4"')).toBe('e4')
  })

  it('entiende las coronaciones', () => {
    expect(tryMove(PROMOTION, 'a8=Q')).toBe('a8=Q+')
    expect(tryMove(PROMOTION, 'a7a8n')).toBe('a8=N')
    expect(tryMove(PROMOTION, 'a7a8=r')).toBe('a8=R+')
  })

  it('rechaza lo ilegal y lo que no es una jugada', () => {
    expect(tryMove(START, 'e5')).toBeNull()
    expect(tryMove(START, 'e2e5')).toBeNull()
    expect(tryMove(START, 'hola')).toBeNull()
    expect(tryMove(START, '')).toBeNull()
  })
})

describe('parseReply', () => {
  it('separa el comentario de la jugada', () => {
    expect(parseReply('Controlo el centro.\nMOVE: e4')).toEqual({ raw: 'e4', comment: 'Controlo el centro.' })
  })

  it('se queda con la última línea MOVE y tolera negritas y minúsculas', () => {
    expect(parseReply('MOVE: d4 sería peor.\n**Move:** **Nf3**').raw).toBe('Nf3')
  })

  it('sin línea MOVE devuelve todo como comentario', () => {
    expect(parseReply('  No sé qué jugar. ')).toEqual({ raw: null, comment: 'No sé qué jugar.' })
  })
})

/** Sesión falsa que va devolviendo las respuestas dadas y apunta lo que se le pregunta. */
function scripted(replies: string[]) {
  const prompts: string[] = []
  const session: MoveSession = {
    usage: { input: 0, output: 0 },
    async send(text, cb) {
      prompts.push(text)
      session.usage.input += 10
      session.usage.output += 5
      const reply = replies[prompts.length - 1] ?? ''
      cb.onText(reply)
      return reply
    },
  }
  return { session, prompts }
}

function request(session: MoveSession, extra: Partial<MoveRequest> = {}): MoveRequest {
  return {
    apiKey: '',
    model: { id: 'falso', name: 'Falso', provider: 'local', efforts: [] },
    effort: '',
    fen: START,
    history: [],
    giveLegalMoves: true,
    signal: new AbortController().signal,
    onThinking: () => {},
    onText: () => {},
    onAttempt: () => {},
    startSession: () => session,
    ...extra,
  }
}

describe('requestMove', () => {
  it('devuelve la jugada, el comentario y el consumo', async () => {
    const { session, prompts } = scripted(['Abro con el peón de rey.\nMOVE: e4'])
    const result = await requestMove(request(session))
    expect(result).toEqual({ san: 'e4', comment: 'Abro con el peón de rey.', attempts: 1, usage: { input: 10, output: 5 } })
    expect(prompts[0]).toContain(`FEN: ${START}`)
    expect(prompts[0]).toContain('Legal moves: ')
    expect(prompts[0]).toContain("It is white's turn")
  })

  it('no da las jugadas legales si se pide que lea el tablero', async () => {
    const { session, prompts } = scripted(['MOVE: e4'])
    await requestMove(request(session, { giveLegalMoves: false }))
    expect(prompts[0]).not.toContain('Legal moves')
  })

  it('corrige al modelo cuando la jugada es ilegal o falta, y suma el consumo', async () => {
    const { session, prompts } = scripted(['MOVE: e5', 'Pienso en algo.', 'MOVE: Nf3'])
    const attempts: number[] = []
    const result = await requestMove(request(session, { onAttempt: (n) => attempts.push(n) }))
    expect(result.san).toBe('Nf3')
    expect(result.attempts).toBe(3)
    expect(result.usage).toEqual({ input: 30, output: 15 })
    expect(attempts).toEqual([1, 2, 3])
    expect(prompts[1]).toContain('"e5" is not a legal move')
    expect(prompts[2]).toContain('could not find the "MOVE: <your move>" line')
  })

  it('se rinde tras tres respuestas sin jugada legal', async () => {
    const { session, prompts } = scripted(['MOVE: e5', 'MOVE: e5', 'MOVE: e5', 'MOVE: e4'])
    await expect(requestMove(request(session))).rejects.toThrow('tras 3 intentos')
    expect(prompts).toHaveLength(3)
  })

  it('lo gastado en respuestas que no sirvieron viaja con el error', async () => {
    const { session } = scripted(['MOVE: e5', 'MOVE: e5', 'MOVE: e5'])
    const err = await requestMove(request(session)).catch((e) => e)
    expect(err.usage.input).toBeGreaterThan(0)
  })

  it('el rival sin IA siempre da una jugada legal', async () => {
    const result = await requestMove(request(scripted([]).session, { startSession: undefined }))
    expect(tryMove(START, result.san)).toBe(result.san)
  })
})
