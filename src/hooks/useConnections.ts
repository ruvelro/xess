import { useCallback, useEffect, useState } from 'react'
import { PROVIDER_ORDER, loadProvider, type ModelInfo, type ProviderId } from '../ai'
import { finishOpenRouterLogin } from '../ai/openrouter-auth'
import { loadPrices, priceOf } from '../ai/pricing'
import { describeError } from '../errors'
import { loadKeys, saveKeys, type Keys } from '../store'

export interface ProviderModels {
  status: 'idle' | 'loading' | 'ready' | 'error'
  list: ModelInfo[]
  error?: string
}
export type ModelsState = Record<ProviderId, ProviderModels>

/** Lo que responde la app local; en la web estática no existe y queda en null. */
export interface AppInfo {
  chatgpt: { signedIn: boolean; email: string | null }
}

const idle: ProviderModels = { status: 'idle', list: [] }
const loading: ProviderModels = { status: 'loading', list: [] }

export const post = (path: string, body: unknown = {}) =>
  fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })

/** Los modelos de lo que ya estaba conectado se piden nada más abrir. */
function initialModels(): ModelsState {
  const keys = loadKeys()
  return {
    anthropic: keys.anthropic ? loading : idle,
    openai: keys.openai ? loading : idle,
    chatgpt: idle,
    openrouter: keys.openrouter ? loading : idle,
    local: loading,
  }
}

/** Cuentas conectadas y modelos disponibles de cada una. */
export function useConnections(opts: { onNotice: (text: string) => void; onOpen: () => void }) {
  const { onNotice, onOpen } = opts
  const [keys, setKeys] = useState<Keys>(loadKeys)
  const [models, setModels] = useState<ModelsState>(initialModels)
  const [app, setApp] = useState<AppInfo | null>(null)
  // Hasta saber si hay app local detrás no se puede decir que ChatGPT no esté disponible.
  const [appChecked, setAppChecked] = useState(false)

  const fetchModels = useCallback(
    (id: ProviderId, key: string): Promise<boolean> =>
      loadProvider(id)
        .then((provider) => provider.listModels(key))
        .then(async (list) => {
          // Con clave de Anthropic u OpenAI la API no dice el coste: se estima con el precio de lista,
          // que se vuelve a pedir en cada conexión.
          if (id !== 'anthropic' && id !== 'openai') return list
          const prices = await loadPrices()
          return list.map((model) => ({ ...model, pricing: priceOf(prices, id, model.id) }))
        })
        .then(
          (list) => {
            setModels((m) => ({ ...m, [id]: { status: 'ready', list } }))
            return true
          },
          (err) => {
            setModels((m) => ({ ...m, [id]: { status: 'error', list: [], error: describeError(err) } }))
            return false
          },
        ),
    [],
  )

  const connect = useCallback(
    async (id: ProviderId, key: string) => {
      setModels((m) => ({ ...m, [id]: { ...m[id], status: 'loading', error: undefined } }))
      if (!(await fetchModels(id, key))) return
      setKeys((k) => {
        const next = { ...k, [id]: key }
        saveKeys(next)
        return next
      })
    },
    [fetchModels],
  )

  function disconnect(id: ProviderId) {
    const next = { ...keys }
    delete next[id]
    saveKeys(next)
    setKeys(next)
    setModels((m) => ({ ...m, [id]: idle }))
  }

  useEffect(() => {
    void fetchModels('local', '')
    for (const [id, key] of Object.entries(loadKeys())) {
      if (key) void fetchModels(id as ProviderId, key)
    }
    fetch('/api/app')
      .then((r) => r.json())
      .then((info: AppInfo & { app?: boolean }) => {
        if (!info.app) return
        setApp(info)
        if (info.chatgpt.signedIn) {
          setModels((m) => ({ ...m, chatgpt: loading }))
          void fetchModels('chatgpt', '')
        }
      })
      .catch(() => {
        /* web estática: no hay app local detrás */
      })
      .finally(() => setAppChecked(true))
    finishOpenRouterLogin()
      .then((key) => {
        if (key) {
          void connect('openrouter', key)
          onOpen()
        }
      })
      .catch((err) => onNotice(describeError(err)))
  }, [fetchModels, connect, onNotice, onOpen])

  async function chatgptLogout() {
    await post('/auth/chatgpt/logout')
    setApp((a) => a && { chatgpt: { signedIn: false, email: null } })
    setModels((m) => ({ ...m, chatgpt: idle }))
  }

  const connected = PROVIDER_ORDER.filter((id) => models[id].status === 'ready')

  return { keys, models, app, appChecked, connected, connect, disconnect, chatgptLogout }
}
