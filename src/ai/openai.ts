import OpenAI from 'openai'
import type { ModelInfo, MoveSession, Provider, StreamCallbacks } from './types'

// La API no dice qué modelos conversan, así que se descartan los que claramente no.
const NOT_CHAT = /embed|whisper|tts|audio|realtime|transcri|dall-e|image|moderation|sora|babbage|davinci|instruct|search|computer-use/i

export const OPENAI_EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh']

type Turn = { role: 'user' | 'assistant'; content: string }

/** Conversación de una jugada sobre la Responses API; la comparten OpenAI con clave y ChatGPT con plan. */
export function responsesSession(
  client: OpenAI,
  opts: { model: string; effort: string; system: string; signal: AbortSignal },
): MoveSession {
  const input: Turn[] = []

  async function run(cb: StreamCallbacks, withSummary: boolean) {
    const stream = await client.responses.create(
      {
        model: opts.model,
        instructions: opts.system,
        input,
        stream: true,
        store: false,
        ...(opts.effort
          ? {
              reasoning: {
                effort: opts.effort as 'low',
                ...(withSummary ? { summary: 'auto' as const } : {}),
              },
            }
          : {}),
      },
      { signal: opts.signal },
    )
    let text = ''
    for await (const event of stream) {
      if (event.type === 'response.output_text.delta') {
        text += event.delta
        cb.onText(event.delta)
      } else if (event.type === 'response.reasoning_summary_text.delta') {
        cb.onThinking(event.delta)
      } else if (event.type === 'response.failed') {
        const error = event.response.error
        throw Object.assign(new Error(error?.message ?? 'El proveedor no ha completado la respuesta.'), {
          code: error?.code,
        })
      }
    }
    return text
  }

  return {
    async send(userText, cb) {
      input.push({ role: 'user', content: userText })
      let text: string
      try {
        text = await run(cb, true)
      } catch (err) {
        // Algunas cuentas no pueden pedir el resumen del razonamiento: se repite sin él.
        if (!(err instanceof OpenAI.BadRequestError) || !opts.effort) throw err
        text = await run(cb, false)
      }
      input.push({ role: 'assistant', content: text })
      return text
    },
  }
}

export const openaiProvider: Provider = {
  id: 'openai',
  label: 'OpenAI (clave API)',
  needsKey: true,
  keyHint: 'sk-…',
  keyUrl: 'https://platform.openai.com/api-keys',

  async listModels(apiKey) {
    const client = new OpenAI({ apiKey, dangerouslyAllowBrowser: true })
    const out: ModelInfo[] = []
    for await (const m of client.models.list()) {
      if (NOT_CHAT.test(m.id)) continue
      out.push({ id: m.id, name: m.id, provider: 'openai', efforts: OPENAI_EFFORTS })
    }
    return out.sort((a, b) => a.id.localeCompare(b.id))
  },

  startSession({ apiKey, model, effort, system, signal }) {
    const client = new OpenAI({ apiKey, dangerouslyAllowBrowser: true })
    return responsesSession(client, { model: model.id, effort, system, signal })
  },
}
