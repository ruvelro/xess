import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { Chess, Square } from 'chess.js'

const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
const NAMES: Record<string, string> = { k: 'rey', q: 'dama', r: 'torre', b: 'alfil', n: 'caballo', p: 'peón' }
const FILES = 'abcdefgh'
/** Píxeles que hay que mover el dedo o el ratón para que cuente como arrastrar y no como tocar. */
const DRAG_START = 6

interface Props {
  chess: Chess
  orientation: 'w' | 'b'
  /** Color que puede mover ahora, o null si no le toca a un humano. */
  movable: 'w' | 'b' | null
  lastMove: { from: string; to: string } | null
  onMove: (from: Square, to: Square, promotion?: string) => void
}

interface Drag {
  from: Square
  /** Posición del puntero dentro del tablero. */
  x: number
  y: number
  startX: number
  startY: number
  moved: boolean
}

const squareOf = (el: Element | null) => el?.closest<HTMLElement>('[data-square]')?.dataset.square as Square | undefined

export function Board({ chess, orientation, movable, lastMove, onMove }: Props) {
  const [selected, setSelected] = useState<Square | null>(null)
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null)
  const [drag, setDrag] = useState<Drag | null>(null)
  const promoRef = useRef<HTMLDivElement>(null)

  const sel = selected && movable && chess.get(selected)?.color === movable ? selected : null
  const targets = sel ? chess.moves({ square: sel, verbose: true }) : []
  const kingInCheck = chess.isCheck()
    ? chess.board().flat().find((p) => p && p.type === 'k' && p.color === chess.turn())?.square
    : null

  useEffect(() => {
    if (promo) promoRef.current?.querySelector('button')?.focus()
  }, [promo])

  function attempt(from: Square, to: Square) {
    const move = chess.moves({ square: from, verbose: true }).find((m) => m.to === to)
    if (!move) return false
    setSelected(null)
    if (move.promotion) setPromo({ from, to })
    else onMove(from, to)
    return true
  }

  /** Tocar una casilla: mueve la pieza elegida si puede; si no, elige la que haya. */
  function choose(square: Square) {
    if (!movable) return
    if (sel && attempt(sel, square)) return
    setSelected(chess.get(square)?.color === movable ? square : null)
  }

  // Ratón, dedo y lápiz van por el mismo camino: tocar elige, arrastrar mueve.
  function pointerDown(e: PointerEvent<HTMLDivElement>) {
    if (!movable || promo || e.button !== 0) return
    const square = squareOf(e.target as Element)
    if (!square) return
    if (chess.get(square)?.color !== movable) return choose(square)
    const box = e.currentTarget.getBoundingClientRect()
    setSelected(square)
    setDrag({
      from: square,
      x: e.clientX - box.left,
      y: e.clientY - box.top,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    })
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  function pointerMove(e: PointerEvent<HTMLDivElement>) {
    if (!drag) return
    const box = e.currentTarget.getBoundingClientRect()
    const moved = drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > DRAG_START
    setDrag({ ...drag, x: e.clientX - box.left, y: e.clientY - box.top, moved })
  }

  function pointerUp(e: PointerEvent<HTMLDivElement>) {
    if (!drag) return
    setDrag(null)
    if (!drag.moved) return
    const to = squareOf(document.elementFromPoint(e.clientX, e.clientY))
    if (to && to !== drag.from) attempt(drag.from, to)
  }

  const ranks = orientation === 'w' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8]
  const files = orientation === 'w' ? [...FILES] : [...FILES].reverse()

  /** Con las flechas se recorre el tablero casilla a casilla. */
  function keyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
    const square = squareOf(e.target as Element)
    if (!step || !square) return
    const col = files.indexOf(square[0]) + step[0]
    const row = ranks.indexOf(Number(square[1])) + step[1]
    if (col < 0 || col > 7 || row < 0 || row > 7) return
    e.preventDefault()
    e.currentTarget.querySelector<HTMLElement>(`[data-square="${files[col]}${ranks[row]}"]`)?.focus()
  }

  const dragged = drag?.moved ? chess.get(drag.from) : undefined

  return (
    <div className="board-wrap">
      <div
        className={movable ? 'board interactive' : 'board'}
        onPointerDown={pointerDown}
        onPointerMove={pointerMove}
        onPointerUp={pointerUp}
        onPointerCancel={() => setDrag(null)}
        onKeyDown={keyDown}
      >
        {ranks.map((rank, r) =>
          files.map((file, f) => {
            const square = `${file}${rank}` as Square
            const piece = chess.get(square)
            const dark = (FILES.indexOf(file) + rank) % 2 === 1
            const target = targets.find((m) => m.to === square)
            const cls = [
              'sq',
              dark ? 'dark' : 'light',
              sel === square && 'selected',
              lastMove && (lastMove.from === square || lastMove.to === square) && 'last',
              kingInCheck === square && 'check',
              piece && piece.color === movable && 'own',
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <button
                key={square}
                className={cls}
                data-square={square}
                aria-label={`${square}${piece ? `, ${NAMES[piece.type]} ${piece.color === 'w' ? 'blanco' : 'negro'}` : ''}`}
                aria-pressed={sel === square || undefined}
                // El puntero ya se atiende arriba; esto es para teclado y lectores de pantalla.
                onClick={(e) => e.detail === 0 && choose(square)}
              >
                {f === 0 && <span className="coord rank">{rank}</span>}
                {r === 7 && <span className="coord file">{file}</span>}
                {piece && (
                  <span className={`piece ${piece.color}${dragged && drag?.from === square ? ' lifted' : ''}`}>
                    {GLYPH[piece.type]}&#xFE0E;
                  </span>
                )}
                {target && <span className={target.captured ? 'hint capture' : 'hint'} />}
              </button>
            )
          }),
        )}
        {dragged && drag && (
          <span className={`piece ${dragged.color} ghost`} style={{ left: drag.x, top: drag.y }} aria-hidden>
            {GLYPH[dragged.type]}&#xFE0E;
          </span>
        )}
      </div>
      {promo && (
        <div
          className="promo"
          role="dialog"
          aria-modal="true"
          aria-label="Elige la pieza de coronación"
          ref={promoRef}
          onKeyDown={(e) => e.key === 'Escape' && setPromo(null)}
        >
          {['q', 'r', 'b', 'n'].map((p) => (
            <button
              key={p}
              aria-label={NAMES[p]}
              onClick={() => {
                onMove(promo.from, promo.to, p)
                setPromo(null)
              }}
            >
              <span className={`piece ${chess.turn()}`}>{GLYPH[p]}&#xFE0E;</span>
            </button>
          ))}
          <button className="promo-cancel" onClick={() => setPromo(null)}>
            Cancelar
          </button>
        </div>
      )}
    </div>
  )
}
