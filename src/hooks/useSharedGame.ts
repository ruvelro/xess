import { useEffect, useMemo, useState } from 'react'
import { tryMove } from '../ai/engine'
import { replay, type Color, type Notes } from '../game'
import { post } from './useConnections'

/** Partida que vive en la app local: aquí solo se refleja lo que llega y se envían las jugadas. */
export function useSharedGame(active: boolean, onNotice: (text: string) => void) {
  const [moves, setMoves] = useState<string[]>([])
  // Nombre del agente que ha reclamado cada color, si lo hay.
  const [seats, setSeats] = useState<Record<Color, string | null>>({ w: null, b: null })
  // Lo que ha dicho cada agente al mover.
  const [notes, setNotes] = useState<Notes>({})
  const [offline, setOffline] = useState(false)
  const chess = useMemo(() => replay(moves), [moves])

  useEffect(() => {
    if (!active) return
    const source = new EventSource('/api/game/events')
    // EventSource reintenta solo; mientras tanto el tablero puede estar atrasado.
    source.onerror = () => setOffline(true)
    source.onmessage = (e) => {
      const state = JSON.parse(e.data) as {
        moves: string[]
        seats?: { white: string | null; black: string | null }
        comments?: Record<string, string>
      }
      setOffline(false)
      setMoves(state.moves)
      setSeats({ w: state.seats?.white ?? null, b: state.seats?.black ?? null })
      setNotes(
        Object.fromEntries(
          Object.entries(state.comments ?? {}).map(([ply, comment]) => [ply, { comment, thinking: '', seconds: 0, attempts: 1 }]),
        ),
      )
    }
    return () => {
      source.close()
      setOffline(false)
    }
  }, [active])

  /** Petición a la app local; si la rechaza o no responde, se avisa. */
  async function send(path: string, body: unknown = {}) {
    try {
      const res = await post(path, body)
      if (res.ok) return
      const data = (await res.json().catch(() => ({}))) as { error?: string | { message?: string } }
      const message = typeof data.error === 'string' ? data.error : data.error?.message
      onNotice(message ?? `La app local ha respondido ${res.status}.`)
    } catch {
      onNotice('No se ha podido contactar con la app local. ¿Sigue abierta?')
    }
  }

  return {
    moves,
    chess,
    seats,
    notes,
    offline: active && offline,
    play(text: string) {
      const san = tryMove(chess.fen(), text)
      if (!san) return false
      void send('/api/game/move', { move: san })
      return true
    },
    undo: () => void send('/api/game/undo'),
    restart: () => void send('/api/game/reset'),
    release: (color: Color) => void send('/api/game/release', { color: color === 'w' ? 'white' : 'black' }),
  }
}
