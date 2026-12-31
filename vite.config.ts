import { createReadStream, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { createHandler } from './server/core.js'
import { CSP } from './server/csp.js'

const PORT = 3000
// `npm run dev` arranca como la app local; `npm run dev:web` como la web estática.
const asApp = process.env.XESS_WEB !== '1'

const localApp: Plugin = {
  name: 'xess-local-app',
  configureServer(server) {
    const handle = createHandler({ port: PORT })
    server.middlewares.use((req, res, next) => {
      handle(req, res).then((handled) => !handled && next(), next)
    })
  },
}

// La web publicada no tiene servidor propio que mande cabeceras: la política va en la página.
// Solo al compilar, porque el servidor de desarrollo necesita scripts en línea.
const csp: Plugin = {
  name: 'xess-csp',
  apply: 'build',
  transformIndexHtml: () => [
    { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: CSP }, injectTo: 'head-prepend' },
  ],
}

// Stockfish va aparte, sin pasar por el empaquetador: es un programa GPL que la página arranca
// como worker. Se copia tal cual, con su licencia, a `engine/`.
const ENGINE: Record<string, [file: string, type: string]> = {
  'stockfish.js': ['src/stockfish.js', 'text/javascript'],
  'stockfish.wasm': ['src/stockfish.wasm', 'application/wasm'],
  'LICENSE.txt': ['Copying.txt', 'text/plain; charset=utf-8'],
}
const enginePath = (file: string) => fileURLToPath(new URL(`./node_modules/stockfish/${file}`, import.meta.url))

const engine: Plugin = {
  name: 'xess-engine',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const entry = ENGINE[/^\/engine\/([\w.]+)$/.exec((req.url ?? '').split(/[?#]/)[0])?.[1] ?? '']
      if (!entry) return next()
      res.setHeader('Content-Type', entry[1])
      createReadStream(enginePath(entry[0])).on('error', next).pipe(res)
    })
  },
  generateBundle() {
    for (const [name, [file]] of Object.entries(ENGINE)) {
      this.emitFile({ type: 'asset', fileName: `engine/${name}`, source: readFileSync(enginePath(file)) })
    }
  },
}

export default defineConfig({
  // Rutas relativas: la misma compilación sirve en la raíz (app local) y en una subcarpeta (GitHub Pages).
  base: './',
  plugins: [react(), csp, engine, asApp && localApp],
  // 3000 es el puerto que OpenRouter admite como retorno OAuth en local, y
  // ChatGPT exige volver a 127.0.0.1.
  server: { port: PORT, strictPort: true, host: asApp ? '127.0.0.1' : undefined },
  test: { include: ['test/**/*.test.{ts,js}'] },
})
