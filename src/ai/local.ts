import { Chess } from 'chess.js'
import type { Provider } from './types'

/** Rival sin IA para probar el tablero sin gastar nada: mueve casi al azar. */
export const localProvider: Provider = {
  id: 'local',

  async listModels() {
    return [{ id: 'azar', name: 'Azar 1.0', provider: 'local', efforts: [] }]
  },

  startSession({ fen, signal }) {
    return {
      usage: { input: 0, output: 0 },
      async send(_text, cb) {
        await new Promise((r) => setTimeout(r, 500))
        if (signal.aborted) throw new DOMException('Aborted', 'AbortError')
        const moves = new Chess(fen).moves()
        const mate = moves.find((m) => m.endsWith('#'))
        const san = mate ?? moves[Math.floor(Math.random() * moves.length)]
        const text = `Elijo sin pensar demasiado.\nMOVE: ${san}`
        cb.onText(text)
        return text
      },
    }
  },
}
