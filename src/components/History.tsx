import type { HistoryGame } from '../store'

interface Props {
  games: HistoryGame[]
  onOpen: (game: HistoryGame) => void
  onDelete: (id: string) => void
}

const day = new Intl.DateTimeFormat('es', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

/** Partidas terminadas en este navegador, para volver a verlas. */
export function History({ games, onOpen, onDelete }: Props) {
  if (!games.length) return null
  return (
    <section className="card history">
      <h3>Partidas terminadas</h3>
      <ul>
        {games.map((game) => (
          <li key={game.id}>
            <button className="link" onClick={() => onOpen(game)}>
              {game.white} – {game.black}
            </button>
            <span className="muted small">
              <strong>{game.result}</strong> · {Math.ceil(game.moves.length / 2)} {game.moves.length > 2 ? 'jugadas' : 'jugada'} · {day.format(game.date)}
            </span>
            <button className="ghost" onClick={() => onDelete(game.id)} aria-label={`Borrar la partida ${game.white} – ${game.black}`} title="Borrar">
              ✕
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
