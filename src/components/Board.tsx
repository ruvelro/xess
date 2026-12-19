import { useState } from 'react'
import type { Chess, Square } from 'chess.js'

const GLYPH: Record<string, string> = { k: '♚', q: '♛', r: '♜', b: '♝', n: '♞', p: '♟' }
const NAMES: Record<string, string> = { k: 'rey', q: 'dama', r: 'torre', b: 'alfil', n: 'caballo', p: 'peón' }
const FILES = 'abcdefgh'

interface Props {
  chess: Chess
  orientation: 'w' | 'b'
  /** Color que puede mover ahora con el ratón, o null si no le toca a un humano. */
  movable: 'w' | 'b' | null
  lastMove: { from: string; to: string } | null
  onMove: (from: Square, to: Square, promotion?: string) => void
}

export function Board({ chess, orientation, movable, lastMove, onMove }: Props) {
  const [selected, setSelected] = useState<Square | null>(null)
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null)

  const sel = selected && movable && chess.get(selected)?.color === movable ? selected : null
  const targets = sel ? chess.moves({ square: sel, verbose: true }) : []
  const kingInCheck = chess.isCheck()
    ? chess.board().flat().find((p) => p && p.type === 'k' && p.color === chess.turn())?.square
    : null

  function attempt(from: Square, to: Square) {
    const move = chess.moves({ square: from, verbose: true }).find((m) => m.to === to)
    if (!move) return false
    setSelected(null)
    if (move.promotion) setPromo({ from, to })
    else onMove(from, to)
    return true
  }

  function click(square: Square) {
    if (!movable) return
    if (sel && attempt(sel, square)) return
    setSelected(chess.get(square)?.color === movable ? square : null)
  }

  const ranks = orientation === 'w' ? [8, 7, 6, 5, 4, 3, 2, 1] : [1, 2, 3, 4, 5, 6, 7, 8]
  const files = orientation === 'w' ? [...FILES] : [...FILES].reverse()

  return (
    <div className="board-wrap">
      <div className="board">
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
            ]
              .filter(Boolean)
              .join(' ')
            return (
              <button
                key={square}
                className={cls}
                aria-label={`${square}${piece ? `, ${NAMES[piece.type]} ${piece.color === 'w' ? 'blanco' : 'negro'}` : ''}`}
                onClick={() => click(square)}
                onDragOver={(e) => sel && e.preventDefault()}
                onDrop={() => sel && attempt(sel, square)}
              >
                {f === 0 && <span className="coord rank">{rank}</span>}
                {r === 7 && <span className="coord file">{file}</span>}
                {piece && (
                  <span
                    className={`piece ${piece.color}`}
                    draggable={movable === piece.color}
                    onDragStart={() => setSelected(square)}
                  >
                    {GLYPH[piece.type]}&#xFE0E;
                  </span>
                )}
                {target && <span className={target.captured ? 'hint capture' : 'hint'} />}
              </button>
            )
          }),
        )}
      </div>
      {promo && (
        <div className="promo" role="dialog" aria-label="Elige la pieza de coronación">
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
