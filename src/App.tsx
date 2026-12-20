import { useCallback, useEffect, useRef, useState } from 'react'
import { Chess, type Square } from 'chess.js'
import { EFFORT_LABELS, PROVIDERS, PROVIDER_ORDER, type ModelInfo, type ProviderId } from './ai'
import { requestMove, tryMove } from './ai/engine'
import { finishOpenRouterLogin } from './ai/openrouter'
import { Board } from './components/Board'
import { Connections } from './components/Connections'
import { MoveInput } from './components/MoveInput'
import { PlayerSetup } from './components/PlayerSetup'
import { loadKeys, loadSetup, saveKeys, saveSetup, type Keys, type PlayerConfig, type Setup } from './store'

interface ProviderModels {
  status: 'idle' | 'loading' | 'ready' | 'error'
  list: ModelInfo[]
  error?: string
}
export type ModelsState = Record<ProviderId, ProviderModels>

interface Note {
  comment: string
  thinking: string
  seconds: number
  attempts: number
}

interface Live {
  thinking: string
  text: string
  attempt: number
  startedAt: number
}

const idle: ProviderModels = { status: 'idle', list: [] }
const HUMAN: PlayerConfig = { kind: 'human' }

/** Lo que responde la app local; en la web estática no existe y queda en null. */
export interface AppInfo {
  chatgpt: { signedIn: boolean; email: string | null }
}

const post = (path: string, body: unknown = {}) =>
  fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

function describeError(err: unknown): string {
  const { status, code } = (err ?? {}) as { status?: number; code?: string }
  if (code === 'subscription_sharing_usage_limit_exceeded')
    return 'Has agotado el límite de tu plan de ChatGPT para esta app. Puedes revisarlo en chatgpt.com/settings/usage.'
  if (code === 'subscription_sharing_user_not_eligible')
    return 'Tu plan de ChatGPT no incluye el uso desde otras apps.'
  if (status === 401 || status === 403) return 'El proveedor ha rechazado la clave. Revísala en Conexiones.'
  if (status === 429) return 'Has alcanzado el límite de uso o no queda saldo en la cuenta.'
  if (status === 404) return 'Tu cuenta no tiene acceso a este modelo.'
  return err instanceof Error ? err.message : String(err)
}

function Elapsed({ since }: { since: number }) {
  const [, force] = useState(0)
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 1000)
    return () => clearInterval(id)
  }, [])
  return <>{Math.floor((Date.now() - since) / 1000)} s</>
}

