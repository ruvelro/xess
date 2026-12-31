import type { SideSummary } from '../analysis/accuracy'
import type { Color } from '../game'

interface Props {
  enabled: boolean
  onToggle: (enabled: boolean) => void
  summary: Record<Color, SideSummary>
  names: Record<Color, string>
  /** Posiciones que faltan por evaluar. */
  pending: number
  failed: boolean
}

/** Qué tal ha jugado cada color según Stockfish. */
export function AnalysisCard({ enabled, onToggle, summary, names, pending, failed }: Props) {
  const sides = (['w', 'b'] as const).filter((c) => summary[c].moves > 0)
  return (
    <section className="card stats">
      <h3>Análisis</h3>
      <label className="check">
        <input type="checkbox" checked={enabled} onChange={(e) => onToggle(e.target.checked)} />
        <span>
          Evaluar con Stockfish
          <small className="muted"> — barra de ventaja, precisión y errores de cada color</small>
        </span>
      </label>
      {failed && (
        <p className="error-text" role="alert">
          No se ha podido cargar Stockfish.
        </p>
      )}
      {enabled && sides.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Color</th>
              <th scope="col" title="Media de la precisión de sus jugadas, de 0 a 100">
                Precisión
              </th>
              <th scope="col" title="Centipeones perdidos de media por jugada">
                Pérdida
              </th>
              <th scope="col" title="Imprecisiones (?!)">
                ?!
              </th>
              <th scope="col" title="Errores (?)">
                ?
              </th>
              <th scope="col" title="Errores graves (??)">
                ??
              </th>
            </tr>
          </thead>
          <tbody>
            {sides.map((c) => {
              const s = summary[c]
              return (
                <tr key={c}>
                  <th scope="row">
                    <span className={`dot ${c}`} /> {names[c]}
                  </th>
                  <td>{s.accuracy === null ? '—' : `${s.accuracy.toFixed(1)} %`}</td>
                  <td>{s.acpl === null ? '—' : Math.round(s.acpl)}</td>
                  <td>{s.inaccuracies}</td>
                  <td>{s.mistakes}</td>
                  <td>{s.blunders}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {enabled && pending > 0 && !failed && (
        <p className="muted small" role="status">
          Evaluando… faltan {pending} {pending === 1 ? 'posición' : 'posiciones'}.
        </p>
      )}
    </section>
  )
}
