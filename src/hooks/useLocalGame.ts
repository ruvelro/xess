import { useEffect, useMemo, useState } from 'react'
import { requestMove, tryMove } from '../ai/engine'
import { estimateCost } from '../ai/pricing'
import { describeError } from '../errors'
import { replay, type Color, type Notes } from '../game'
import { clearGame, loadGame, saveGame, type Keys, type PlayerConfig } from '../store'
import type { ModelsState } from './useConnections'

/** Lo que el modelo va escribiendo mientras piensa la jugada. */
export interface Live {
  thinking: string
  text: string
  attempt: number
  startedAt: number
}

interface Options {
  /** Se está jugando esta partida (y no la compartida ni la pantalla de configuración). */
  active: boolean
  players: Record<Color, PlayerConfig>
  models: ModelsState
  keys: Keys
  giveLegalMoves: boolean
  maxSeconds: number
  pauseEvery: number
}

const sideAt = (ply: number): Color => (ply % 2 === 0 ? 'w' : 'b')

/** Partida que vive en este navegador: jugadas, turnos de los modelos, pausa y guardado. */
export function useLocalGame({ active, players, models, keys, giveLegalMoves, maxSeconds, pauseEvery }: Options) {
  const [saved] = useState(loadGame)
  const [moves, setMoves] = useState<string[]>(saved?.moves ?? [])
  const [notes, setNotes] = useState<Notes>(saved?.notes ?? {})
  const [live, setLive] = useState<Live | null>(null)
  const [aiError, setAiError] = useState('')
  const bothAi = players.w.kind === 'ai' && players.b.kind === 'ai'
  const anyAi = players.w.kind === 'ai' || players.b.kind === 'ai'
  // Una partida recuperada no gasta nada hasta que el jugador lo pida.
  const [paused, setPaused] = useState<false | 'manual' | 'auto' | 'restored'>(
    saved?.moves.length && anyAi ? 'restored' : false,
  )

  const chess = useMemo(() => replay(moves), [moves])
  const over = chess.isGameOver()
  const turn = chess.turn()
  const player = players[turn]
  const provider = player.kind === 'ai' ? models[player.provider] : undefined
  const model = player.kind === 'ai' ? provider?.list.find((m) => m.id === player.modelId) : undefined
  const waitingModels =
    player.kind === 'ai' && (provider?.status === 'loading' || (provider?.status === 'idle' && !!keys[player.provider]))
  const aiToMove = active && !over && !paused && player.kind === 'ai'
  const error = aiError || (aiToMove && !model && !waitingModels ? 'El modelo elegido ya no está disponible.' : '')

  useEffect(() => {
    if (!aiToMove || aiError || !model || player.kind !== 'ai') return
    const ctrl = new AbortController()
    let timedOut = false
    const timer = maxSeconds
      ? setTimeout(() => {
          timedOut = true
          ctrl.abort()
        }, maxSeconds * 1000)
      : undefined
    const startedAt = Date.now()
    const history = chess.history()
    const ply = history.length
    let thinking = ''

    requestMove({
      apiKey: keys[player.provider] ?? '',
      model,
      effort: player.effort,
      fen: chess.fen(),
      history,
      giveLegalMoves,
      signal: ctrl.signal,
      onThinking: (d) => {
        thinking += d
        setLive((l) => l && { ...l, thinking: l.thinking + d })
      },
      onText: (d) => setLive((l) => l && { ...l, text: l.text + d }),
      onAttempt: (attempt) =>
        setLive((l) => (l && attempt > 1 ? { ...l, attempt, text: '' } : { thinking: '', text: '', attempt, startedAt })),
    })
      .then((res) => {
        if (ctrl.signal.aborted) return
        setMoves([...history, res.san])
        const usage =
          res.usage.cost == null && model.pricing && (res.usage.input || res.usage.output)
            ? { ...res.usage, cost: estimateCost(model.pricing, res.usage), estimated: true }
            : res.usage
        setNotes((n) => ({
          ...n,
          [ply]: {
            comment: res.comment,
            thinking,
            seconds: Math.round((Date.now() - startedAt) / 1000),
            attempts: res.attempts,
            usage,
          },
        }))
        setLive(null)
        // Dos modelos jugando solos pueden gastar sin que nadie mire: se paran cada cierto tiempo.
        if (bothAi && pauseEvery && (ply + 1) % (pauseEvery * 2) === 0) setPaused('auto')
      })
      .catch((err) => {
        if (ctrl.signal.aborted && !timedOut) return
        setLive(null)
        setAiError(
          timedOut
            ? `El modelo ha superado el límite de ${Math.round(maxSeconds / 60)} min por jugada. Puedes reintentar o subir el límite al cambiar de rival.`
            : describeError(err),
        )
      })
    return () => {
      clearTimeout(timer)
      ctrl.abort()
    }
  }, [aiToMove, aiError, model, player, chess, keys, giveLegalMoves, maxSeconds, bothAi, pauseEvery])

  useEffect(() => {
    if (active) saveGame({ moves, notes })
  }, [active, moves, notes])

  /** Jugada de una persona, escrita o hecha en el tablero. Devuelve false si no es legal. */
  function play(text: string) {
    const san = tryMove(chess.fen(), text)
    if (!san) return false
    setMoves([...moves, san])
    return true
  }

  function reset() {
    setMoves([])
    setNotes({})
    setAiError('')
    setLive(null)
    setPaused(false)
  }

  /** Deshace hasta la última jugada de una persona (las respuestas del modelo se van con ella). */
  function undo() {
    let n = moves.length - 1
    if (n < 0) return
    while (n > 0 && players[sideAt(n)].kind === 'ai') n--
    setMoves(moves.slice(0, n))
    setNotes((all) => Object.fromEntries(Object.entries(all).filter(([ply]) => Number(ply) < n)))
    setAiError('')
    setLive(null)
  }

  function pause() {
    setPaused('manual')
    setLive(null)
  }

  return {
    moves,
    notes,
    chess,
    live,
    error,
    paused,
    anyAi,
    play,
    undo,
    restart: reset,
    /** Abandona la partida: no queda nada guardado. */
    discard() {
      reset()
      clearGame()
    },
    pause,
    resume: () => setPaused(false),
    retry: () => setAiError(''),
  }
}
