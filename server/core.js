// Lo que la app local añade a la web: inicio de sesión con ChatGPT, un proxy
// para que los tokens no pasen por el navegador y una partida compartida entre
// ventanas. La web estática funciona igual sin nada de esto.
import { Chess } from 'chess.js'
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { buildMcpServer } from './mcp.js'

const AUTH = 'https://auth.openai.com'
const API = 'https://api.openai.com/v1'
const SCOPE = 'openid profile email offline_access resource.invoke chatgpt.tokens.use.direct'

const b64url = (buf) => Buffer.from(buf).toString('base64url')

function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

function redirect(res, location) {
  res.writeHead(302, { Location: location })
  res.end()
}

/** Escribe a un archivo aparte y lo cambia de nombre: un corte a medias no deja el bueno estropeado. */
async function writePrivate(dir, file, data) {
  await mkdir(dir, { recursive: true, mode: 0o700 })
  const tmp = `${file}.${process.pid}.tmp`
  await writeFile(tmp, data, { mode: 0o600 })
  await rename(tmp, file)
}

// Un inicio de sesión que no vuelve en este tiempo se da por abandonado.
const LOGIN_MS = 10 * 60_000
const COMMENT_MAX = 500

const badRequest = (message, status = 400) => Object.assign(new Error(message), { status })

/** Cuerpo JSON tal cual venga (MCP admite también listas). */
async function readBody(req) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > 4_000_000) throw badRequest('Petición demasiado grande.', 413)
    chunks.push(chunk)
  }
  if (!chunks.length) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw badRequest('El cuerpo no es JSON válido.')
  }
}

/** Cuerpo JSON que tiene que ser un objeto, como en toda la API propia. */
async function readJson(req) {
  const body = await readBody(req)
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    throw badRequest('El cuerpo debe ser un objeto JSON, por ejemplo {"move":"e4"}.')
  }
  return body
}

/**
 * @param opts.port puerto en el que escucha la app (decide qué orígenes se aceptan).
 * @param opts.home carpeta de datos; por defecto `~/.xess` o la variable XESS_HOME.
 */
