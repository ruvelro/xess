import { useEffect, useRef, useState } from 'react'
import { PROVIDERS, type ProviderId } from '../ai'
import { startOpenRouterLogin } from '../ai/openrouter-auth'
import type { AppInfo, ModelsState } from '../hooks/useConnections'

interface Props {
  keys: Partial<Record<ProviderId, string>>
  models: ModelsState
  app: AppInfo | null
  onChatgptLogout: () => void
  onConnect: (id: ProviderId, key: string) => void
  onDisconnect: (id: ProviderId) => void
  onClose: () => void
}

const KEYED: ProviderId[] = ['anthropic', 'openai', 'openrouter']

export function Connections({ keys, models, app, onChatgptLogout, onConnect, onDisconnect, onClose }: Props) {
  const [drafts, setDrafts] = useState<Partial<Record<ProviderId, string>>>({})
  const dialog = useRef<HTMLDialogElement>(null)

  // Un <dialog> modal ya retiene el foco, se cierra con Escape y lo devuelve al botón que lo abrió.
  useEffect(() => {
    const el = dialog.current
    if (el && !el.open) el.showModal()
    return () => el?.close()
  }, [])

  return (
    <dialog
      className="modal"
      aria-label="Conexiones"
      ref={dialog}
      onClose={onClose}
      // Pinchar fuera del cuadro (en el fondo) lo cierra.
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="modal-body">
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

        <section className="conn">
          <div className="conn-head">
            <h3>ChatGPT (tu plan)</h3>
            {app?.chatgpt.signedIn && models.chatgpt.status === 'ready' && (
              <span className="badge ok">Conectado · {models.chatgpt.list.length} modelos</span>
            )}
            {models.chatgpt.status === 'loading' && <span className="badge">Comprobando…</span>}
            {models.chatgpt.status === 'error' && <span className="badge bad">Error</span>}
          </div>
          {models.chatgpt.status === 'error' && <p className="error-text">{models.chatgpt.error}</p>}
          {!app ? (
            <p className="muted small">
              Usar tu plan de ChatGPT (Go, Plus, Pro o Business) solo es posible en la app local de
              Xess: OpenAI exige que el inicio de sesión vuelva a tu propio ordenador. En esta web
              puedes usar una clave API.
            </p>
          ) : app.chatgpt.signedIn ? (
            <>
              {app.chatgpt.email && <p className="muted small">Sesión de {app.chatgpt.email}</p>}
              <button onClick={onChatgptLogout}>Cerrar sesión</button>
            </>
          ) : (
            <>
              <a className="button primary" href="/auth/chatgpt/login">
                Continuar con ChatGPT
              </a>
              <p className="muted small">
                El consumo sale de tu plan. No se comparten tus conversaciones ni tu memoria, y
                puedes desconectar Xess desde los ajustes de ChatGPT.
              </p>
            </>
          )}
        </section>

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
                  {id === 'anthropic' && (
                    <p className="muted small">
                      Anthropic no permite que apps de terceros inicien sesión con tu suscripción de
                      Claude, así que aquí solo vale la clave API (o Claude a través de OpenRouter).
                    </p>
                  )}
                </>
              )}
            </section>
          )
        })}
      </div>
    </dialog>
  )
}
