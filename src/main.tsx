import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

/** Si algo falla al pintar, mejor una explicación y una salida que una página en blanco. */
class Crash extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }

  static getDerivedStateFromError(error: Error) {
    return { error }
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children
    return (
      <main className="crash" role="alert">
        <h1>Xess ha tenido un problema</h1>
        <p className="muted">{error.message}</p>
        <p>
          Recargar suele bastar. Si vuelve a pasar, empieza de cero: se borran la partida en curso y la configuración,
          pero no tus claves ni las partidas terminadas.
        </p>
        <div className="actions">
          <button className="primary" onClick={() => location.reload()}>
            Recargar
          </button>
          <button
            onClick={() => {
              for (const key of ['xess.game', 'xess.setup', 'xess.series']) {
                try {
                  localStorage.removeItem(key)
                } catch {
                  /* almacenamiento bloqueado */
                }
              }
              location.reload()
            }}
          >
            Empezar de cero
          </button>
        </div>
      </main>
    )
  }
}

createRoot(document.getElementById('root')!).render(
  <Crash>
    <App />
  </Crash>,
)
