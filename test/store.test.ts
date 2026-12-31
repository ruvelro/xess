import { beforeEach, describe, expect, it, vi } from 'vitest'
import { loadGame, loadHistory, loadSetup, removeFromHistory, saveToHistory, type HistoryGame } from '../src/store'

const data = new Map<string, string>()
vi.stubGlobal('localStorage', {
  getItem: (key: string) => data.get(key) ?? null,
  setItem: (key: string, value: string) => void data.set(key, value),
  removeItem: (key: string) => void data.delete(key),
})

beforeEach(() => data.clear())

describe('configuración guardada', () => {
  it('sin nada guardado da la de fábrica', () => {
    expect(loadSetup()).toMatchObject({ w: { kind: 'human' }, games: 1, position: '', analysis: false })
  })

  it('lo que no tiene la forma esperada no rompe la app', () => {
    data.set('xess.setup', JSON.stringify({ w: { kind: 'ai', provider: 'ya-no-existe', modelId: 'x' }, b: 7, maxSeconds: 'mucho', games: 6 }))
    const setup = loadSetup()
    expect(setup.w).toEqual({ kind: 'human' })
    expect(setup.b).toMatchObject({ kind: 'ai', provider: 'local' })
    expect(setup.maxSeconds).toBe(0)
    expect(setup.games).toBe(6)
    data.set('xess.setup', '{roto')
    expect(loadSetup().giveLegalMoves).toBe(true)
    data.set('xess.game', '"hola"')
    expect(loadGame()).toBeNull()
  })

  it('una partida de una versión anterior se recupera', () => {
    data.set('xess.game', JSON.stringify({ moves: ['e4'], notes: {} }))
    expect(loadGame()).toMatchObject({ moves: ['e4'], lost: {}, swapped: false })
  })
})

describe('partidas terminadas', () => {
  const game = (id: string, date: number): HistoryGame => ({
    id,
    date,
    white: 'A',
    black: 'B',
    result: '1-0',
    moves: ['e4'],
    notes: { 0: { comment: 'idea', thinking: 'largo razonamiento', seconds: 1, attempts: 1 } },
  })

  it('se guardan de la más reciente a la más antigua, sin el razonamiento', () => {
    saveToHistory(game('a', 1))
    const list = saveToHistory(game('b', 2))
    expect(list.map((g) => g.id)).toEqual(['b', 'a'])
    expect(list[0].notes[0]).toMatchObject({ comment: 'idea', thinking: '' })
    expect(loadHistory()).toHaveLength(2)
  })

  it('guardar dos veces la misma no la duplica ni le cambia la fecha', () => {
    saveToHistory(game('a', 1))
    expect(saveToHistory(game('a', 99))).toEqual([expect.objectContaining({ id: 'a', date: 1 })])
    expect(removeFromHistory('a')).toEqual([])
  })

  it('no guarda más de treinta', () => {
    for (let i = 0; i < 35; i++) saveToHistory(game(String(i), i))
    expect(loadHistory()).toHaveLength(30)
    expect(loadHistory()[0].id).toBe('34')
  })
})
