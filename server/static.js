// Sirve la web compilada (dist/) en la app local.
import { createReadStream, existsSync, statSync } from 'node:fs'
import { extname, join, normalize, sep } from 'node:path'
import { CSP } from './csp.js'

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.txt': 'text/plain; charset=utf-8',
}

const SECURITY = {
  'Content-Security-Policy': `${CSP}; frame-ancestors 'none'`,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
}

function plain(res, status, text) {
  if (res.headersSent) return res.end()
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY })
  res.end(text)
}

/** Devuelve el manejador de los archivos de `dist`. Nada de lo que llegue en una petición lo hace fallar. */
export function createStatic(dist) {
  return function serveStatic(req, res) {
    try {
      let path
      try {
        path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname))
      } catch {
        return plain(res, 400, 'Dirección no válida.')
      }
      let file = join(dist, path)
      if (!file.startsWith(dist + sep) || !existsSync(file) || statSync(file).isDirectory()) {
        // Un archivo que falta es un 404; el resto de rutas son de la propia página.
        if (extname(path)) return plain(res, 404, 'No existe.')
        file = join(dist, 'index.html')
      }
      const hashed = file.startsWith(join(dist, 'assets') + sep)
      res.writeHead(200, {
        'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream',
        // Los archivos de assets/ llevan el contenido en el nombre; la página se pide siempre.
        'Cache-Control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache',
        ...SECURITY,
      })
      createReadStream(file).on('error', () => res.destroy()).pipe(res)
    } catch (err) {
      console.error(err)
      plain(res, 500, 'Error interno.')
    }
  }
}
