#!/usr/bin/env node
// Xess como app local: sirve la misma web que se publica y le añade lo de core.js.
import { spawn } from 'node:child_process'
import { createReadStream, existsSync, statSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createHandler } from './core.js'

const DIST = join(fileURLToPath(new URL('..', import.meta.url)), 'dist')
const PORT = Number(process.env.PORT) || 1455
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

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
    createServer(async (req, res) => {
      if (await handle(req, res)) return
      const path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname))
      let file = join(DIST, path)
      if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) {
        file = join(DIST, 'index.html')
      }
      res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream' })
      createReadStream(file).pipe(res)
    }).listen(PORT, '127.0.0.1', () => {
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
  const running = await fetch(`${URL_BASE}/api/app`).then((r) => r.ok, () => false)
  if (!running) await serve()
  const { StdioServerTransport } = await import('@modelcontextprotocol/sdk/server/stdio.js')
  const { buildMcpServer, httpBackend } = await import('./mcp.js')
  await buildMcpServer(httpBackend(URL_BASE)).connect(new StdioServerTransport())
} else {
  await serve()
  if (!process.argv.includes('--no-open')) openBrowser()
}
