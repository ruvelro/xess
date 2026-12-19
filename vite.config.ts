import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// El puerto 3000 es el que OpenRouter admite como callback OAuth en localhost.
export default defineConfig({
  plugins: [react()],
  server: { port: 3000 },
})
