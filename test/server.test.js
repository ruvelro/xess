import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHandler } from '../server/core.js'
import { createStatic } from '../server/static.js'

const tmp = mkdtempSync(join(tmpdir(), 'xess-test-'))
const dist = join(tmp, 'dist')
mkdirSync(join(dist, 'assets'), { recursive: true })
writeFileSync(join(dist, 'index.html'), '<!doctype html><title>Xess</title>')
writeFileSync(join(dist, 'assets', 'app.js'), 'console.log(1)')

let n = 0
let app

/** Arranca la app local entera (API + estáticos) en un puerto libre y con su propia carpeta de datos. */
async function start(home = join(tmp, `home-${++n}`)) {
  let handle
  const serveStatic = createStatic(dist)
  const server = createServer(async (req, res) => {
    if (!(await handle(req, res))) serveStatic(req, res)
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const base = `http://127.0.0.1:${server.address().port}`
  handle = createHandler({ port: server.address().port, home })
  const call = async (path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    })
    const text = await res.text()
    let data = text
    try {
      data = JSON.parse(text)
    } catch {
      /* no es JSON */
    }
    return { status: res.status, data, headers: res.headers }
  }
  return {
    base,
    home,
    call,
    /** Como lo haría la página: el navegador manda Origin en los POST. */
    page: (path, body = {}) => call(path, body, { Origin: base }),
    mcp: async (name, args = {}) => {
      const res = await call(
        '/mcp',
        { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } },
        { Accept: 'application/json, text/event-stream' },
      )
      return res.data.result
    },
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections()
        server.close(resolve)
      }),
  }
}

beforeEach(async () => {
  app = await start()
})
afterEach(async () => {
  await app.close()
})

describe('archivos estáticos', () => {
  it('sirve la página, también en rutas que no son archivos', async () => {
    for (const path of ['/', '/partida']) {
      const res = await app.call(path)
      expect(res.status).toBe(200)
      expect(res.data).toContain('<title>Xess</title>')
    }
  })

  it('manda cabeceras de seguridad y de caché', async () => {
    const page = await app.call('/')
    expect(page.headers.get('content-security-policy')).toContain("script-src 'self'")
    expect(page.headers.get('content-security-policy')).toContain('https://api.anthropic.com')
    expect(page.headers.get('x-content-type-options')).toBe('nosniff')
    expect(page.headers.get('cache-control')).toBe('no-cache')
    const asset = await app.call('/assets/app.js')
    expect(asset.headers.get('content-type')).toBe('text/javascript')
    expect(asset.headers.get('cache-control')).toContain('immutable')
  })

  it('un archivo que no existe es un 404', async () => {
    expect((await app.call('/assets/nope.js')).status).toBe(404)
  })

  it('una dirección mal codificada no tumba la app', async () => {
    expect((await app.call('/%E0%A4%A')).status).toBe(400)
    expect((await app.call('/')).status).toBe(200)
  })

  it('no deja salir de la carpeta', async () => {
    const res = await app.call('/..%2F..%2Fpackage.json')
    expect(res.status).toBe(404)
  })
})

describe('quién puede hablar con la API', () => {
  it('rechaza otros orígenes y otros nombres de host', async () => {
    expect((await app.call('/api/game', undefined, { Origin: 'http://evil.test' })).status).toBe(403)
    expect((await app.call('/api/game', {}, { Origin: 'http://evil.test' })).status).toBe(403)
  })

  it('exige JSON en los POST y un objeto como cuerpo', async () => {
    expect((await app.call('/api/game/move', 'move=e4', { 'Content-Type': 'text/plain' })).status).toBe(415)
    expect((await app.call('/api/game/move', 'null')).status).toBe(400)
    expect((await app.call('/api/game/move', '{mal')).status).toBe(400)
    expect((await app.call('/api/game/move', '[]')).status).toBe(400)
    expect((await app.call('/api/game/move', {})).status).toBe(400)
  })

  it('no conoce rutas inventadas', async () => {
    expect((await app.call('/api/nada')).status).toBe(404)
  })
})