export default function App() {
  const [keys, setKeys] = useState<Keys>(loadKeys)
  const [models, setModels] = useState<ModelsState>({
    anthropic: idle,
    openai: idle,
    chatgpt: idle,
    openrouter: idle,
    local: idle,
  })
  const [setup, setSetup] = useState<Setup>(loadSetup)
  const [phase, setPhase] = useState<'setup' | 'playing'>('setup')
  const [showConnections, setShowConnections] = useState(false)
  const [notice, setNotice] = useState('')
  const [app, setApp] = useState<AppInfo | null>(null)

  const chessRef = useRef(new Chess())
  const chess = chessRef.current
  const [tick, setTick] = useState(0)
  const [notes, setNotes] = useState<Record<number, Note>>({})
  const [live, setLive] = useState<Live | null>(null)
  const [aiError, setAiError] = useState('')
  // Partida compartida: nombre del agente que ha reclamado cada color, si lo hay.
  const [seats, setSeats] = useState<Record<'w' | 'b', string | null>>({ w: null, b: null })
  const [flipped, setFlipped] = useState(false)

  // ── Conexiones ────────────────────────────────────────────────────────────

  const loadModels = useCallback(async (id: ProviderId, key: string) => {
    setModels((m) => ({ ...m, [id]: { ...m[id], status: 'loading', error: undefined } }))
    try {
      const list = await PROVIDERS[id].listModels(key)
      setModels((m) => ({ ...m, [id]: { status: 'ready', list } }))
      return true
    } catch (err) {
      setModels((m) => ({ ...m, [id]: { status: 'error', list: [], error: describeError(err) } }))
      return false
    }
  }, [])

  const connect = useCallback(
    async (id: ProviderId, key: string) => {
      if (!(await loadModels(id, key))) return
      setKeys((k) => {
        const next = { ...k, [id]: key }
        saveKeys(next)
        return next
      })
    },
    [loadModels],
  )

  function disconnect(id: ProviderId) {
    const next = { ...keys }
    delete next[id]
    saveKeys(next)
    setKeys(next)
    setModels((m) => ({ ...m, [id]: idle }))
  }

  useEffect(() => {
    void loadModels('local', '')
    for (const [id, key] of Object.entries(loadKeys())) {
      if (key) void loadModels(id as ProviderId, key)
    }
    const url = new URL(location.href)
    const chatgptError = url.searchParams.get('chatgpt_error')
    if (chatgptError) setNotice(`ChatGPT: ${chatgptError}`)
    if (url.searchParams.has('chatgpt')) setShowConnections(true)
    if (chatgptError || url.searchParams.has('chatgpt')) window.history.replaceState(null, '', url.pathname)
    fetch('/api/app')
      .then((r) => r.json())
      .then((info: AppInfo & { app?: boolean }) => {
        if (!info.app) return
        setApp(info)
        if (info.chatgpt.signedIn) void loadModels('chatgpt', '')
      })
      .catch(() => {
        /* web estática: no hay app local detrás */
      })
    finishOpenRouterLogin()
      .then((key) => {
        if (key) {
          void connect('openrouter', key)
          setShowConnections(true)
        }
      })
      .catch((err) => setNotice(describeError(err)))
  }, [loadModels, connect])

  async function chatgptLogout() {
    await post('/auth/chatgpt/logout')
    setApp((a) => a && { chatgpt: { signedIn: false, email: null } })
    setModels((m) => ({ ...m, chatgpt: idle }))
  }

  const connected = PROVIDER_ORDER.filter((id) => models[id].status === 'ready')

  // ── Configuración ─────────────────────────────────────────────────────────

  function updateSetup(patch: Partial<Setup>) {
    const next = { ...setup, ...patch }
    setSetup(next)
    saveSetup(next)
  }

  // En una partida compartida mueven quienes estén mirando (personas o agentes), no este navegador.
  const shared = !!app && setup.shared
  const players: Record<'w' | 'b', PlayerConfig> = shared ? { w: HUMAN, b: HUMAN } : setup

  const modelOf = (p: PlayerConfig) =>
    p.kind === 'ai' ? models[p.provider].list.find((m) => m.id === p.modelId) : undefined
  const ready = (['w', 'b'] as const).every((c) => players[c].kind === 'human' || modelOf(players[c]))
  const loadingSaved = (['w', 'b'] as const).some((c) => {
    const p = players[c]
    return p.kind === 'ai' && ['idle', 'loading'].includes(models[p.provider].status) && !!keys[p.provider]
  })

  function playerName(c: 'w' | 'b') {
    const p = players[c]
    if (shared) return `${c === 'w' ? 'Blancas' : 'Negras'}${seats[c] ? ` · ${seats[c]}` : ''}`
    if (p.kind === 'human') return 'Humano'
    const name = modelOf(p)?.name ?? p.modelId
    return p.effort ? `${name} · ${EFFORT_LABELS[p.effort] ?? p.effort}` : name
  }

  // ── Partida ───────────────────────────────────────────────────────────────

  function newGame() {
    chess.reset()
    setNotes({})
    setAiError('')
    setLive(null)
    setFlipped(false)
    setTick((t) => t + 1)
  }

  const over = chess.isGameOver()
  const turn = chess.turn()
  const aiToMove = phase === 'playing' && !over && players[turn].kind === 'ai'

  useEffect(() => {
    if (!aiToMove || aiError) return
    const player = players[turn]
    if (player.kind !== 'ai') return
    const model = models[player.provider].list.find((m) => m.id === player.modelId)
    if (!model) {
      setAiError('El modelo elegido ya no está disponible.')
      return
    }
    const ctrl = new AbortController()
    const startedAt = Date.now()
    const ply = chess.history().length
    let thinking = ''
    setLive({ thinking: '', text: '', attempt: 1, startedAt })

    requestMove({
      apiKey: keys[player.provider] ?? '',
      model,
      effort: player.effort,
      fen: chess.fen(),
      history: chess.history(),
      giveLegalMoves: setup.giveLegalMoves,
      signal: ctrl.signal,
      onThinking: (d) => {
        thinking += d
        setLive((l) => l && { ...l, thinking: l.thinking + d })
      },
      onText: (d) => setLive((l) => l && { ...l, text: l.text + d }),
      onAttempt: (attempt) => setLive((l) => l && { ...l, attempt, text: '' }),
    })
      .then((res) => {
        if (ctrl.signal.aborted) return
        chess.move(res.san)
        setNotes((n) => ({
          ...n,
          [ply]: {
            comment: res.comment,
            thinking,
            seconds: Math.round((Date.now() - startedAt) / 1000),
            attempts: res.attempts,
          },
        }))
        setLive(null)
        setTick((t) => t + 1)
      })
      .catch((err) => {
        if (ctrl.signal.aborted) return
        setLive(null)
        setAiError(describeError(err))
      })
    return () => ctrl.abort()
    // La posición (tick) es lo que decide cuándo pedir jugada; el resto no cambia durante la partida.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [aiToMove, tick, aiError])

  // La partida compartida vive en la app local: aquí solo se refleja lo que llega.
  useEffect(() => {
    if (phase !== 'playing' || !shared) return
    const source = new EventSource('/api/game/events')
    source.onmessage = (e) => {
      const { moves, seats: taken } = JSON.parse(e.data) as {
        moves: string[]
        seats?: { white: string | null; black: string | null }
      }
      chess.reset()
      for (const san of moves) chess.move(san)
      setSeats({ w: taken?.white ?? null, b: taken?.black ?? null })
      setTick((t) => t + 1)
    }
    return () => source.close()
  }, [phase, shared, chess])

  /** Jugada de una persona (o de un agente que maneja la página), escrita o hecha en el tablero. */
  function play(text: string) {
    const san = tryMove(chess.fen(), text)
    if (!san) return false
    if (shared) void post('/api/game/move', { move: san })
    else {
      chess.move(san)
      setTick((t) => t + 1)
    }
    return true
  }

  function restart() {
    if (shared) void post('/api/game/reset')
    else newGame()
  }

  function undo() {
    if (shared) return void post('/api/game/undo')
    if (!chess.undo()) return
    while (players[chess.turn()].kind === 'ai' && chess.history().length) chess.undo()
    const len = chess.history().length
    setNotes((n) => Object.fromEntries(Object.entries(n).filter(([ply]) => Number(ply) < len)))
    setAiError('')
    setLive(null)
    setTick((t) => t + 1)
  }

  function status() {
    const side = turn === 'w' ? 'blancas' : 'negras'
    if (chess.isCheckmate()) return `Jaque mate. Ganan las ${turn === 'w' ? 'negras' : 'blancas'}.`
    if (chess.isStalemate()) return 'Tablas por ahogado.'
    if (chess.isThreefoldRepetition()) return 'Tablas por triple repetición.'
    if (chess.isInsufficientMaterial()) return 'Tablas por material insuficiente.'
    if (chess.isDraw()) return 'Tablas por la regla de los 50 movimientos.'
    return `Juegan las ${side}${chess.isCheck() ? ' · jaque' : ''}`
  }

  const history = chess.history({ verbose: true })
  const last = history[history.length - 1]
  const hasHuman = players.w.kind === 'human' || players.b.kind === 'human'
  const base = players.w.kind === 'ai' && players.b.kind === 'human' ? 'b' : 'w'
  // Un color reclamado por un agente solo lo mueve ese agente.
  const claimed = shared && !!seats[turn]
  const movable = phase === 'playing' && !over && players[turn].kind === 'human' && !claimed ? turn : null
  const nameplate = (c: 'w' | 'b') => (
    <div className="nameplate">
      <span className={`dot ${c}`} />
      {playerName(c)}
      {shared && seats[c] && (
        <button
          className="release"
          title="Quita a este agente del color para que pueda moverlo otro"
          onClick={() => void post('/api/game/release', { color: c === 'w' ? 'white' : 'black' })}
        >
          Liberar
        </button>
      )}
    </div>
  )
  const orientation = flipped ? (base === 'w' ? 'b' : 'w') : base
  const rows: { n: number; w?: string; b?: string }[] = []
  history.forEach((m, i) => {
    if (i % 2 === 0) rows.push({ n: i / 2 + 1, w: m.san })
    else rows[rows.length - 1].b = m.san
  })
  const feed = Object.entries(notes)
    .map(([ply, note]) => ({ ply: Number(ply), note }))
    .sort((a, b) => b.ply - a.ply)

  return (
    <div className="app">
      <header className="top">
        <h1>
          <span aria-hidden>♞</span> Xess
        </h1>
        <button onClick={() => setShowConnections(true)}>
          Conexiones
          <span className="count">{connected.filter((c) => c !== 'local').length}</span>
        </button>
      </header>

      {notice && (
        <p className="banner bad" role="alert">
          {notice} <button className="link" onClick={() => setNotice('')}>Cerrar</button>
        </p>
      )}

      {phase === 'setup' ? (
        <main className="setup">
          <div className="intro">
            <h2>Juega al ajedrez contra el modelo que elijas</h2>
            <p className="muted">
              Conecta tu cuenta, escoge rival y cuánto quieres que piense. También puedes sentar a
              dos modelos frente a frente y mirar.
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
                  — todas las ventanas abiertas ven y mueven la misma partida; pensada para que dos
                  personas o dos agentes jueguen cada uno desde la suya
                </small>
              </span>
            </label>
          )}
          {!shared && (
          <div className="players">
            {(['w', 'b'] as const).map((c) => (
              <PlayerSetup
                key={c}
                title={c === 'w' ? 'Blancas' : 'Negras'}
                value={setup[c]}
                models={models}
                connected={connected}
                onChange={(value) => updateSetup({ [c]: value })}
                onOpenConnections={() => setShowConnections(true)}
              />
            ))}
          </div>
          )}
          {!shared && (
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
          )}
          <button
            className="primary big"
            disabled={!ready}
            onClick={() => {
              // A una partida compartida se entra tal como esté; no se reinicia al unirse.
              if (shared) setNotes({})
              else newGame()
              setPhase('playing')
            }}
          >
            {loadingSaved ? 'Cargando modelos…' : shared ? 'Entrar en la partida' : 'Empezar partida'}
          </button>
        </main>
      ) : (
        <main className="game">
          <div className="board-col">
            {nameplate(orientation === 'w' ? 'b' : 'w')}
            <Board
              chess={chess}
              orientation={orientation}
              movable={movable}
              lastMove={last ? { from: last.from, to: last.to } : null}
              onMove={(from: Square, to: Square, promotion?: string) => void play(`${from}${to}${promotion ?? ''}`)}
            />
            {nameplate(orientation)}
          </div>

          <aside className="side">
            <p className={`status ${over ? 'over' : ''}`} role="status">
              {status()}
            </p>

            {aiError && (
              <div className="banner bad" role="alert">
                <p>{aiError}</p>
                <button onClick={() => setAiError('')}>Reintentar</button>
              </div>
            )}

            {live && (
              <section className="card live">
                <h3>
                  <span className="pulse" /> {playerName(turn)} está pensando · <Elapsed since={live.startedAt} />
                  {live.attempt > 1 && ` · intento ${live.attempt}`}
                </h3>
                {live.thinking && <p className="thinking">{live.thinking}</p>}
                {live.text && <p>{live.text}</p>}
              </section>
            )}

            {movable && <MoveInput key={history.length} legalMoves={chess.moves()} onSubmit={play} />}

            <section className="card moves">
              <h3>Jugadas</h3>
              {rows.length === 0 ? (
                <p className="muted">Aún no se ha movido ninguna pieza.</p>
              ) : (
                <ol>
                  {rows.map((r) => (
                    <li key={r.n}>
                      <span className="n">{r.n}.</span>
                      <span>{r.w}</span>
                      <span>{r.b}</span>
                    </li>
                  ))}
                </ol>
              )}
            </section>

            {feed.length > 0 && (
              <section className="card feed">
                <h3>Lo que dice el modelo</h3>
                {feed.map(({ ply, note }) => (
                  <article key={ply}>
                    <h4>
                      {Math.floor(ply / 2) + 1}
                      {ply % 2 === 0 ? '.' : '…'} {history[ply]?.san}
                      <span className="muted">
                        {' '}
                        · {note.seconds} s{note.attempts > 1 && ` · ${note.attempts} intentos`}
                      </span>
                    </h4>
                    {note.comment && <p>{note.comment}</p>}
                    {note.thinking && (
                      <details>
                        <summary>Ver razonamiento</summary>
                        <p className="thinking">{note.thinking}</p>
                      </details>
                    )}
                  </article>
                ))}
              </section>
            )}

            <div className="actions">
              {hasHuman && (
                <button onClick={undo} disabled={history.length === 0}>
                  Deshacer
                </button>
              )}
              <button onClick={() => setFlipped((f) => !f)}>Girar tablero</button>
              <button onClick={() => void navigator.clipboard.writeText(chess.pgn())} disabled={!history.length}>
                Copiar PGN
              </button>
              <button onClick={restart}>Reiniciar</button>
              <button
                onClick={() => {
                  if (!shared) newGame()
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
