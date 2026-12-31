import { moveNumber, sideAt } from '../game'

interface Props {
  moves: string[]
  /** FEN de partida si no es la posición inicial (cambia la numeración). */
  start?: string
  /** Signo de cada jugada según el análisis: «?!», «?» o «??». */
  marks?: (string | undefined)[]
  /** Cuántas jugadas lleva la posición que se está viendo; null = la actual. */
  view: number | null
  onView: (ply: number | null) => void
}

/** Lista de jugadas en la que se puede pinchar para repasar posiciones anteriores. */
export function MoveList({ moves, start, marks, view, onView }: Props) {
  const total = moves.length
  const at = view ?? total
  const go = (ply: number) => onView(ply >= total ? null : Math.max(0, ply))
  // Si la partida empieza con negras, la primera fila deja vacío el hueco de las blancas.
  const rows: { n: number; plies: (number | null)[] }[] = []
  moves.forEach((_, i) => {
    if (sideAt(i, start) === 'w') rows.push({ n: moveNumber(i, start), plies: [i] })
    else if (rows.length) rows[rows.length - 1].plies.push(i)
    else rows.push({ n: moveNumber(i, start), plies: [null, i] })
  })

  return (
    <section className="card moves">
      <h3>Jugadas</h3>
      {total === 0 ? (
        <p className="muted">Aún no se ha movido ninguna pieza.</p>
      ) : (
        <>
          <ol>
            {rows.map((row) => (
              <li key={row.n}>
                <span className="n">{row.n}.</span>
                {row.plies.map((i) =>
                  i === null ? (
                    <span key="hueco" className="muted">
                      …
                    </span>
                  ) : (
                    <button
                      key={i}
                      className={at === i + 1 ? 'move on' : 'move'}
                      aria-current={at === i + 1 ? 'step' : undefined}
                      onClick={() => go(i + 1)}
                    >
                      {moves[i]}
                      {marks?.[i] && <span className={`mark m${marks[i]!.length}${marks[i] === '?!' ? ' soft' : ''}`}>{marks[i]}</span>}
                    </button>
                  ),
                )}
              </li>
            ))}
          </ol>
          <div className="nav" role="group" aria-label="Repasar la partida">
            <button onClick={() => go(0)} disabled={at === 0} aria-label="Ir al principio">
              ⏮
            </button>
            <button onClick={() => go(at - 1)} disabled={at === 0} aria-label="Jugada anterior">
              ◀
            </button>
            <button onClick={() => go(at + 1)} disabled={view === null} aria-label="Jugada siguiente">
              ▶
            </button>
            <button onClick={() => go(total)} disabled={view === null} aria-label="Ir a la posición actual">
              ⏭
            </button>
          </div>
          {view !== null && (
            <p className="muted small">
              Viendo la posición {view === 0 ? 'de partida' : `tras ${moveNumber(view - 1, start)}${sideAt(view - 1, start) === 'w' ? '.' : '…'} ${moves[view - 1]}`}.{' '}
              <button className="link" onClick={() => onView(null)}>
                Volver a la actual
              </button>
            </p>
          )}
        </>
      )}
    </section>
  )
}
