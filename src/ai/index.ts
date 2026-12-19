import { anthropicProvider } from './anthropic'
import { chatgptProvider } from './chatgpt'
import { localProvider } from './local'
import { openaiProvider } from './openai'
import { openrouterProvider } from './openrouter'
import type { Provider, ProviderId } from './types'

export const PROVIDERS: Record<ProviderId, Provider> = {
  anthropic: anthropicProvider,
  openai: openaiProvider,
  chatgpt: chatgptProvider,
  openrouter: openrouterProvider,
  local: localProvider,
}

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
