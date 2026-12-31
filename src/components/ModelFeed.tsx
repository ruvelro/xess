import type { Usage } from '../ai/types'
import { formatCost, formatTokens, formatUsage, moveLabel, sideStats, type Color, type Notes } from '../game'

interface Props {
  notes: Notes
  moves: string[]
  names: Record<Color, string>
  start?: string
  /** Gastado por color en respuestas que no acabaron en jugada. */
  lost?: Partial<Record<Color, Usage>>
  /** Solo comentarios (los de agentes en la partida compartida): sin tiempos, tokens ni coste. */
  plain?: boolean
}

/** Cómo lo está haciendo cada modelo y lo que ha dicho en cada jugada. */
export function ModelFeed({ notes, moves, names, start, lost, plain }: Props) {
  const feed = Object.entries(notes)
    .map(([ply, note]) => ({ ply: Number(ply), note }))
    .sort((a, b) => b.ply - a.ply)
  if (feed.length === 0) return null
  const stats = sideStats(notes, start, lost)
  const sides = (['w', 'b'] as const).filter((c) => stats[c].moves > 0)

  return (
    <>
      {!plain && (
      <section className="card stats">
        <h3>Cómo va cada modelo</h3>
        <table>
          <thead>
            <tr>
              <th scope="col">Modelo</th>
              <th scope="col">Jugadas</th>
              <th scope="col" title="Respuestas sin una jugada legal, que hubo que pedir de nuevo">
                Fallos
              </th>
              <th scope="col">Media</th>
              <th scope="col" title="Tokens de entrada → salida">
                Tokens
              </th>
              <th scope="col" title="≈ indica una estimación con el precio de lista del modelo">
                Coste
              </th>
            </tr>
          </thead>
          <tbody>
            {sides.map((c) => {
              const s = stats[c]
              return (
                <tr key={c}>
                  <th scope="row">
                    <span className={`dot ${c}`} /> {names[c]}
                  </th>
                  <td>{s.moves}</td>
                  <td>{s.retries}</td>
                  <td>{Math.round(s.seconds / s.moves)} s</td>
                  <td>{s.input || s.output ? `${formatTokens(s.input)} → ${formatTokens(s.output)}` : '—'}</td>
                  <td>{s.cost === null ? '—' : formatCost(s.cost, s.estimated)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </section>
      )}

      <section className="card feed">
        <h3>{plain ? 'Lo que dicen los agentes' : 'Lo que dice el modelo'}</h3>
        {feed.map(({ ply, note }) => {
          const usage = formatUsage(note.usage)
          return (
            <article key={ply}>
              <h4>
                {moveLabel(ply, start)} {moves[ply]}
                {!plain && (
                  <span className="muted">
                    {' '}
                    · {note.seconds} s{note.attempts > 1 && ` · ${note.attempts} intentos`}
                    {usage && ` · ${usage}`}
                  </span>
                )}
              </h4>
              {note.comment && <p>{note.comment}</p>}
              {note.thinking && (
                <details>
                  <summary>Ver razonamiento</summary>
                  <p className="thinking">{note.thinking}</p>
                </details>
              )}
            </article>
          )
        })}
      </section>
    </>
  )
}
