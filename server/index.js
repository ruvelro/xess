#!/usr/bin/env node
// Xess como app local: sirve la misma web que se publica y le añade lo de core.js.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHandler } from './core.js'
import { createStatic } from './static.js'

const DIST = join(fileURLToPath(new URL('..', import.meta.url)), 'dist')
const PORT = Number(process.env.PORT) || 1455

const URL_BASE = `http://127.0.0.1:${PORT}`
const stdio = process.argv[2] === 'mcp'
// En modo MCP la salida estándar es el canal del protocolo: los avisos van por stderr.
const say = stdio ? console.error : console.log

function serve() {
  if (!existsSync(join(DIST, 'index.html'))) {
    console.error('Falta la web compilada. Ejecuta antes: npm run build')
    process.exit(1)
  }
  const handle = createHandler({ port: PORT })
  return new Promise((resolve) => {
    const serveStatic = createStatic(DIST)
    const server = createServer(async (req, res) => {
      // Nada de lo que llegue en una petición debe poder cerrar la app.
      try {
        if (!(await handle(req, res))) serveStatic(req, res)
      } catch (err) {
        console.error(err)
        if (!res.headersSent) res.writeHead(500)
        res.end()
      }
    })
    server.on('error', (err) => {
      if (err.code !== 'EADDRINUSE') throw err
      console.error(
        `El puerto ${PORT} ya está en uso. Si es otra ventana de Xess, ábrela en ${URL_BASE}; si no, elige otro puerto: PORT=1456 npm run app`,
      )
      process.exit(1)
    })
    server.listen(PORT, '127.0.0.1', () => {
      say(`Xess está en ${URL_BASE}  (Ctrl+C para cerrar)`)
      resolve()
    })
  })
}

function openBrowser() {
  const cmd = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'cmd' : 'xdg-open'
  const args = process.platform === 'win32' ? ['/c', 'start', '', URL_BASE] : [URL_BASE]
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref()
}

if (stdio) {
  // `xess mcp`: servidor MCP por stdio para clientes que lanzan un proceso (p. ej. Claude Desktop).
  // Juega sobre la app que ya esté abierta; si no hay ninguna, la arranca aquí mismo.
  // En ese puerto puede haber otra cosa escuchando: solo vale si responde como Xess.
  const running = await fetch(`${URL_BASE}/api/app`)
    .then((r) => r.json())
    .then((info) => info?.app === true, () => false)
  if (!running) await serve()
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js')
  const { buildMcpServer, httpBackend } = await import('./mcp.js')
  await buildMcpServer(httpBackend(URL_BASE)).connect(new StdioServerTransport())
} else {
  await serve()
  if (!process.argv.includes('--no-open')) openBrowser()
}
