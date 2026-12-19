import { useState } from 'react'

interface Props {
  legalMoves: string[]
  /** Devuelve false si la jugada no es legal. */
  onSubmit: (text: string) => boolean
}

/** Mover escribiendo: cómodo con teclado y lo más fiable para un agente que maneja la página. */
export function MoveInput({ legalMoves, onSubmit }: Props) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')

  return (
    <section className="card move-input">
      <h3>Mover escribiendo</h3>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const value = text.trim()
          if (!value) return
          if (onSubmit(value)) {
            setText('')
            setError('')
          } else setError(`«${value}» no es una jugada legal ahora.`)
        }}
      >
        <input
          type="text"
          aria-label="Jugada en notación algebraica"
          placeholder="e4, Nf3, O-O, e2e4…"
          autoComplete="off"
          spellCheck={false}
          value={text}
          onChange={(e) => setText(e.target.value)}
        />
        <button type="submit">Jugar</button>
      </form>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      <p className="legal muted">
        <span>Jugadas legales:</span> {legalMoves.join(' ')}
      </p>
    </section>
  )
}