export function createHandler({ port, home }) {
  const DIR = home || process.env.XESS_HOME || join(homedir(), '.xess')
  const FILE = join(DIR, 'chatgpt.json')
  const GAME_FILE = join(DIR, 'game.json')
  const origins = [`http://127.0.0.1:${port}`, `http://localhost:${port}`]
  const redirectUri = `http://127.0.0.1:${port}/auth/callback`

  // ── Credenciales de ChatGPT (archivo local, nunca en el navegador) ────────

  let store = null
  async function load() {
    if (store) return store
    try {
      store = JSON.parse(await readFile(FILE, 'utf8'))
    } catch {
      store = {}
    }
    if (!store.hostId) {
      store.hostId = randomUUID()
      await save()
    }
    return store
  }
  async function save() {
    await writePrivate(DIR, FILE, JSON.stringify(store, null, 2))
  }

  async function tokenRequest(params) {
    const res = await fetch(`${AUTH}/api/accounts/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ ...params, resource: API }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      const err = new Error(body.error_description || body.error || `OpenAI respondió ${res.status}`)
      err.code = body.error
      throw err
    }
    return body
  }

  function keepTokens(body) {
    store.tokens = {
      access: body.access_token,
      refresh: body.refresh_token ?? store.tokens?.refresh,
      expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000,
    }
    if (body.id_token) {
      // Solo para enseñar con qué cuenta se ha entrado; no se usa para autorizar nada.
      try {
        store.email = JSON.parse(Buffer.from(body.id_token.split('.')[1], 'base64url').toString()).email ?? null
      } catch {
        /* sin correo */
      }
    }
  }

  let refreshing = null
  async function accessToken() {
    const s = await load()
    if (!s.tokens?.access) return null
    if (s.tokens.expiresAt - Date.now() > 60_000) return s.tokens.access
    // El token de refresco rota: las renovaciones van de una en una.
    refreshing ??= tokenRequest({
      grant_type: 'refresh_token',
      client_id: s.clientId,
      refresh_token: s.tokens.refresh,
    })
      .then(async (body) => {
        keepTokens(body)
        await save()
      })
      .then(() => null)
      .catch(async (err) => {
        // OpenAI ha rechazado el token de refresco: la sesión ya no vale.
        if (err.code && err.code !== 'invalid_client') {
          delete store.tokens
          await save()
          return null
        }
        // Fallo de red o pasajero: la sesión se conserva, pero ahora no hay token válido.
        return err
      })
      .finally(() => {
        refreshing = null
      })
    const failed = await refreshing
    if (failed) {
      throw Object.assign(new Error('No se ha podido renovar la sesión de ChatGPT. Comprueba la conexión y reinténtalo.'), {
        status: 503,
        code: 'chatgpt_refresh_failed',
      })
    }
    return store.tokens?.access ?? null
  }

  const signedOut = (res) =>
    json(res, 401, { error: { message: 'La sesión de ChatGPT ha caducado. Vuelve a iniciar sesión en Conexiones.', code: 'chatgpt_signed_out' } })

  const pending = new Map()

  async function login(res) {
    const s = await load()
    const verifier = b64url(randomBytes(32))
    const state = b64url(randomBytes(16))
    const now = Date.now()
    for (const [key, entry] of pending) if (now - entry.at > LOGIN_MS) pending.delete(key)
    pending.set(state, { verifier, at: now })
    const params = new URLSearchParams({
      // La primera vez OpenAI registra la app y devuelve su client_id en el retorno.
      client_id: s.clientId ?? 'dynamic_agent_client',
      ...(s.clientId ? {} : { agent_name_hint: 'Xess' }),
      ext_agent_host_id: s.hostId,
      response_type: 'code',
      redirect_uri: redirectUri,
      scope: SCOPE,
      resource: API,
      state,
      nonce: b64url(randomBytes(16)),
      code_challenge_method: 'S256',
      code_challenge: b64url(createHash('sha256').update(verifier).digest()),
    })
    redirect(res, `${AUTH}/api/accounts/authorize?${params}`)
  }

  async function callback(url, res) {
    const fail = (msg) => redirect(res, `/?chatgpt_error=${encodeURIComponent(msg)}`)
    const entry = pending.get(url.searchParams.get('state') ?? '')
    pending.delete(url.searchParams.get('state') ?? '')
    if (!entry || Date.now() - entry.at > LOGIN_MS) return fail('La respuesta de OpenAI no corresponde a un inicio de sesión de esta app.')
    const { verifier } = entry
    if (url.searchParams.get('error')) return fail('No se ha autorizado el acceso.')
    const s = await load()
    const clientId = url.searchParams.get('client_id') ?? s.clientId
    try {
      const body = await tokenRequest({
        grant_type: 'authorization_code',
        client_id: clientId,
        code: url.searchParams.get('code') ?? '',
        code_verifier: verifier,
        redirect_uri: redirectUri,
      })
      if (!String(body.scope ?? SCOPE).includes('chatgpt.tokens.use.direct')) {
        return fail('La cuenta no ha concedido el uso del plan de ChatGPT.')
      }
      store.clientId = clientId
      keepTokens(body)
      await save()
      redirect(res, '/?chatgpt=ok')
    } catch (err) {
      fail(err.message)
    }
  }

  async function logout(res) {
    const s = await load()
    if (s.tokens?.refresh) {
      try {
        const conf = await (await fetch(`${AUTH}/.well-known/openid-configuration`)).json()
        if (conf.revocation_endpoint) {
          await fetch(conf.revocation_endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: new URLSearchParams({
              token: s.tokens.refresh,
              token_type_hint: 'refresh_token',
              client_id: s.clientId,
            }),
          })
        }
      } catch {
        /* sin red: al menos se borra aquí */
      }
    }
    delete store.tokens
    delete store.email
    await save()
    json(res, 200, { ok: true })
  }

  async function models(res) {
    const token = await accessToken()
    if (!token) return signedOut(res)
    const upstream = await fetch(`${API}/models`, { headers: { Authorization: `Bearer ${token}` } })
    const body = await upstream.json().catch(() => ({}))
    if (!upstream.ok) return json(res, upstream.status, body)
    const list = (body.models ?? body.data ?? [])
      .filter((m) => !m.visibility || m.visibility === 'list')
      .map((m) => ({ id: m.slug ?? m.id, name: m.display_name ?? m.slug ?? m.id }))
    json(res, 200, { models: list })
  }

  async function responses(req, res) {
    const token = await accessToken()
    if (!token) return signedOut(res)
    const body = await readJson(req)
    const ctrl = new AbortController()
    res.on('close', () => ctrl.abort())
    const upstream = await fetch(`${API}/responses`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      // El uso con plan de ChatGPT exige estas dos opciones en todas las peticiones.
      body: JSON.stringify({ ...body, store: false, stream: true }),
      signal: ctrl.signal,
    })
    res.writeHead(upstream.status, {
      'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
      'Cache-Control': 'no-store',
    })
    if (upstream.body) Readable.fromWeb(upstream.body).on('error', () => res.end()).pipe(res)
    else res.end()
  }

  // ── Partida compartida ───────────────────────────────────────────────────

  const game = new Chess()
  let version = 0
  const listeners = new Set()
  // Quién ha reclamado cada color: solo quien tenga la ficha puede mover esas piezas.
  const seats = { white: null, black: null }
  // Lo que dice cada agente al mover, por número de medio movimiento (0 = la primera jugada).
  let comments = {}

  // La partida y los asientos sobreviven a cerrar la app: se recuperan del disco al arrancar.
  try {
    const saved = JSON.parse(readFileSync(GAME_FILE, 'utf8'))
    for (const san of saved.moves ?? []) game.move(san)
    for (const [ply, text] of Object.entries(saved.comments ?? {})) {
      if (Number(ply) < game.history().length && typeof text === 'string') comments[ply] = text.slice(0, COMMENT_MAX)
    }
    for (const color of ['white', 'black']) {
      const seat = saved.seats?.[color]
      if (seat && typeof seat.name === 'string' && typeof seat.token === 'string') seats[color] = { name: seat.name, token: seat.token }
    }
  } catch {
    game.reset()
    comments = {}
  }

  let writing = Promise.resolve()
  function persist() {
    const data = JSON.stringify({ moves: game.history(), comments, seats })
    // De una en una y en orden; si el disco falla, la partida sigue en memoria.
    writing = writing
      .then(() => writePrivate(DIR, GAME_FILE, data))
      .catch(() => {})
  }

  function gameState() {
    let status = 'playing'
    if (game.isCheckmate()) status = 'checkmate'
    else if (game.isStalemate()) status = 'stalemate'
    else if (game.isDraw()) status = 'draw'
    return {
      version,
      moves: game.history(),
      fen: game.fen(),
      turn: game.turn() === 'w' ? 'white' : 'black',
      check: game.isCheck(),
      status,
      legalMoves: game.moves(),
      board: game.ascii(),
      comments,
      seats: { white: seats.white?.name ?? null, black: seats.black?.name ?? null },
    }
  }

  function changed() {
    version++
    persist()
    const data = `data: ${JSON.stringify(gameState())}\n\n`
    for (const l of listeners) l.write(data)
    for (const wake of waiters) wake()
  }

  const waiters = new Set()
  /** Se resuelve cuando le toca a `color`, cuando acaba la partida o al agotarse el tiempo. */
  function waitTurn(color, seconds) {
    return new Promise((resolve) => {
      const done = () => {
        const state = gameState()
        if (state.turn !== color && state.status === 'playing' && Date.now() < deadline) return
        clearTimeout(timer)
        waiters.delete(done)
        resolve(state)
      }
      const deadline = Date.now() + Math.min(Math.max(seconds || 30, 1), 50) * 1000
      const timer = setTimeout(done, deadline - Date.now() + 5)
      waiters.add(done)
      done()
    })
  }

  /** Ocupa un color libre y devuelve la ficha que hay que presentar para moverlo. */
  function joinSeat(color, name) {
    if (color !== 'white' && color !== 'black') return { error: 'color' }
    if (seats[color]) return { error: 'taken', name: seats[color].name }
    const label = String(name ?? '').replace(/\p{Cc}/gu, ' ').trim().slice(0, 40) || 'Agente'
    seats[color] = { name: label, token: randomBytes(12).toString('hex') }
    changed()
    return { seat: seats[color].token, color }
  }

  const seatOf = (token) => ['white', 'black'].find((c) => token && seats[c]?.token === token) ?? null
  const anySeat = () => !!(seats.white || seats.black)

  function releaseSeat(color) {
    if (!seats[color]) return false
    seats[color] = null
    changed()
    return true
  }

  function resetGame() {
    game.reset()
    comments = {}
    changed()
  }

  /** Devuelve 'ok', 'illegal' o 'seat' (el color que mueve está reclamado y la ficha no es la suya). */
  function applyMove(text, token, comment) {
    const turn = game.turn() === 'w' ? 'white' : 'black'
    if (seats[turn] && seats[turn].token !== token) return 'seat'
    try {
      const uci = /^([a-h][1-8])-?([a-h][1-8])=?([qrbn])?$/i.exec(text.trim())
      if (uci) game.move({ from: uci[1].toLowerCase(), to: uci[2].toLowerCase(), promotion: uci[3]?.toLowerCase() })
      else game.move(text.trim())
    } catch {
      return 'illegal'
    }
    const said = typeof comment === 'string' ? comment.replace(/\p{Cc}+/gu, ' ').trim().slice(0, COMMENT_MAX) : ''
    if (said) comments[game.history().length - 1] = said
    changed()
    return 'ok'
  }

  const backend = {
    state: async () => gameState(),
    move: async (text, token, comment) => {
      const result = applyMove(text, token, comment)
      return result === 'ok' ? { state: gameState() } : { error: result, state: gameState() }
    },
    join: async (color, name) => ({ ...joinSeat(color, name), state: gameState() }),
    leave: async (token) => {
      const color = seatOf(token)
      if (color) releaseSeat(color)
      return { color, state: gameState() }
    },
    seat: async (token) => seatOf(token),
    reset: async (token) => {
      if (anySeat() && !seatOf(token)) return { error: 'seat', state: gameState() }
      resetGame()
      return { state: gameState() }
    },
    wait: waitTurn,
  }

  async function mcp(req, res) {
    if (req.method !== 'POST') {
      res.writeHead(405, { Allow: 'POST' })
      return res.end()
    }
    // Sin sesiones: cada petición se atiende con un servidor MCP propio sobre la misma partida.
    const server = buildMcpServer(backend)
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    res.on('close', () => {
      void transport.close()
      void server.close()
    })
    await server.connect(transport)
    await transport.handleRequest(req, res, await readBody(req))
  }

  function events(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-store',
      Connection: 'keep-alive',
    })
    res.write(`data: ${JSON.stringify(gameState())}\n\n`)
    listeners.add(res)
    const ping = setInterval(() => res.write(': ping\n\n'), 25_000)
    req.on('close', () => {
      clearInterval(ping)
      listeners.delete(res)
    })
  }

  async function move(req, res) {
    const { move: text, seat, comment } = await readJson(req)
    if (typeof text !== 'string') return json(res, 400, { error: 'Falta "move", por ejemplo {"move":"e4"}.' })
    const result = applyMove(text, seat, comment)
    if (result === 'seat') {
      const state = gameState()
      return json(res, 403, { error: `Las ${state.turn === 'white' ? 'blancas' : 'negras'} las lleva ${state.seats[state.turn]}: solo quien tiene su ficha puede moverlas.`, code: 'seat', ...state })
    }
    if (result === 'illegal') return json(res, 400, { error: `"${text}" no es legal ahora.`, code: 'illegal', ...gameState() })
    json(res, 200, gameState())
  }

  // ── Enrutado ─────────────────────────────────────────────────────────────

  return async function handle(req, res) {
    const url = new URL(req.url ?? '/', origins[0])
    const path = url.pathname
    if (!path.startsWith('/api/') && !path.startsWith('/auth/') && path !== '/mcp') return false

    // Solo atiende a la propia app: ni otras webs abiertas en el navegador ni otros nombres de host.
    const host = `http://${req.headers.host}`
    const origin = req.headers.origin
    if (!origins.includes(host) || (origin && !origins.includes(origin))) {
      json(res, 403, { error: 'Origen no permitido.' })
      return true
    }
    const post = req.method === 'POST'
    // El navegador siempre manda Origin en un POST; curl y los clientes MCP, no. Distingue a la
    // persona que mira la página de un agente despistado, no de uno que quiera hacer trampas.
    const fromPage = !!origin
    const denied = (message) => {
      json(res, 403, { error: message, code: 'seat', ...gameState() })
      return true
    }
    if (post &&!String(req.headers['content-type'] ?? '').includes('application/json')) {
      json(res, 415, { error: 'Envía el cuerpo como application/json.' })
      return true
    }

    try {
      if (path === '/api/app') {
        const s = await load()
        json(res, 200, { app: true, chatgpt: { signedIn: !!s.tokens?.access, email: s.email ?? null } })
      } else if (path === '/auth/chatgpt/login') await login(res)
      else if (path === '/auth/callback') await callback(url, res)
      else if (path === '/auth/chatgpt/logout' && post) await logout(res)
      else if (path === '/api/chatgpt/models') await models(res)
      else if (path === '/api/chatgpt/responses' && post) await responses(req, res)
      else if (path === '/mcp') await mcp(req, res)
      else if (path === '/api/game' && !post) json(res, 200, gameState())
      else if (path === '/api/game/wait') {
        const side = url.searchParams.get('color') === 'black' ? 'black' : 'white'
        json(res, 200, await waitTurn(side, Number(url.searchParams.get('timeout'))))
      }
      else if (path === '/api/game/events') events(req, res)
      else if (path === '/api/game/move' && post) await move(req, res)
      else if (path === '/api/game/join' && post) {
        const { color, name } = await readJson(req)
        const joined = joinSeat(color, name)
        if (joined.error === 'color') json(res, 400, { error: 'Indica "color": "white" o "black".', code: 'color' })
        else if (joined.error) json(res, 409, { error: `Ese color ya lo lleva ${joined.name}.`, code: 'taken', ...gameState() })
        else json(res, 200, { seat: joined.seat, color, ...gameState() })
      } else if (path === '/api/game/leave' && post) {
        const color = seatOf((await readJson(req)).seat)
        if (color) releaseSeat(color)
        json(res, 200, { color, ...gameState() })
      } else if (path === '/api/game/seat' && post) {
        json(res, 200, { color: seatOf((await readJson(req)).seat) })
      } else if (path === '/api/game/release' && post) {
        // Lo usa la persona desde la página para echar a un agente que ya no está.
        // Un agente deja su color con /leave y su ficha; no puede quitarle el suyo a otro.
        if (!fromPage) return denied('Solo la persona, desde la página, puede liberar un color. Para dejar el tuyo usa /api/game/leave con tu ficha.')
        const { color } = await readJson(req)
        if (color === 'white' || color === 'black') releaseSeat(color)
        json(res, 200, gameState())
      }
      else if (path === '/api/game/undo' && post) {
        if (anySeat() && !fromPage) return denied('Con colores reclamados, solo la persona puede deshacer desde la página.')
        if (game.undo()) {
          delete comments[game.history().length]
          changed()
        }
        json(res, 200, gameState())
      } else if (path === '/api/game/reset' && post) {
        const { seat } = await readJson(req)
        if (anySeat() && !fromPage && !seatOf(seat)) return denied('Con colores reclamados, reiniciar exige la ficha de uno de ellos ("seat") o hacerlo desde la página.')
        resetGame()
        json(res, 200, gameState())
      } else json(res, 404, { error: 'No existe.' })
    } catch (err) {
      if (!res.headersSent) json(res, err.status ?? 500, { error: { message: err.message, code: err.code } })
      else res.end()
    }
    return true
  }
}
