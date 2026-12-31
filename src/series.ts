// Recuento de una serie de partidas entre dos modelos, que van alternando colores.
import type { Color, SideStats } from './game'
import type { SeriesGame } from './store'

export interface Standing extends SideStats {
  points: number
  wins: number
  draws: number
  losses: number
}

/** Color con el que jugó cada participante (0 = el configurado con blancas, 1 = el otro). */
export const colorOf = (game: Pick<SeriesGame, 'swapped'>, participant: 0 | 1): Color =>
  (participant === 0) !== game.swapped ? 'w' : 'b'

/** Clasificación de los dos participantes. */
export function standings(games: SeriesGame[]): [Standing, Standing] {
  const empty = (): Standing => ({
    points: 0,
    wins: 0,
    draws: 0,
    losses: 0,
    moves: 0,
    retries: 0,
    seconds: 0,
    input: 0,
    output: 0,
    cost: null,
    estimated: false,
  })
  const table: [Standing, Standing] = [empty(), empty()]
  for (const game of games) {
    for (const who of [0, 1] as const) {
      const row = table[who]
      const color = colorOf(game, who)
      if (game.result === '1/2-1/2') {
        row.draws++
        row.points += 0.5
      } else if (game.result !== '*') {
        const won = (game.result === '1-0') === (color === 'w')
        if (won) {
          row.wins++
          row.points++
        } else row.losses++
      }
      const stats = game.stats[color]
      if (!stats) continue
      row.moves += stats.moves
      row.retries += stats.retries
      row.seconds += stats.seconds
      row.input += stats.input
      row.output += stats.output
      if (stats.cost != null) row.cost = (row.cost ?? 0) + stats.cost
      if (stats.estimated) row.estimated = true
    }
  }
  return table
}

const cell = (value: string | number | null) => {
  const text = value === null ? '' : String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/** Una fila por partida, para abrir en una hoja de cálculo. */
export function seriesCsv(games: SeriesGame[], names: [string, string]): string {
  const head = ['partida', 'blancas', 'negras', 'resultado', 'medias_jugadas']
  for (const side of ['blancas', 'negras']) {
    head.push(...['jugadas', 'fallos', 'segundos', 'tokens_entrada', 'tokens_salida', 'coste_usd'].map((c) => `${side}_${c}`))
  }
  const rows = games.map((game, i) => {
    const white = names[game.swapped ? 1 : 0]
    const black = names[game.swapped ? 0 : 1]
    const row: (string | number | null)[] = [i + 1, white, black, game.result, game.plies]
    for (const color of ['w', 'b'] as const) {
      const s = game.stats[color]
      row.push(s.moves, s.retries, s.seconds, s.input, s.output, s.cost === null ? null : Number(s.cost.toFixed(6)))
    }
    return row
  })
  return [head, ...rows].map((row) => row.map(cell).join(',')).join('\n') + '\n'
}
