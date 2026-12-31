import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Square } from 'chess.js'
import { EFFORT_LABELS, PROVIDERS } from './ai'
import { AnalysisCard } from './components/AnalysisCard'
import { Board } from './components/Board'
import { Connections } from './components/Connections'
import { EvalBar } from './components/EvalBar'
import { History } from './components/History'
import { ModelFeed } from './components/ModelFeed'
import { MoveInput } from './components/MoveInput'
import { MoveList } from './components/MoveList'
import { PlayerSetup } from './components/PlayerSetup'
import { SeriesTable } from './components/SeriesTable'
import { buildPgn, parsePosition, replay, resultOf, sideStats, statusText, type Color } from './game'
import { useAnalysis } from './hooks/useAnalysis'
import { useConnections } from './hooks/useConnections'
import { useLocalGame } from './hooks/useLocalGame'
import { useSharedGame } from './hooks/useSharedGame'
import {
  loadGame,
  loadHistory,
  loadSeries,
  loadSetup,
  removeFromHistory,
  saveSeries,
  saveSetup,
  saveToHistory,
  type HistoryGame,
  type PlayerConfig,
  type Series,
  type Setup,
} from './store'

const HUMAN: PlayerConfig = { kind: 'human' }
const HUMANS: Record<Color, PlayerConfig> = { w: HUMAN, b: HUMAN }
const COLORS = ['w', 'b'] as const

// Al volver del inicio de sesión de ChatGPT la dirección trae el resultado; se lee una vez y se limpia.
const startUrl = new URL(location.href)
const CHATGPT_ERROR = startUrl.searchParams.get('chatgpt_error')
const CHATGPT_RETURN = startUrl.searchParams.has('chatgpt')
if (CHATGPT_ERROR || CHATGPT_RETURN) history.replaceState(null, '', startUrl.pathname)

const TIME_LIMITS = [
  [0, 'Sin límite'],
  [60, '1 minuto'],
  [180, '3 minutos'],
  [300, '5 minutos'],
  [600, '10 minutos'],
  [1800, '30 minutos'],
] as const
const SERIES_GAMES = [1, 2, 4, 6, 10, 20] as const
/** Segundos entre una partida de la serie y la siguiente, para que dé tiempo a ver cómo acabó. */
const NEXT_GAME_SECONDS = 4
const PAUSE_EVERY = [
  [0, 'Nunca'],
  [10, 'Cada 10 jugadas'],
  [20, 'Cada 20 jugadas'],
  [40, 'Cada 40 jugadas'],
  [80, 'Cada 80 jugadas'],
] as const

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(since)
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [])
  return <>{Math.max(0, Math.floor((now - since) / 1000))} s</>
}

