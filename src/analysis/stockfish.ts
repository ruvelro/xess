// Stockfish en el navegador, como proceso aparte (un worker) al que se le habla en UCI. Es un
// programa con licencia GPL que va junto a Xess sin mezclarse con su código: se copia tal cual a
// `engine/` al compilar (ver vite.config.ts).
import { Chess } from 'chess.js'
import { MATE, parseScore } from './accuracy'

const DEPTH = 14

let worker: Worker | null = null
let queue: Promise<unknown> = Promise.resolve()

function engine(): Worker {
  if (worker) return worker
  const base = new URL('engine/', document.baseURI).href
  // Tras la almohadilla va dónde está el binario, que el motor no sabría encontrar por sí solo.
  worker = new Worker(`${base}stockfish.js#${base}stockfish.wasm`)
  worker.postMessage('uci')
  // Por defecto el motor valora de más la posición de quien mueve (le sirve para jugar, no para analizar).
  worker.postMessage('setoption name Contempt value 0')
  return worker
}

function search(fen: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const sf = engine()
    let score = 0
    const done = () => {
      sf.removeEventListener('message', onMessage)
      sf.removeEventListener('error', onError)
    }
    const onMessage = (e: MessageEvent) => {
      const line = String(e.data)
      if (line.startsWith('info ')) score = parseScore(line) ?? score
      else if (line.startsWith('bestmove')) {
        done()
        resolve(score)
      }
    }
    const onError = () => {
      done()
      // Un motor que ha fallado no se reutiliza: el siguiente intento arranca otro.
      worker?.terminate()
      worker = null
      reject(new Error('No se ha podido cargar Stockfish.'))
    }
    sf.addEventListener('message', onMessage)
    sf.addEventListener('error', onError)
    sf.postMessage(`position fen ${fen}`)
    sf.postMessage(`go depth ${DEPTH}`)
  })
}

/** Evaluación de una posición en centipeones, vista desde las blancas (positivo = mejor para ellas). */
export function evaluate(fen: string): Promise<number> {
  const chess = new Chess(fen)
  // Lo que ya está decidido no necesita motor.
  if (chess.isCheckmate()) return Promise.resolve(chess.turn() === 'w' ? -MATE : MATE)
  if (chess.isGameOver()) return Promise.resolve(0)
  const sign = chess.turn() === 'w' ? 1 : -1
  // De una en una: el motor solo piensa una posición a la vez.
  const result = queue.then(() => search(fen)).then((score) => sign * score)
  queue = result.catch(() => {})
  return result
}
