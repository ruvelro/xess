import OpenAI from 'openai'
import type { ModelInfo, MoveSession, Provider, StreamCallbacks, Usage } from './types'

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
  const usage: Usage = { input: 0, output: 0 }

  async function run(cb: StreamCallbacks, reasoning: 'summary' | 'effort' | 'none') {
    const stream = await client.responses.create(
      {
        model: opts.model,
        instructions: opts.system,
        input,
        stream: true,
        store: false,
        ...(opts.effort && reasoning !== 'none'
          ? {
              reasoning: {
                effort: opts.effort as 'low',
                ...(reasoning === 'summary' ? { summary: 'auto' as const } : {}),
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
      } else if (event.type === 'response.completed') {
        usage.input += event.response.usage?.input_tokens ?? 0
        usage.output += event.response.usage?.output_tokens ?? 0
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
    usage,
    async send(userText, cb) {
      input.push({ role: 'user', content: userText })
      // Algunas cuentas no pueden pedir el resumen del razonamiento, y algunos modelos no
      // admiten nivel de razonamiento (o no el elegido): se va quitando hasta que lo acepten.
      const steps = opts.effort ? (['summary', 'effort', 'none'] as const) : (['none'] as const)
      let text = ''
      for (const [i, step] of steps.entries()) {
        try {
          text = await run(cb, step)
          break
        } catch (err) {
          if (!(err instanceof OpenAI.BadRequestError) || i === steps.length - 1) throw err
        }
      }
      input.push({ role: 'assistant', content: text })
      return text
    },
  }
}

export const openaiProvider: Provider = {
  id: 'openai',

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