export default function App() {
  const [setup, setSetup] = useState<Setup>(loadSetup)
  const [notice, setNotice] = useState(CHATGPT_ERROR ? `ChatGPT: ${CHATGPT_ERROR}` : '')
  const [showConnections, setShowConnections] = useState(CHATGPT_RETURN)
  const openConnections = useCallback(() => setShowConnections(true), [])
  // Si había una partida a medias, se vuelve a ella directamente.
  const [phase, setPhase] = useState<'setup' | 'playing'>(() =>
    !loadSetup().shared && loadGame()?.moves.length ? 'playing' : 'setup',
  )
  const [flipped, setFlipped] = useState(false)
  const [viewPly, setViewPly] = useState<number | null>(null)
  const [copied, setCopied] = useState(false)
  const [finishedGames, setFinishedGames] = useState(loadHistory)
  // Partida terminada que se está repasando, si se ha abierto alguna del historial.
  const [review, setReview] = useState<HistoryGame | null>(null)
  const [series, setSeries] = useState<Series | null>(loadSeries)

  const { keys, models, app, appChecked, connected, connect, disconnect, chatgptLogout } = useConnections({
    onNotice: setNotice,
    onOpen: openConnections,
  })

  function updateSetup(patch: Partial<Setup>) {
    const next = { ...setup, ...patch }
    setSetup(next)
    saveSetup(next)
  }

  // En una partida compartida mueven quienes estén mirando (personas o agentes), no este navegador.
  const shared = !!app && setup.shared
  const configured: Record<Color, PlayerConfig> = shared ? HUMANS : setup
  const local = useLocalGame({
    active: phase === 'playing' && !shared && !review,
    players: configured,
    models,
    keys,
    giveLegalMoves: setup.giveLegalMoves,
    maxSeconds: setup.maxSeconds,
    pauseEvery: setup.pauseEvery,
  })
  const remote = useSharedGame(phase === 'playing' && shared && !review, setNotice)
  const game = shared ? remote : local
  // En una serie los colores se alternan: quién juega cada uno lo sabe la partida, no la configuración.
  const players: Record<Color, PlayerConfig> = review || shared ? HUMANS : local.players
  const moves = review ? review.moves : game.moves
  const start = review ? review.start : shared ? undefined : local.start
  const reviewed = useMemo(() => review && replay(review.moves, review.moves.length, review.start), [review])
  const chess = reviewed ?? game.chess
  const notes = review ? review.notes : game.notes
  const seats = remote.seats
  const inGame = phase === 'playing' || !!review
  const analysis = useAnalysis(moves, start, inGame && setup.analysis)

  // ── Configuración ─────────────────────────────────────────────────────────

  const modelOf = (p: PlayerConfig) =>
    p.kind === 'ai' ? models[p.provider].list.find((m) => m.id === p.modelId) : undefined
  const bothAi = configured.w.kind === 'ai' && configured.b.kind === 'ai'
  // De dónde arranca la partida: la posición inicial, un FEN o el final de un PGN pegado.
  const opening = useMemo(() => (shared ? { moves: [] } : parsePosition(setup.position)), [shared, setup.position])
  const openingOver = useMemo(
    () => !!opening && (!!opening.start || opening.moves.length > 0) && replay(opening.moves, opening.moves.length, opening.start).isGameOver(),
    [opening],
  )
  const ready = COLORS.every((c) => configured[c].kind === 'human' || modelOf(configured[c])) && !!opening && !openingOver
  const loadingSaved = COLORS.some((c) => {
    const p = configured[c]
    if (p.kind !== 'ai') return false
    const status = models[p.provider].status
    if (p.provider === 'chatgpt' && !appChecked) return true
    return status === 'loading' || (status === 'idle' && !!keys[p.provider])
  })
  // Por qué no se puede empezar: un color tiene elegido un modelo que ahora no está al alcance.
  const blocked = COLORS.flatMap((c) => {
    const p = configured[c]
    if (p.kind !== 'ai' || modelOf(p) || loadingSaved) return []
    const side = c === 'w' ? 'Las blancas' : 'Las negras'
    const label = PROVIDERS[p.provider].label
    if (p.provider === 'chatgpt' && !app)
      return [`${side} tienen elegido ${label}, que solo funciona en la app local. Elige otro rival.`]
    if (models[p.provider].status !== 'ready')
      return [`${side} tienen elegido ${label}, que ahora no está conectado. Conéctalo en Conexiones o elige otro rival.`]
    return [`${side} no tienen un modelo elegido, o el que tenían ya no está disponible.`]
  })

  function configName(p: PlayerConfig) {
    if (p.kind === 'human') return 'Humano'
    const name = modelOf(p)?.name ?? p.modelId
    return p.effort ? `${name} · ${EFFORT_LABELS[p.effort] ?? p.effort}` : name
  }
  // Los dos participantes de una serie, en el orden de la configuración; si son el mismo modelo, se distinguen.
  const seriesNames: [string, string] = [configName(setup.w), configName(setup.b)]
  if (seriesNames[0] === seriesNames[1]) seriesNames.forEach((name, i) => (seriesNames[i] = `${name} (${i ? 'B' : 'A'})`))

  function playerName(c: Color) {
    const p = players[c]
    if (review) return c === 'w' ? review.white : review.black
    if (series && !shared) return seriesNames[(c === 'w') !== local.swapped ? 0 : 1]
    if (shared) return `${c === 'w' ? 'Blancas' : 'Negras'}${seats[c] ? ` · ${seats[c]}` : ''}`
    return configName(p)
  }

  // ── Partida ───────────────────────────────────────────────────────────────

  // Repaso: se puede mirar cualquier posición anterior sin tocar la partida.
  const view = viewPly !== null && viewPly < moves.length ? viewPly : null
  const shown = useMemo(() => (view === null ? chess : replay(moves, view, start)), [chess, moves, view, start])
  const total = moves.length

  useEffect(() => {
    if (!inGame) return
    function onKey(e: KeyboardEvent) {
      if (e.altKey || e.ctrlKey || e.metaKey) return
      // En el tablero las flechas mueven el foco entre casillas, y en un campo, el cursor.
      if ((e.target as HTMLElement).closest?.('.board, input, select, textarea, dialog, [role="dialog"]')) return
      const delta = { ArrowLeft: -1, ArrowRight: 1, Home: -Infinity, End: Infinity }[e.key]
      if (delta === undefined) return
      e.preventDefault()
      setViewPly((v) => {
        const next = Math.max(0, (v !== null && v < total ? v : total) + delta)
        return next >= total ? null : next
      })
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [inGame, total])

  const over = chess.isGameOver()
  const turn = chess.turn()
  const history = shown.history({ verbose: true })
  const last = history[history.length - 1]
  const hasHuman = players.w.kind === 'human' || players.b.kind === 'human'
  const base = players.w.kind === 'ai' && players.b.kind === 'human' ? 'b' : 'w'
  // Un color reclamado por un agente solo lo mueve ese agente.
  const claimed = shared && !!seats[turn]
  const movable =
    phase === 'playing' && !review && view === null && !over && players[turn].kind === 'human' && !claimed ? turn : null
  const orientation = flipped ? (base === 'w' ? 'b' : 'w') : base
  const paused = !shared && !review && !over && local.paused

  const play = (text: string) => game.play(text)

  // ── Partidas terminadas y serie ───────────────────────────────────────────

  const finished = phase === 'playing' && !shared && !review && over && total > 0
  const gameId = local.id
  const recorded = !!series?.games.some((g) => g.id === gameId)
  const seriesLeft = series ? series.total - series.games.length : 0
  const waitingNext = finished && recorded && seriesLeft > 0

  // Al acabar, la partida pasa al historial y, si es de una serie, a su marcador. Ir por el
  // identificador de la partida hace que recargar la página no la apunte dos veces.
  useEffect(() => {
    if (!finished) return
    const white = playerName('w')
    const black = playerName('b')
    const result = resultOf(chess)
    // Guardar la partida es justo sincronizar con algo de fuera (el almacenamiento del navegador).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFinishedGames(saveToHistory({ id: gameId, date: Date.now(), white, black, result, start, moves, notes }))
    if (!series || recorded || series.games.length >= series.total) return
    const next: Series = {
      ...series,
      games: [
        ...series.games,
        {
          id: gameId,
          swapped: local.swapped,
          result,
          plies: total,
          pgn: buildPgn({ moves, white, black, notes, start }),
          stats: sideStats(notes, start, local.lost),
        },
      ],
    }
    setSeries(next)
    saveSeries(next)
    // Solo al terminar cada partida: lo demás que se lee aquí ya es definitivo en ese momento.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished, gameId])

  function startGame(swapped: boolean) {
    setViewPly(null)
    local.restart({ start: opening?.start, moves: opening?.moves, swapped })
  }
  const nextGame = () => startGame((series?.games.length ?? 0) % 2 === 1)

  // La siguiente partida de la serie empieza sola, salvo tras recargar la página: una partida
  // recuperada no gasta nada hasta que alguien lo pida.
  const autoNext = waitingNext && !local.paused
  useEffect(() => {
    if (!autoNext) return
    const timer = setTimeout(nextGame, NEXT_GAME_SECONDS * 1000)
    return () => clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoNext, gameId])

  function leave() {
    if (review) return setReview(null)
    if (!shared) {
      local.discard()
      setSeries(null)
      saveSeries(null)
    }
    setFlipped(false)
    setPhase('setup')
  }

  async function copyPgn() {
    const pgn = buildPgn({
      moves,
      white: playerName('w'),
      black: playerName('b'),
      notes,
      start,
      date: review ? new Date(review.date) : undefined,
    })
    try {
      await navigator.clipboard.writeText(pgn)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      setNotice('El navegador no ha dejado copiar al portapapeles.')
    }
  }

  const nameplate = (c: Color) => (
    <div className="nameplate">
      <span className={`dot ${c}`} />
      {playerName(c)}
      {shared && seats[c] && (
        <button
          className="release"
          title="Quita a este agente del color para que pueda moverlo otro"
          onClick={() => remote.release(c)}
        >
          Liberar
        </button>
      )}
    </div>
  )

  return (
    <div className="app">
      <header className="top">
        <h1>
          <span aria-hidden>♞</span> Xess
        </h1>
        <button onClick={openConnections}>
          Conexiones
          <span className="count">{connected.filter((c) => c !== 'local').length}</span>
        </button>
      </header>

      {notice && (
        <p className="banner bad" role="alert">
          {notice}{' '}
          <button className="link" onClick={() => setNotice('')}>
            Cerrar
          </button>
        </p>
      )}

      {!inGame ? (
        <main className="setup">
          <div className="intro">
            <h2>Juega al ajedrez contra el modelo que elijas</h2>
            <p className="muted">
              Conecta tu cuenta, escoge rival y cuánto quieres que piense. También puedes sentar a dos modelos
              frente a frente y mirar.
            </p>
          </div>
          {app && (
            <label className="check">
              <input
                type="checkbox"
                checked={setup.shared}
                onChange={(e) => updateSetup({ shared: e.target.checked })}
              />
              <span>
                Partida compartida
                <small className="muted">
                  {' '}
                  — todas las ventanas abiertas ven y mueven la misma partida; pensada para que dos personas o dos
                  agentes jueguen cada uno desde la suya
                </small>
              </span>
            </label>
          )}
          {!shared && (
            <>
              <div className="players">
                {COLORS.map((c) => (
                  <PlayerSetup
                    key={c}
                    title={c === 'w' ? 'Blancas' : 'Negras'}
                    value={setup[c]}
                    models={models}
                    connected={connected}
                    onChange={(value) => updateSetup({ [c]: value })}
                    onOpenConnections={openConnections}
                  />
                ))}
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={setup.giveLegalMoves}
                  onChange={(e) => updateSetup({ giveLegalMoves: e.target.checked })}
                />
                <span>
                  Dar al modelo la lista de jugadas legales
                  <small className="muted"> — desactívalo para que tenga que leer el tablero por sí solo</small>
                </span>
              </label>
              {(players.w.kind === 'ai' || players.b.kind === 'ai') && (
                <div className="limits">
                  <label>
                    Tiempo máximo por jugada
                    <select
                      value={setup.maxSeconds}
                      onChange={(e) => updateSetup({ maxSeconds: Number(e.target.value) })}
                    >
                      {TIME_LIMITS.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {bothAi && (
                    <label>
                      Partidas seguidas
                      <select value={setup.games} onChange={(e) => updateSetup({ games: Number(e.target.value) })}>
                        {SERIES_GAMES.map((n) => (
                          <option key={n} value={n}>
                            {n === 1 ? 'Una sola' : `Serie de ${n}, alternando colores`}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                  {bothAi && (
                    <label>
                      Pausa automática
                      <select
                        value={setup.pauseEvery}
                        onChange={(e) => updateSetup({ pauseEvery: Number(e.target.value) })}
                      >
                        {PAUSE_EVERY.map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </div>
              )}
              <label className="position">
                Posición de partida
                <textarea
                  rows={setup.position.includes('\n') ? 4 : 1}
                  spellCheck={false}
                  placeholder="Vacío: la posición inicial. O pega un FEN, o un PGN para seguir desde donde acaba."
                  value={setup.position}
                  onChange={(e) => updateSetup({ position: e.target.value })}
                />
                {!opening && (
                  <span className="error-text" role="alert">
                    No es un FEN ni un PGN válido.
                  </span>
                )}
                {opening && openingOver && (
                  <span className="error-text" role="alert">
                    En esa posición la partida ya ha terminado.
                  </span>
                )}
                {opening && !openingOver && opening.moves.length > 0 && (
                  <span>Se seguirá desde la jugada {Math.ceil((opening.moves.length + 1) / 2)} de ese PGN.</span>
                )}
              </label>
            </>
          )}
          <button
            className="primary big"
            disabled={!ready}
            onClick={() => {
              // A una partida compartida se entra tal como esté; no se reinicia al unirse.
              if (!shared) {
                const next = bothAi && setup.games > 1 ? { total: setup.games, games: [] } : null
                setSeries(next)
                saveSeries(next)
                startGame(false)
              }
              setViewPly(null)
              setFlipped(false)
              setPhase('playing')
            }}
          >
            {loadingSaved ? 'Cargando modelos…' : shared ? 'Entrar en la partida' : 'Empezar partida'}
          </button>
          {blocked.map((reason) => (
            <p key={reason} className="error-text" role="status">
              {reason}
            </p>
          ))}
          <History
            games={finishedGames}
            onOpen={(game) => {
              setViewPly(null)
              setFlipped(false)
              setReview(game)
            }}
            onDelete={(id) => setFinishedGames(removeFromHistory(id))}
          />
        </main>
      ) : (
        <main className="game">
          <div className="board-col">
            {nameplate(orientation === 'w' ? 'b' : 'w')}
            <div className="board-row">
              {setup.analysis && <EvalBar cp={analysis.evals[view ?? total]} orientation={orientation} />}
              <Board
                // Cada posición estrena tablero: no quedan selecciones ni coronaciones a medias.
                key={`${total}:${view ?? 'actual'}`}
                chess={shown}
                orientation={orientation}
                movable={movable}
                lastMove={last ? { from: last.from, to: last.to } : null}
                onMove={(from: Square, to: Square, promotion?: string) => void play(`${from}${to}${promotion ?? ''}`)}
              />
            </div>
            {nameplate(orientation)}
          </div>

          <aside className="side">
            <p className={`status ${over ? 'over' : ''}`} role="status">
              {statusText(chess)}
            </p>

            {review && (
              <p className="banner" role="status">
                Repasando una partida terminada.
              </p>
            )}

            {waitingNext && (
              <div className="banner" role="status">
                <p>
                  Partida {series!.games.length} de {series!.total} terminada.{' '}
                  {autoNext ? 'La siguiente empieza enseguida.' : 'La siguiente no empieza hasta que lo pidas.'}
                </p>
                <button className="primary" onClick={nextGame}>
                  Siguiente partida
                </button>
              </div>
            )}

            {remote.offline && (
              <p className="banner bad" role="alert">
                Sin conexión con la app local: el tablero puede estar atrasado. Reintentando…
              </p>
            )}

            {!shared && !review && local.error && !paused && (
              <div className="banner bad" role="alert">
                <p>{local.error}</p>
                <button onClick={local.retry}>Reintentar</button>
              </div>
            )}

            {paused && (
              <div className="banner" role="status">
                <p>
                  {paused === 'restored'
                    ? 'Partida recuperada. Los modelos no gastan nada hasta que la reanudes.'
                    : paused === 'auto'
                      ? `Pausa automática tras ${Math.floor(total / 2)} jugadas, para que dos modelos no gasten sin que nadie mire.`
                      : 'Partida en pausa: los modelos no piden más jugadas.'}
                </p>
                <button className="primary" onClick={local.resume}>
                  Reanudar
                </button>
              </div>
            )}

            {!shared && !review && local.live && (
              <section className="card live">
                <h3>
                  <span className="pulse" /> {playerName(turn)} está pensando · <Elapsed since={local.live.startedAt} />
                  {local.live.attempt > 1 && ` · intento ${local.live.attempt}`}
                </h3>
                {local.live.thinking && <p className="thinking">{local.live.thinking}</p>}
                {local.live.text && <p>{local.live.text}</p>}
              </section>
            )}

            {movable && <MoveInput key={total} legalMoves={chess.moves()} onSubmit={play} />}

            <MoveList
              moves={moves}
              start={start}
              marks={setup.analysis ? analysis.grades.map((g) => g?.mark) : undefined}
              view={view}
              onView={setViewPly}
            />

            {series && !shared && !review && <SeriesTable series={series} names={seriesNames} />}

            <AnalysisCard
              enabled={setup.analysis}
              onToggle={(on) => updateSetup({ analysis: on })}
              summary={analysis.summary}
              names={{ w: playerName('w'), b: playerName('b') }}
              pending={analysis.pending}
              failed={analysis.failed}
            />

            <ModelFeed
              notes={notes}
              moves={moves}
              names={{ w: playerName('w'), b: playerName('b') }}
              start={start}
              lost={shared || review ? undefined : local.lost}
              plain={shared}
            />

            <div className="actions">
              {!shared && !review && local.anyAi && !over && !paused && <button onClick={local.pause}>Pausar</button>}
              {hasHuman && !review && (
                <button
                  onClick={() => {
                    setViewPly(null)
                    game.undo()
                  }}
                  disabled={total === 0}
                >
                  Deshacer
                </button>
              )}
              <button onClick={() => setFlipped((f) => !f)}>Girar tablero</button>
              <button onClick={() => void copyPgn()} disabled={!total}>
                {copied ? 'Copiado ✓' : 'Copiar PGN'}
              </button>
              {!review && (
                <button
                  onClick={() => {
                    setViewPly(null)
                    // Reiniciar repite la partida en curso: misma posición de partida y mismos colores.
                    if (shared) remote.restart()
                    else startGame(local.swapped)
                  }}
                >
                  Reiniciar
                </button>
              )}
              <button
                onClick={() => {
                  setViewPly(null)
                  leave()
                }}
              >
                {review ? 'Volver' : shared ? 'Salir' : 'Cambiar rival'}
              </button>
            </div>
          </aside>
        </main>
      )}

      {showConnections && (
        <Connections
          keys={keys}
          models={models}
          app={app}
          onChatgptLogout={() => void chatgptLogout()}
          onConnect={(id, key) => void connect(id, key)}
          onDisconnect={disconnect}
          onClose={() => setShowConnections(false)}
        />
      )}
    </div>
  )
}