describe('partida compartida', () => {
  it('empieza en la posición inicial y acepta jugadas en varias notaciones', async () => {
    const start = (await app.call('/api/game')).data
    expect(start.moves).toEqual([])
    expect(start.turn).toBe('white')
    expect(start.legalMoves).toHaveLength(20)
    expect((await app.call('/api/game/move', { move: 'e4' })).data.moves).toEqual(['e4'])
    expect((await app.call('/api/game/move', { move: 'e7e5' })).data.moves).toEqual(['e4', 'e5'])
    const illegal = await app.call('/api/game/move', { move: 'Ke3' })
    expect(illegal.status).toBe(400)
    expect(illegal.data.code).toBe('illegal')
  })

  it('reconoce el final de la partida', async () => {
    for (const move of ['f3', 'e5', 'g4', 'Qh4#']) await app.call('/api/game/move', { move })
    const state = (await app.call('/api/game')).data
    expect(state.status).toBe('checkmate')
    expect(state.legalMoves).toEqual([])
  })

  it('sin colores reclamados, deshacer y reiniciar están abiertos', async () => {
    await app.call('/api/game/move', { move: 'e4' })
    expect((await app.call('/api/game/undo', {})).data.moves).toEqual([])
    await app.call('/api/game/move', { move: 'd4' })
    expect((await app.call('/api/game/reset', {})).data.moves).toEqual([])
  })

  it('un color reclamado solo lo mueve quien tiene la ficha', async () => {
    const joined = await app.call('/api/game/join', { color: 'white', name: 'Agente\nA' })
    expect(joined.status).toBe(200)
    expect(joined.data.seats.white).toBe('Agente A')
    const { seat } = joined.data
    expect((await app.call('/api/game/join', { color: 'white', name: 'B' })).status).toBe(409)
    expect((await app.call('/api/game/join', { color: 'verde' })).status).toBe(400)
    expect((await app.call('/api/game/move', { move: 'e4' })).status).toBe(403)
    expect((await app.call('/api/game/move', { move: 'e4', seat: 'falsa' })).status).toBe(403)
    expect((await app.call('/api/game/move', { move: 'e4', seat })).status).toBe(200)
    // Las negras siguen libres: las mueve cualquiera.
    expect((await app.call('/api/game/move', { move: 'e5' })).status).toBe(200)
    expect((await app.call('/api/game/seat', { seat })).data.color).toBe('white')
  })

  it('con colores reclamados, un agente no puede liberar, deshacer ni reiniciar por su cuenta', async () => {
    const { seat } = (await app.call('/api/game/join', { color: 'white', name: 'A' })).data
    await app.call('/api/game/move', { move: 'e4', seat })
    expect((await app.call('/api/game/release', { color: 'white' })).status).toBe(403)
    expect((await app.call('/api/game/undo', {})).status).toBe(403)
    expect((await app.call('/api/game/reset', {})).status).toBe(403)
    expect((await app.call('/api/game')).data.moves).toEqual(['e4'])
    // Con su ficha sí puede reiniciar, y dejar su color.
    expect((await app.call('/api/game/reset', { seat })).data.moves).toEqual([])
    expect((await app.call('/api/game/leave', { seat })).data.seats.white).toBeNull()
  })

  it('la persona, desde la página, sí puede', async () => {
    const { seat } = (await app.call('/api/game/join', { color: 'white', name: 'A' })).data
    await app.call('/api/game/move', { move: 'e4', seat })
    expect((await app.page('/api/game/undo')).data.moves).toEqual([])
    expect((await app.page('/api/game/reset')).status).toBe(200)
    expect((await app.page('/api/game/release', { color: 'white' })).data.seats.white).toBeNull()
    expect((await app.call('/api/game/seat', { seat })).data.color).toBeNull()
  })

  it('esperar turno vuelve cuando mueve el rival, o al agotar el tiempo', async () => {
    const waiting = app.call('/api/game/wait?color=black&timeout=20')
    await app.call('/api/game/move', { move: 'e4' })
    expect((await waiting).data.turn).toBe('black')
    const started = Date.now()
    const timedOut = (await app.call('/api/game/wait?color=white&timeout=1')).data
    expect(timedOut.turn).toBe('black')
    expect(Date.now() - started).toBeGreaterThanOrEqual(900)
  })

  it('avisa en directo a quien mira', async () => {
    const res = await fetch(`${app.base}/api/game/events`)
    const reader = res.body.getReader()
    const next = async () => JSON.parse(new TextDecoder().decode((await reader.read()).value).replace(/^data: /, ''))
    expect((await next()).moves).toEqual([])
    await app.call('/api/game/move', { move: 'e4' })
    expect((await next()).moves).toEqual(['e4'])
    await reader.cancel()
  })

  it('la partida y los asientos sobreviven a cerrar la app', async () => {
    const { seat } = (await app.call('/api/game/join', { color: 'black', name: 'Persistente' })).data
    await app.call('/api/game/move', { move: 'e4' })
    await app.call('/api/game/move', { move: 'c5', seat })
    const file = join(app.home, 'game.json')
    await expect.poll(() => JSON.parse(readFileSync(file, 'utf8')).moves).toEqual(['e4', 'c5'])
    const again = await start(app.home)
    try {
      const state = (await again.call('/api/game')).data
      expect(state.moves).toEqual(['e4', 'c5'])
      expect(state.seats).toEqual({ white: null, black: 'Persistente' })
      expect((await again.call('/api/game/seat', { seat })).data.color).toBe('black')
    } finally {
      await again.close()
    }
  })

  it('un archivo de partida estropeado no impide arrancar', async () => {
    const home = join(tmp, 'roto')
    mkdirSync(home, { recursive: true })
    writeFileSync(join(home, 'game.json'), '{"moves":["e4","Ke8"]')
    const broken = await start(home)
    try {
      expect((await broken.call('/api/game')).data.moves).toEqual([])
    } finally {
      await broken.close()
    }
  })
})

