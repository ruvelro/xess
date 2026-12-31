// De evaluaciones del motor a algo que se entienda: precisión de cada jugada, errores y medias por
// color. Las fórmulas son las que usa Lichess, para que los números se parezcan a los que la gente conoce.
import { sideAt, type Color } from '../game'

/** Valor (en centipeones) con el que se representa un mate: mate en n = MATE − n. */
export const MATE = 10000

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value))

/** Probabilidad de ganar (0–100) de quien tiene `cp` centipeones de ventaja. */
export function winPercent(cp: number): number {
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * clamp(cp, -1000, 1000))) - 1)
}

/** Precisión (0–100) de una jugada según cuánta probabilidad de ganar se dejó. */
export function moveAccuracy(before: number, after: number): number {
  const lost = Math.max(0, before - after)
  return clamp(103.1668100711649 * Math.exp(-0.04354415386753951 * lost) - 3.166924740191411 + 1, 0, 100)
}

export type Mark = '' | '?!' | '?' | '??'

export interface Grade {
  /** Probabilidad de ganar perdida con la jugada, en puntos sobre 100. */
  loss: number
  /** Centipeones perdidos (con las ventajas decisivas recortadas a ±10 peones). */
  cpLoss: number
  accuracy: number
  /** Imprecisión, error o error grave. */
  mark: Mark
}

/**
 * Nota de cada jugada a partir de la evaluación (para las blancas) de la posición anterior y la
 * posterior. `evals[i]` es la posición tras `i` jugadas; las que falten dejan sin nota.
 */
export function gradeMoves(evals: (number | undefined)[], start?: string): (Grade | undefined)[] {
  const grades: (Grade | undefined)[] = []
  for (let ply = 0; ply + 1 < evals.length; ply++) {
    const before = evals[ply]
    const after = evals[ply + 1]
    if (before === undefined || after === undefined) {
      grades.push(undefined)
      continue
    }
    const sign = sideAt(ply, start) === 'w' ? 1 : -1
    const loss = Math.max(0, winPercent(sign * before) - winPercent(sign * after))
    grades.push({
      loss,
      cpLoss: Math.max(0, sign * (clamp(before, -1000, 1000) - clamp(after, -1000, 1000))),
      accuracy: moveAccuracy(winPercent(sign * before), winPercent(sign * after)),
      mark: loss >= 15 ? '??' : loss >= 10 ? '?' : loss >= 5 ? '?!' : '',
    })
  }
  return grades
}

export interface SideSummary {
  moves: number
  /** Media de la precisión de sus jugadas; null si aún no hay ninguna evaluada. */
  accuracy: number | null
  /** Centipeones perdidos de media por jugada. */
  acpl: number | null
  inaccuracies: number
  mistakes: number
  blunders: number
}

export function summarize(grades: (Grade | undefined)[], start?: string): Record<Color, SideSummary> {
  const empty = (): SideSummary => ({ moves: 0, accuracy: null, acpl: null, inaccuracies: 0, mistakes: 0, blunders: 0 })
  const out = { w: empty(), b: empty() }
  const totals = { w: { accuracy: 0, cp: 0 }, b: { accuracy: 0, cp: 0 } }
  grades.forEach((grade, ply) => {
    if (!grade) return
    const color = sideAt(ply, start)
    const side = out[color]
    side.moves++
    totals[color].accuracy += grade.accuracy
    totals[color].cp += grade.cpLoss
    if (grade.mark === '?!') side.inaccuracies++
    else if (grade.mark === '?') side.mistakes++
    else if (grade.mark === '??') side.blunders++
  })
  for (const color of ['w', 'b'] as const) {
    if (!out[color].moves) continue
    out[color].accuracy = totals[color].accuracy / out[color].moves
    out[color].acpl = totals[color].cp / out[color].moves
  }
  return out
}

/** «+0.4», «−1.2» o «#3» (mate en 3 para las blancas; «#−3», para las negras; «#» a secas, mate ya dado). */
export function formatEval(cp: number): string {
  if (Math.abs(cp) === MATE) return '#'
  if (Math.abs(cp) > MATE - 1000) return `#${cp < 0 ? '−' : ''}${MATE - Math.abs(cp)}`
  const pawns = cp / 100
  return `${pawns > 0 ? '+' : pawns < 0 ? '−' : ''}${Math.abs(pawns).toFixed(1)}`
}

/** Lo que dice el motor de una posición, en las palabras de sus líneas `info … score …`. */
export function parseScore(line: string): number | null {
  const match = /\bscore (cp|mate) (-?\d+)/.exec(line)
  if (!match) return null
  const value = Number(match[2])
  if (match[1] === 'cp') return clamp(value, -(MATE - 1000), MATE - 1000)
  return value >= 0 ? MATE - value : -(MATE + value)
}
