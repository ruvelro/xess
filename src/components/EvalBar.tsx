import { formatEval, winPercent } from '../analysis/accuracy'

interface Props {
  /** Evaluación de la posición que se ve, en centipeones para las blancas; undefined mientras se calcula. */
  cp: number | undefined
  orientation: 'w' | 'b'
}

/** Barra de ventaja junto al tablero: cuanto más blanca, mejor para las blancas. */
export function EvalBar({ cp, orientation }: Props) {
  const white = cp === undefined ? 50 : winPercent(cp)
  const label = cp === undefined ? '…' : formatEval(cp)
  return (
    <div
      className={`evalbar ${orientation === 'b' ? 'flipped' : ''}`}
      role="img"
      aria-label={cp === undefined ? 'Evaluando la posición' : `Evaluación de Stockfish: ${label}`}
      title={cp === undefined ? 'Evaluando…' : `Stockfish: ${label}`}
    >
      <div className="evalbar-white" style={{ height: `${white}%` }} />
      <span className={cp !== undefined && cp < 0 ? 'evalbar-label black' : 'evalbar-label'}>{label}</span>
    </div>
  )
}
