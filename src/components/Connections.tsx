import { useState } from 'react'
import { PROVIDERS, type ProviderId } from '../ai'
import { startOpenRouterLogin } from '../ai/openrouter'
import type { ModelsState } from '../App'

interface Props {
  keys: Partial<Record<ProviderId, string>>
  models: ModelsState
  onConnect: (id: ProviderId, key: string) => void
  onDisconnect: (id: ProviderId) => void
  onClose: () => void
}

const KEYED: ProviderId[] = ['anthropic', 'openai', 'openrouter']

export function Connections({ keys, models, onConnect, onDisconnect, onClose }: Props) {
  const [drafts, setDrafts] = useState<Partial<Record<ProviderId, string>>>({})

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-label="Conexiones" onClick={(e) => e.stopPropagation()}>
        <header>
          <h2>Conexiones</h2>
          <button className="ghost" onClick={onClose} aria-label="Cerrar">
            ✕
          </button>
        </header>
        <p className="muted">
          Cada jugador usa su propia cuenta. Las claves se guardan solo en este navegador y viajan
          directamente al proveedor; Xess no tiene servidor que las vea.
        </p>

        {KEYED.map((id) => {
          const p = PROVIDERS[id]
          const state = models[id]
          const connected = !!keys[id]
          return (
            <section key={id} className="conn">
              <div className="conn-head">
                <h3>{p.label}</h3>
                {connected && state.status === 'ready' && (
                  <span className="badge ok">Conectado · {state.list.length} modelos</span>
                )}
                {state.status === 'loading' && <span className="badge">Comprobando…</span>}
                {state.status === 'error' && <span className="badge bad">Error</span>}
              </div>
              {state.status === 'error' && <p className="error-text">{state.error}</p>}

              {connected ? (
                <button onClick={() => onDisconnect(id)}>Desconectar</button>
              ) : (
                <>
                  {id === 'openrouter' && (
                    <>
                      <button className="primary" onClick={() => void startOpenRouterLogin()}>
                        Conectar cuenta con OAuth
                      </button>
                      <p className="muted small">
                        Una sola cuenta da acceso a los modelos de Claude, OpenAI y muchos más. O
                        pega una clave:
                      </p>
                    </>
                  )}
                  <form
                    className="key-form"
                    onSubmit={(e) => {
                      e.preventDefault()
                      const key = drafts[id]?.trim()
                      if (key) onConnect(id, key)
                    }}
                  >
                    <input
                      type="password"
                      autoComplete="off"
                      placeholder={`Clave API (${p.keyHint})`}
                      aria-label={`Clave API de ${p.label}`}
                      value={drafts[id] ?? ''}
                      onChange={(e) => setDrafts({ ...drafts, [id]: e.target.value })}
                    />
                    <button type="submit" disabled={!drafts[id]?.trim()}>
                      Conectar
                    </button>
                  </form>
                  <a className="small" href={p.keyUrl} target="_blank" rel="noreferrer">
                    Crear una clave ↗
                  </a>
                </>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
