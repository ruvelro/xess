import { useEffect, useMemo, useRef, useState } from 'react'
import { requestMove, tryMove } from '../ai/engine'
import { estimateCost } from '../ai/pricing'
import type { ModelInfo, Usage } from '../ai/types'
import { describeError } from '../errors'
import { replay, sideAt, type Color, type Notes } from '../game'
import { clearGame, loadGame, newId, saveGame, type Keys, type PlayerConfig, type SavedGame } from '../store'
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
  /** Quién juega con cada color según la configuración; en una serie pueden ir cambiados. */
  players: Record<Color, PlayerConfig>
  models: ModelsState
  keys: Keys
  giveLegalMoves: boolean
  maxSeconds: number
  pauseEvery: number
}

/** Cómo empieza una partida nueva. */
export interface Opening {
  start?: string
  moves?: string[]
  swapped?: boolean
}

/** Con clave de Anthropic u OpenAI el coste no viene en la respuesta: se estima con el precio de lista. */
function priced(usage: Usage, model: ModelInfo): Usage {
  return usage.cost == null && model.pricing && (usage.input || usage.output)
    ? { ...usage, cost: estimateCost(model.pricing, usage), estimated: true }
    : usage
}

function add(a: Usage | undefined, b: Usage): Usage {
  return {
    input: (a?.input ?? 0) + b.input,
    output: (a?.output ?? 0) + b.output,
    ...(a?.cost != null || b.cost != null ? { cost: (a?.cost ?? 0) + (b.cost ?? 0) } : {}),
    ...(a?.estimated || b.estimated ? { estimated: true } : {}),
  }
}

/** Partida que vive en este navegador: jugadas, turnos de los modelos, pausa y guardado. */
export function useLocalGame({ active, players: configured, models, keys, giveLegalMoves, maxSeconds, pauseEvery }: Options) {
  const [saved] = useState(loadGame)
  const [game, setGame] = useState<Pick<SavedGame, 'id' | 'start' | 'swapped'>>(() => ({
    id: saved?.id ?? newId(),
    start: saved?.start,
    swapped: saved?.swapped ?? false,
  }))
  const [moves, setMoves] = useState<string[]>(saved?.moves ?? [])
  const [notes, setNotes] = useState<Notes>(saved?.notes ?? {})
  const [lost, setLost] = useState<SavedGame['lost']>(saved?.lost ?? {})
  const [live, setLive] = useState<Live | null>(null)
  const [aiError, setAiError] = useState('')
  const { start, swapped } = game
  const players = useMemo(
    () => (swapped ? { w: configured.b, b: configured.w } : configured),
    [configured, swapped],
  )
  const bothAi = players.w.kind === 'ai' && players.b.kind === 'ai'
  const anyAi = players.w.kind === 'ai' || players.b.kind === 'ai'
  // Una partida recuperada no gasta nada hasta que el jugador lo pida.
  const [paused, setPaused] = useState<false | 'manual' | 'auto' | 'restored'>(
    saved?.moves.length && anyAi ? 'restored' : false,
  )

  const chess = useMemo(() => replay(moves, moves.length, start), [moves, start])
  const over = chess.isGameOver()
  const turn = chess.turn()
  const player = players[turn]
  const provider = player.kind === 'ai' ? models[player.provider] : undefined
  const model = player.kind === 'ai' ? provider?.list.find((m) => m.id === player.modelId) : undefined
  const waitingModels =
    player.kind === 'ai' && (provider?.status === 'loading' || (provider?.status === 'idle' && !!keys[player.provider]))
  const aiToMove = active && !over && !paused && player.kind === 'ai'
  const error = aiError || (aiToMove && !model && !waitingModels ? 'El modelo elegido ya no está disponible.' : '')

  // La petición en curso no debe repetirse (y pagarse dos veces) porque la lista de modelos o las
  // claves se hayan vuelto a cargar: lo que se usa se lee de aquí y el efecto solo mira el id.
  const latest = useRef({ model, player, keys })
  useEffect(() => {
    latest.current = { model, player, keys }
  })
  const modelId = model?.id

  useEffect(() => {
    const { model, player, keys } = latest.current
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
    const side = chess.turn()
    let thinking = ''

    requestMove({
      apiKey: keys[player.provider] ?? '',
      model,
      effort: player.effort,
      fen: chess.fen(),
      history,
      start,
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
        setNotes((n) => ({
          ...n,
          [ply]: {
            comment: res.comment,
            thinking,
            seconds: Math.round((Date.now() - startedAt) / 1000),
            attempts: res.attempts,
            usage: priced(res.usage, model),
          },
        }))
        setLive(null)
        // Dos modelos jugando solos pueden gastar sin que nadie mire: se paran cada cierto tiempo.
        if (bothAi && pauseEvery && (ply + 1) % (pauseEvery * 2) === 0) setPaused('auto')
      })
      .catch((err) => {
        // Lo que ya se había gastado cuenta aunque no haya salido jugada (error, tiempo o pausa).
        const spent = (err as { usage?: Usage } | null)?.usage
        if (spent && (spent.input || spent.output)) setLost((l) => ({ ...l, [side]: add(l[side], priced(spent, model)) }))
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
  }, [aiToMove, aiError, modelId, chess, start, giveLegalMoves, maxSeconds, bothAi, pauseEvery])

  useEffect(() => {
    if (active) saveGame({ ...game, moves, notes, lost })
  }, [active, game, moves, notes, lost])

  /** Jugada de una persona, escrita o hecha en el tablero. Devuelve false si no es legal. */
  function play(text: string) {
    const san = tryMove(chess.fen(), text)
    if (!san) return false
    setMoves([...moves, san])
    return true
  }

  /** Partida nueva; si no se dice otra cosa, desde la posición inicial y con los colores de la configuración. */
  function restart(opening: Opening = {}) {
    setGame({ id: newId(), start: opening.start, swapped: opening.swapped ?? false })
    setMoves(opening.moves ?? [])
    setNotes({})
    setLost({})
    setAiError('')
    setLive(null)
    setPaused(false)
  }

  /** Deshace hasta la última jugada de una persona (las respuestas del modelo se van con ella). */
  function undo() {
    let n = moves.length - 1
    if (n < 0) return
    while (n > 0 && players[sideAt(n, start)].kind === 'ai') n--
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
    id: game.id,
    start,
    swapped,
    players,
    moves,
    notes,
    lost,
    chess,
    live,
    error,
    paused,
    anyAi,
    play,
    undo,
    restart,
    /** Abandona la partida: no queda nada guardado. */
    discard() {
      restart()
      clearGame()
    },
    pause,
    resume: () => setPaused(false),
    retry: () => setAiError(''),
  }
}
