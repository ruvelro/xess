import { download } from '../download'
import { formatCost, formatTokens } from '../game'
import { seriesCsv, standings } from '../series'
import type { Series } from '../store'

interface Props {
  series: Series
  /** Los dos participantes, en el orden en que se configuraron (blancas, negras). */
  names: [string, string]
}

const stamp = () => new Date().toISOString().slice(0, 10)
const points = (n: number) => (Number.isInteger(n) ? String(n) : `${Math.floor(n) || ''}½`)

/** Marcador de una serie de partidas entre dos modelos, con lo que ha gastado cada uno. */
export function SeriesTable({ series, names }: Props) {
  const table = standings(series.games)
  const played = series.games.length
  return (
    <section className="card stats">
      <h3>
        Serie · {played} de {series.total} partidas
      </h3>
      <table>
        <thead>
          <tr>
            <th scope="col">Modelo</th>
            <th scope="col">Puntos</th>
            <th scope="col" title="Ganadas, tablas y perdidas">
              +/=/−
            </th>
            <th scope="col" title="Respuestas sin una jugada legal, que hubo que pedir de nuevo">
              Fallos
            </th>
            <th scope="col" title="≈ indica una estimación con el precio de lista del modelo">
              Coste
            </th>
          </tr>
        </thead>
        <tbody>
          {table.map((s, i) => (
            <tr key={i}>
              <th scope="row">{names[i]}</th>
              <td>{points(s.points)}</td>
              <td>
                {s.wins}/{s.draws}/{s.losses}
              </td>
              <td>{s.retries}</td>
              <td title={s.input || s.output ? `${formatTokens(s.input)} → ${formatTokens(s.output)} tokens` : undefined}>
                {s.cost === null ? '—' : formatCost(s.cost, s.estimated)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {played > 0 && (
        <>
          <p className="muted small">El tiempo y los tokens de cada partida van en el CSV.</p>
          <ol className="series-games">
            {series.games.map((game, i) => (
              <li key={game.id}>
                <span className="muted">{i + 1}.</span> {names[game.swapped ? 1 : 0]} – {names[game.swapped ? 0 : 1]}{' '}
                <strong>{game.result}</strong> <span className="muted">· {Math.ceil(game.plies / 2)} {game.plies > 2 ? 'jugadas' : 'jugada'}</span>
              </li>
            ))}
          </ol>
          <div className="actions">
            <button onClick={() => download(`xess-serie-${stamp()}.pgn`, series.games.map((g) => g.pgn).join('\n'), 'application/x-chess-pgn')}>
              Descargar PGN
            </button>
            <button onClick={() => download(`xess-serie-${stamp()}.csv`, seriesCsv(series.games, names), 'text/csv')}>
              Descargar CSV
            </button>
          </div>
        </>
      )}
    </section>
  )
}
