import { describe, expect, it } from 'vitest'
import { buildPgn, formatCost, formatTokens, formatUsage, replay, resultOf, sideStats, statusText } from '../src/game'

const FOOLS_MATE = ['f3', 'e5', 'g4', 'Qh4#']

describe('replay', () => {
  it('reconstruye la posición y permite pararse antes', () => {
    expect(replay(['e4', 'e5']).history()).toEqual(['e4', 'e5'])
    expect(replay(['e4', 'e5', 'Nf3'], 1).fen()).toContain(' b ')
  })

  it('ignora lo que no encaja en vez de fallar', () => {
    expect(replay(['e4', 'Ke8', 'd4']).history()).toEqual(['e4'])
  })
})

describe('resultado y estado', () => {
  it('distingue mate, partida en curso y tablas', () => {
    expect(resultOf(replay(FOOLS_MATE))).toBe('0-1')
    expect(statusText(replay(FOOLS_MATE))).toBe('Jaque mate. Ganan las negras.')
    expect(resultOf(replay(['e4']))).toBe('*')
    expect(statusText(replay(['e4']))).toBe('Juegan las negras')
    const repeated = ['Nf3', 'Nf6', 'Ng1', 'Ng8', 'Nf3', 'Nf6', 'Ng1', 'Ng8']
    expect(resultOf(replay(repeated))).toBe('1/2-1/2')
    expect(statusText(replay(repeated))).toBe('Tablas por triple repetición.')
  })
})

describe('buildPgn', () => {
  const date = new Date(2026, 11, 23)

  it('lleva jugadores, fecha, resultado y jugadas', () => {
    const pgn = buildPgn({ moves: FOOLS_MATE, white: 'Humano', black: 'Modelo "X"', date })
    expect(pgn).toContain('[White "Humano"]')
    expect(pgn).toContain('[Black "Modelo \\"X\\""]')
    expect(pgn).toContain('[Date "2026.12.23"]')
    expect(pgn).toContain('[Result "0-1"]')
    expect(pgn.trimEnd().endsWith('1. f3 e5 2. g4 Qh4# 0-1')).toBe(true)
  })

  it('mete lo que dijo el modelo como comentario y retoma la numeración', () => {
    const notes = { 0: { comment: 'Abro {raro}\ncon f3', thinking: '', seconds: 1, attempts: 1 } }
    const pgn = buildPgn({ moves: ['f3', 'e5'], white: 'A', black: 'B', notes, date })
    expect(pgn).toContain('1. f3 {Abro raro con f3} 1... e5 *')
  })

  it('lo que genera lo vuelve a leer chess.js', async () => {
    const { Chess } = await import('chess.js')
    const notes = { 1: { comment: 'Respondo en el centro', thinking: '', seconds: 2, attempts: 1 } }
    const chess = new Chess()
    chess.loadPgn(buildPgn({ moves: ['e4', 'e5', 'Nf3'], white: 'A', black: 'B', notes, date }))
    expect(chess.history()).toEqual(['e4', 'e5', 'Nf3'])
  })

  it('no pasa de 80 caracteres por línea', () => {
    const moves = Array.from({ length: 20 }, () => ['Nf3', 'Nf6', 'Ng1', 'Ng8']).flat()
    const body = buildPgn({ moves, white: 'A', black: 'B', date }).split('\n\n')[1]
    expect(Math.max(...body.split('\n').map((l) => l.length))).toBeLessThanOrEqual(80)
  })
})

describe('recuentos', () => {
  it('suma por color jugadas, fallos, tiempo, tokens y coste', () => {
    const stats = sideStats({
      0: { comment: '', thinking: '', seconds: 4, attempts: 1, usage: { input: 100, output: 20, cost: 0.01 } },
      1: { comment: '', thinking: '', seconds: 9, attempts: 3, usage: { input: 500, output: 80 } },
      2: { comment: '', thinking: '', seconds: 6, attempts: 2, usage: { input: 150, output: 30, cost: 0.02, estimated: true } },
    })
    expect(stats.w).toEqual({ moves: 2, retries: 1, seconds: 10, input: 250, output: 50, cost: 0.03, estimated: true })
    expect(stats.b).toEqual({ moves: 1, retries: 2, seconds: 9, input: 500, output: 80, cost: null, estimated: false })
  })

  it('da formato a tokens y coste', () => {
    expect(formatTokens(950)).toBe('950')
    expect(formatTokens(1234)).toBe('1.2k')
    expect(formatTokens(45_600)).toBe('46k')
    expect(formatTokens(2_500_000)).toBe('2.50M')
    expect(formatCost(0.0042)).toBe('$0.0042')
    expect(formatCost(1.5)).toBe('$1.50')
    expect(formatUsage({ input: 1200, output: 300, cost: 0.5 })).toBe('1.2k → 300 tokens · $0.50')
    expect(formatUsage({ input: 1200, output: 300, cost: 0.5, estimated: true })).toBe('1.2k → 300 tokens · ≈ $0.50')
    expect(formatUsage({ input: 0, output: 0 })).toBe('')
    expect(formatUsage(undefined)).toBe('')
  })
})
