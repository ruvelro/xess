import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Square } from 'chess.js'
import { EFFORT_LABELS, PROVIDERS } from './ai'
import { Board } from './components/Board'
import { Connections } from './components/Connections'
import { ModelFeed } from './components/ModelFeed'
import { MoveInput } from './components/MoveInput'
import { MoveList } from './components/MoveList'
import { PlayerSetup } from './components/PlayerSetup'
import { buildPgn, replay, statusText, type Color } from './game'
import { useConnections } from './hooks/useConnections'
import { useLocalGame } from './hooks/useLocalGame'
import { useSharedGame } from './hooks/useSharedGame'
import { loadGame, loadSetup, saveSetup, type PlayerConfig, type Setup } from './store'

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
  const players: Record<Color, PlayerConfig> = shared ? HUMANS : setup
  const local = useLocalGame({
    active: phase === 'playing' && !shared,
    players,
    models,
    keys,
    giveLegalMoves: setup.giveLegalMoves,
    maxSeconds: setup.maxSeconds,
    pauseEvery: setup.pauseEvery,
  })
  const remote = useSharedGame(phase === 'playing' && shared, setNotice)
  const game = shared ? remote : local
  const { moves, chess } = game
  const seats = remote.seats

  // ── Configuración ─────────────────────────────────────────────────────────

  const modelOf = (p: PlayerConfig) =>
    p.kind === 'ai' ? models[p.provider].list.find((m) => m.id === p.modelId) : undefined
  const ready = COLORS.every((c) => players[c].kind === 'human' || modelOf(players[c]))
  const bothAi = players.w.kind === 'ai' && players.b.kind === 'ai'
  const loadingSaved = COLORS.some((c) => {
    const p = players[c]
    if (p.kind !== 'ai') return false
    const status = models[p.provider].status
    if (p.provider === 'chatgpt' && !appChecked) return true
    return status === 'loading' || (status === 'idle' && !!keys[p.provider])
  })
  // Por qué no se puede empezar: un color tiene elegido un modelo que ahora no está al alcance.
  const blocked = COLORS.flatMap((c) => {
    const p = players[c]
    if (p.kind !== 'ai' || modelOf(p) || loadingSaved) return []
    const side = c === 'w' ? 'Las blancas' : 'Las negras'
    const label = PROVIDERS[p.provider].label
    if (p.provider === 'chatgpt' && !app)
      return [`${side} tienen elegido ${label}, que solo funciona en la app local. Elige otro rival.`]
    if (models[p.provider].status !== 'ready')
      return [`${side} tienen elegido ${label}, que ahora no está conectado. Conéctalo en Conexiones o elige otro rival.`]
    return [`${side} no tienen un modelo elegido, o el que tenían ya no está disponible.`]
  })

  function playerName(c: Color) {
    const p = players[c]
    if (shared) return `${c === 'w' ? 'Blancas' : 'Negras'}${seats[c] ? ` · ${seats[c]}` : ''}`
    if (p.kind === 'human') return 'Humano'
    const name = modelOf(p)?.name ?? p.modelId
    return p.effort ? `${name} · ${EFFORT_LABELS[p.effort] ?? p.effort}` : name
  }

  // ── Partida ───────────────────────────────────────────────────────────────

  // Repaso: se puede mirar cualquier posición anterior sin tocar la partida.
  const view = viewPly !== null && viewPly < moves.length ? viewPly : null
  const shown = useMemo(() => (view === null ? chess : replay(moves, view)), [chess, moves, view])
  const total = moves.length

  useEffect(() => {
    if (phase !== 'playing') return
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
  }, [phase, total])

  const over = chess.isGameOver()
  const turn = chess.turn()
  const history = shown.history({ verbose: true })
  const last = history[history.length - 1]
  const hasHuman = players.w.kind === 'human' || players.b.kind === 'human'
  const base = players.w.kind === 'ai' && players.b.kind === 'human' ? 'b' : 'w'
  // Un color reclamado por un agente solo lo mueve ese agente.
  const claimed = shared && !!seats[turn]
  const movable =
    phase === 'playing' && view === null && !over && players[turn].kind === 'human' && !claimed ? turn : null
  const orientation = flipped ? (base === 'w' ? 'b' : 'w') : base
  const paused = !shared && !over && local.paused

  const play = (text: string) => game.play(text)

  async function copyPgn() {
    const pgn = buildPgn({ moves, white: playerName('w'), black: playerName('b'), notes: shared ? {} : local.notes })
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

      {phase === 'setup' ? (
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
            </>
          )}
          <button
            className="primary big"
            disabled={!ready}
            onClick={() => {
              // A una partida compartida se entra tal como esté; no se reinicia al unirse.
              if (!shared) local.restart()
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
        </main>
      ) : (
        <main className="game">
          <div className="board-col">
            {nameplate(orientation === 'w' ? 'b' : 'w')}
            <Board
              // Cada posición estrena tablero: no quedan selecciones ni coronaciones a medias.
              key={`${total}:${view ?? 'actual'}`}
              chess={shown}
              orientation={orientation}
              movable={movable}
              lastMove={last ? { from: last.from, to: last.to } : null}
              onMove={(from: Square, to: Square, promotion?: string) => void play(`${from}${to}${promotion ?? ''}`)}
            />
            {nameplate(orientation)}
          </div>

          <aside className="side">
            <p className={`status ${over ? 'over' : ''}`} role="status">
              {statusText(chess)}
            </p>

            {remote.offline && (
              <p className="banner bad" role="alert">
                Sin conexión con la app local: el tablero puede estar atrasado. Reintentando…
              </p>
            )}

            {!shared && local.error && !paused && (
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

            {!shared && local.live && (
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

            <MoveList moves={moves} view={view} onView={setViewPly} />

            {!shared && <ModelFeed notes={local.notes} moves={moves} names={{ w: playerName('w'), b: playerName('b') }} />}

            <div className="actions">
              {!shared && local.anyAi && !over && !paused && <button onClick={local.pause}>Pausar</button>}
              {hasHuman && (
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
              <button
                onClick={() => {
                  setViewPly(null)
                  game.restart()
                }}
              >
                Reiniciar
              </button>
              <button
                onClick={() => {
                  if (!shared) local.discard()
                  setViewPly(null)
                  setFlipped(false)
                  setPhase('setup')
                }}
              >
                {shared ? 'Salir' : 'Cambiar rival'}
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
