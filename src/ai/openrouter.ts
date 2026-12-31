import type { ModelInfo, Provider, Usage } from './types'

const BASE = 'https://openrouter.ai/api/v1'
const EFFORTS = ['low', 'medium', 'high', 'xhigh']

export const openrouterProvider: Provider = {
  id: 'openrouter',

  async listModels(apiKey) {
    // Comprueba la clave antes de dar la conexión por buena.
    const auth = await fetch(`${BASE}/key`, { headers: { Authorization: `Bearer ${apiKey}` } })
    if (!auth.ok) throw new Error(`OpenRouter no acepta la clave (${auth.status}).`)
    const res = await fetch(`${BASE}/models`)
    if (!res.ok) throw new Error(`No se pudo leer la lista de modelos (${res.status}).`)
    const { data } = (await res.json()) as {
      data: { id: string; name: string; supported_parameters?: string[] }[]
    }
    return data
      .map<ModelInfo>((m) => ({
        id: m.id,
        name: m.name || m.id,
        provider: 'openrouter',
        efforts: m.supported_parameters?.includes('reasoning') ? EFFORTS : [],
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
  },

  async startSession({ apiKey, model, effort, system, signal }) {
    // La lista de modelos no necesita el SDK; se descarga al empezar a jugar.
    const { default: OpenAI } = await import('openai')
    const usage: Usage = { input: 0, output: 0 }
    const client = new OpenAI({
      apiKey,
      baseURL: BASE,
      dangerouslyAllowBrowser: true,
      defaultHeaders: { 'X-Title': 'Xess' },
    })
    const messages: { role: 'system' | 'user' | 'assistant'; content: string }[] = [
      { role: 'system', content: system },
    ]
    return {
      usage,
      async send(userText, cb) {
        messages.push({ role: 'user', content: userText })
        const stream = await client.chat.completions.create(
          {
            model: model.id,
            messages,
            stream: true,
            stream_options: { include_usage: true },
            // `reasoning` es un parámetro propio de OpenRouter.
            ...(effort ? ({ reasoning: { effort } } as object) : {}),
          },
          { signal },
        )
        let text = ''
        for await (const chunk of stream) {
          // El último fragmento trae el consumo; OpenRouter añade además el coste en dólares.
          const spent = chunk.usage as { prompt_tokens?: number; completion_tokens?: number; cost?: number } | null | undefined
          if (spent) {
            usage.input += spent.prompt_tokens ?? 0
            usage.output += spent.completion_tokens ?? 0
            if (typeof spent.cost === 'number') usage.cost = (usage.cost ?? 0) + spent.cost
          }
          // Un fallo a mitad de respuesta llega como un fragmento más, con `error` en vez de texto.
          const failure = (chunk as { error?: { message?: string; code?: string | number } }).error
          if (failure) {
            const status = typeof failure.code === 'number' ? failure.code : undefined
            throw Object.assign(new Error(failure.message ?? 'OpenRouter no ha completado la respuesta.'), { status, code: failure.code })
          }
          const delta = chunk.choices?.[0]?.delta as
            | { content?: string | null; reasoning?: string | null }
            | undefined
          if (delta?.reasoning) cb.onThinking(delta.reasoning)
          if (delta?.content) {
            text += delta.content
            cb.onText(delta.content)
          }
        }
        messages.push({ role: 'assistant', content: text })
        return text
      },
    }
  },
}
