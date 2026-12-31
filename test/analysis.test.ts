import { describe, expect, it } from 'vitest'
import { MATE, formatEval, gradeMoves, moveAccuracy, parseScore, summarize, winPercent } from '../src/analysis/accuracy'

describe('evaluación', () => {
  it('convierte centipeones en probabilidad de ganar', () => {
    expect(winPercent(0)).toBe(50)
    expect(winPercent(300)).toBeGreaterThan(70)
    expect(winPercent(-300)).toBeCloseTo(100 - winPercent(300))
    expect(winPercent(MATE)).toBeCloseTo(winPercent(1000))
  })

  it('una jugada que no pierde nada es perfecta y una que lo pierde todo, nula', () => {
    expect(moveAccuracy(60, 60)).toBe(100)
    expect(moveAccuracy(60, 70)).toBe(100)
    expect(moveAccuracy(95, 5)).toBeLessThan(1)
  })

  it('lee las líneas del motor', () => {
    expect(parseScore('info depth 12 seldepth 15 score cp -17 nodes 97397 pv d7d6')).toBe(-17)
    expect(parseScore('info depth 5 score mate 3 pv a1a8')).toBe(MATE - 3)
    expect(parseScore('info depth 5 score mate -2 pv a1a8')).toBe(-(MATE - 2))
    expect(parseScore('info string hola')).toBeNull()
  })

  it('escribe la evaluación como se lee en un tablero', () => {
    expect(formatEval(40)).toBe('+0.4')
    expect(formatEval(-123)).toBe('−1.2')
    expect(formatEval(0)).toBe('0.0')
    expect(formatEval(MATE - 3)).toBe('#3')
    expect(formatEval(-(MATE - 1))).toBe('#−1')
  })
})

describe('notas de las jugadas', () => {
  // Blancas juegan bien, negras se dejan una pieza, blancas devuelven la ventaja, negras dan mate.
  const evals = [20, 25, 400, 0, -MATE]

  it('señala imprecisiones, errores y errores graves de quien movió', () => {
    const grades = gradeMoves(evals)
    expect(grades.map((g) => g?.mark)).toEqual(['', '??', '??', ''])
    expect(grades[0]?.accuracy).toBe(100)
    expect(grades[1]?.cpLoss).toBe(375)
    expect(gradeMoves([0, -60]).map((g) => g?.mark)).toEqual(['?!'])
    expect(gradeMoves([0, -120]).map((g) => g?.mark)).toEqual(['?'])
  })

  it('deja sin nota lo que aún no está evaluado', () => {
    expect(gradeMoves([0, undefined, 10])).toEqual([undefined, undefined])
  })

  it('resume por color, también si la partida empieza con negras', () => {
    const summary = summarize(gradeMoves(evals))
    expect(summary.w).toMatchObject({ moves: 2, blunders: 1 })
    expect(summary.b).toMatchObject({ moves: 2, blunders: 1 })
    expect(summary.w.accuracy).toBeLessThan(100)
    const black = '4k3/8/8/8/8/8/8/4K2R b K - 0 1'
    expect(summarize(gradeMoves([500, 900], black), black).b.moves).toBe(1)
    expect(summarize([]).w.accuracy).toBeNull()
  })
})
