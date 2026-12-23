interface Props {
  moves: string[]
  /** Cuántas jugadas lleva la posición que se está viendo; null = la actual. */
  view: number | null
  onView: (ply: number | null) => void
}

/** Lista de jugadas en la que se puede pinchar para repasar posiciones anteriores. */
export function MoveList({ moves, view, onView }: Props) {
  const total = moves.length
  const at = view ?? total
  const go = (ply: number) => onView(ply >= total ? null : Math.max(0, ply))
  const rows: { n: number; plies: number[] }[] = []
  moves.forEach((_, i) => {
    if (i % 2 === 0) rows.push({ n: i / 2 + 1, plies: [i] })
    else rows[rows.length - 1].plies.push(i)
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
                {row.plies.map((i) => (
                  <button
                    key={i}
                    className={at === i + 1 ? 'move on' : 'move'}
                    aria-current={at === i + 1 ? 'step' : undefined}
                    onClick={() => go(i + 1)}
                  >
                    {moves[i]}
                  </button>
                ))}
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
              Viendo la posición tras {view === 0 ? 'el inicio' : `la jugada ${Math.ceil(view / 2)}${view % 2 ? '' : '…'}`}.{' '}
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
