import { useEffect, useMemo, useState } from 'react'
import { gradeMoves, summarize } from '../analysis/accuracy'
import { replay } from '../game'

// Una posición vale lo mismo en cualquier partida: lo ya evaluado no se vuelve a pedir.
const cache = new Map<string, number>()

/** Evaluación con Stockfish de todas las posiciones de la partida, según se van jugando. */
export function useAnalysis(moves: string[], start: string | undefined, enabled: boolean) {
  const [done, setDone] = useState(0)
  const [failed, setFailed] = useState(false)

  const fens = useMemo(() => {
    const chess = replay([], 0, start)
    const list = [chess.fen()]
    for (const san of moves) {
      try {
        chess.move(san)
      } catch {
        break
      }
      list.push(chess.fen())
    }
    return list
  }, [moves, start])

  useEffect(() => {
    if (!enabled) return
    let stop = false
    void (async () => {
      // El motor se descarga solo cuando hace falta.
      const { evaluate } = await import('../analysis/stockfish')
      for (const fen of fens) {
        if (stop) return
        if (cache.has(fen)) continue
        try {
          cache.set(fen, await evaluate(fen))
        } catch {
          if (!stop) setFailed(true)
          return
        }
        if (!stop) setDone((n) => n + 1)
      }
      if (!stop) setFailed(false)
    })()
    return () => {
      stop = true
    }
  }, [fens, enabled])

  // `done` no se usa dentro, pero es lo que avisa de que hay evaluaciones nuevas que leer.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const evals = useMemo(() => (enabled ? fens.map((fen) => cache.get(fen)) : []), [fens, enabled, done])
  const grades = useMemo(() => gradeMoves(evals, start), [evals, start])
  const summary = useMemo(() => summarize(grades, start), [grades, start])
  return {
    /** `evals[i]` es la posición tras `i` jugadas, en centipeones para las blancas. */
    evals,
    grades,
    summary,
    pending: enabled ? evals.filter((e) => e === undefined).length : 0,
    failed: enabled && failed,
  }
}
