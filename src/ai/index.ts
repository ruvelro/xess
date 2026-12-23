import type { Provider, ProviderId, ProviderMeta } from './types'

/** Datos de cada proveedor que hacen falta para pintar la interfaz. */
export const PROVIDERS: Record<ProviderId, ProviderMeta> = {
  anthropic: {
    id: 'anthropic',
    label: 'Claude (Anthropic)',
    needsKey: true,
    keyHint: 'sk-ant-…',
    keyUrl: 'https://platform.claude.com/settings/keys',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI (clave API)',
    needsKey: true,
    keyHint: 'sk-…',
    keyUrl: 'https://platform.openai.com/api-keys',
  },
  chatgpt: { id: 'chatgpt', label: 'ChatGPT (tu plan)', needsKey: false },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    needsKey: true,
    keyHint: 'sk-or-…',
    keyUrl: 'https://openrouter.ai/settings/keys',
  },
  local: { id: 'local', label: 'Sin IA (prueba)', needsKey: false },
}

// El código de cada proveedor (y su SDK) solo se descarga cuando se usa.
const LOADERS: Record<ProviderId, () => Promise<Provider>> = {
  anthropic: () => import('./anthropic').then((m) => m.anthropicProvider),
  openai: () => import('./openai').then((m) => m.openaiProvider),
  chatgpt: () => import('./chatgpt').then((m) => m.chatgptProvider),
  openrouter: () => import('./openrouter').then((m) => m.openrouterProvider),
  local: () => import('./local').then((m) => m.localProvider),
}

export const loadProvider = (id: ProviderId) => LOADERS[id]()

export const PROVIDER_ORDER: ProviderId[] = ['anthropic', 'openai', 'chatgpt', 'openrouter', 'local']

export const EFFORT_LABELS: Record<string, string> = {
  '': 'Por defecto del modelo',
  minimal: 'Mínimo',
  low: 'Bajo',
  medium: 'Medio',
  high: 'Alto',
  xhigh: 'Muy alto',
  max: 'Máximo',
}

export * from './types'