describe('herramientas MCP', () => {
  it('un agente se une, espera su turno y mueve', async () => {
    const joined = await app.mcp('join_game', { color: 'white', name: 'Claude' })
    const seat = /seat token is (\w+)/.exec(joined.content[0].text)[1]
    expect((await app.mcp('wait_for_turn', { color: 'white', timeout_seconds: 1 })).content[0].text).toContain('It is your turn.')
    const moved = await app.mcp('make_move', { seat, move: 'e4' })
    expect(moved.content[0].text).toContain('Played e4.')
    expect(moved.isError).toBeUndefined()
    expect((await app.mcp('get_game')).content[0].text).toContain('Moves so far: 1. e4')
  })

  it('explica los errores en vez de mover', async () => {
    const joined = await app.mcp('join_game', { color: 'white', name: 'Claude' })
    const seat = /seat token is (\w+)/.exec(joined.content[0].text)[1]
    expect((await app.mcp('join_game', { color: 'white', name: 'Otro' })).isError).toBe(true)
    expect((await app.mcp('make_move', { seat: 'falsa', move: 'e4' })).isError).toBe(true)
    const illegal = await app.mcp('make_move', { seat, move: 'e5' })
    expect(illegal.isError).toBe(true)
    expect(illegal.content[0].text).toContain('Legal moves for white')
    await app.mcp('make_move', { seat, move: 'e4' })
    const early = await app.mcp('make_move', { seat, move: 'd4' })
    expect(early.content[0].text).toContain("It is black's turn, not yours")
  })

  it('reiniciar pide ficha cuando hay colores reclamados', async () => {
    expect((await app.mcp('new_game')).content[0].text).toContain('New game started.')
    const joined = await app.mcp('join_game', { color: 'black', name: 'Claude' })
    const seat = /seat token is (\w+)/.exec(joined.content[0].text)[1]
    expect((await app.mcp('new_game')).isError).toBe(true)
    expect((await app.mcp('new_game', { seat })).isError).toBeUndefined()
    expect((await app.mcp('leave_game', { seat })).content[0].text).toContain('You no longer play black.')
  })
})

describe('comentarios de los agentes', () => {
  it('se guardan con la jugada, por HTTP y por MCP, y se van al deshacer o reiniciar', async () => {
    await app.call('/api/game/move', { move: 'e4', comment: '  Tomo el centro.\n' })
    const joined = await app.mcp('join_game', { color: 'black', name: 'Claude' })
    const seat = /seat token is (\w+)/.exec(joined.content[0].text)[1]
    await app.mcp('make_move', { seat, move: 'e5', comment: 'Respondo igual.' })
    await app.call('/api/game/move', { move: 'Nf3' })
    expect((await app.call('/api/game')).data.comments).toEqual({ 0: 'Tomo el centro.', 1: 'Respondo igual.' })

    await app.page('/api/game/undo')
    await app.page('/api/game/undo')
    expect((await app.call('/api/game')).data.comments).toEqual({ 0: 'Tomo el centro.' })

    const home = app.home
    await expect.poll(() => JSON.parse(readFileSync(join(home, 'game.json'), 'utf8')).moves).toEqual(['e4'])
    await app.close()
    app = await start(home)
    expect((await app.call('/api/game')).data.comments).toEqual({ 0: 'Tomo el centro.' })
    await app.page('/api/game/reset')
    expect((await app.call('/api/game')).data.comments).toEqual({})
  })

  it('un comentario larguísimo se recorta y uno que no es texto se ignora', async () => {
    await app.call('/api/game/move', { move: 'e4', comment: 'x'.repeat(2000) })
    await app.call('/api/game/move', { move: 'e5', comment: { no: 'texto' } })
    const { comments } = (await app.call('/api/game')).data
    expect(comments[0]).toHaveLength(500)
    expect(comments[1]).toBeUndefined()
  })
})

describe('ChatGPT sin sesión', () => {
  it('dice que no hay sesión y no guarda nada sensible', async () => {
    const info = (await app.call('/api/app')).data
    expect(info).toEqual({ app: true, chatgpt: { signedIn: false, email: null } })
    const models = await app.call('/api/chatgpt/models')
    expect(models.status).toBe(401)
    expect(models.data.error.code).toBe('chatgpt_signed_out')
    expect(Object.keys(JSON.parse(readFileSync(join(app.home, 'chatgpt.json'), 'utf8')))).toEqual(['hostId'])
  })
})

process.on('exit', () => rmSync(tmp, { recursive: true, force: true }))
