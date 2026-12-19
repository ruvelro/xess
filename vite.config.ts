import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { createHandler } from './server/core.js'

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

export default defineConfig({
  plugins: [react(), asApp && localApp],
  // 3000 es el puerto que OpenRouter admite como retorno OAuth en local, y
  // ChatGPT exige volver a 127.0.0.1.
  server: { port: PORT, strictPort: true, host: asApp ? '127.0.0.1' : undefined },
})
