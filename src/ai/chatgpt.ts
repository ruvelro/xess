import OpenAI from 'openai'
import { OPENAI_EFFORTS, responsesSession } from './openai'
import type { ModelInfo, Provider } from './types'

/**
 * ChatGPT con el plan del jugador («Sign in with ChatGPT»). Solo existe en la
 * app local: el servidor de la app guarda los tokens y reenvía las peticiones,
 * así que aquí no hay ninguna credencial.
 */
export const chatgptProvider: Provider = {
  id: 'chatgpt',
  label: 'ChatGPT (tu plan)',
  needsKey: false,

  async listModels() {
    const res = await fetch('/api/chatgpt/models')
    const body = await res.json().catch(() => ({}))
    if (!res.ok) {
      throw Object.assign(new Error(body.error?.message ?? `ChatGPT respondió ${res.status}`), {
        status: res.status,
        code: body.error?.code,
      })
    }
    return (body.models as { id: string; name: string }[]).map<ModelInfo>((m) => ({
      ...m,
      provider: 'chatgpt',
      efforts: OPENAI_EFFORTS,
    }))
  },

  startSession({ model, effort, system, signal }) {
    const client = new OpenAI({
      apiKey: 'la-pone-la-app-local',
      baseURL: `${location.origin}/api/chatgpt`,
      dangerouslyAllowBrowser: true,
      // Un error del plan no debe reintentarse solo.
      maxRetries: 0,
    })
    return responsesSession(client, { model: model.id, effort, system, signal })
  },
}
