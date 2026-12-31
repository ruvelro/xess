import { describe, expect, it } from 'vitest'
import type { SideStats } from '../src/game'
import { colorOf, seriesCsv, standings } from '../src/series'
import type { SeriesGame } from '../src/store'

const side = (cost: number | null, moves = 10): SideStats => ({ moves, retries: 1, seconds: 20, input: 100, output: 50, cost, estimated: false })
const game = (id: string, swapped: boolean, result: SeriesGame['result']): SeriesGame => ({
  id,
  swapped,
  result,
  plies: 20,
  pgn: '',
  stats: { w: side(0.5), b: side(null) },
})

describe('serie de partidas', () => {
  it('sabe con qué color jugó cada participante', () => {
    expect(colorOf({ swapped: false }, 0)).toBe('w')
    expect(colorOf({ swapped: true }, 0)).toBe('b')
    expect(colorOf({ swapped: true }, 1)).toBe('w')
  })

  it('suma puntos y gasto a cada participante aunque cambien de color', () => {
    // A gana con blancas, A gana con negras, tablas.
    const [a, b] = standings([game('1', false, '1-0'), game('2', true, '0-1'), game('3', false, '1/2-1/2')])
    expect(a).toMatchObject({ points: 2.5, wins: 2, draws: 1, losses: 0, moves: 30 })
    expect(b).toMatchObject({ points: 0.5, wins: 0, draws: 1, losses: 2 })
    // El coste va con el color: A lo tuvo en las dos partidas que jugó con blancas.
    expect(a.cost).toBe(1)
    expect(b.cost).toBe(0.5)
  })

  it('exporta una fila por partida', () => {
    const csv = seriesCsv([game('1', false, '1-0'), game('2', true, '0-1')], ['Modelo, A', 'B']).trim().split('\n')
    expect(csv).toHaveLength(3)
    expect(csv[1]).toContain('1,"Modelo, A",B,1-0,20,10,1,20,100,50,0.5,')
    expect(csv[2]).toContain('2,B,"Modelo, A",0-1')
  })
})
