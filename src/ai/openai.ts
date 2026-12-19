import OpenAI from 'openai'
import type { ModelInfo, Provider } from './types'

// La API no dice qué modelos conversan, así que se descartan los que claramente no.
const NOT_CHAT = /embed|whisper|tts|audio|realtime|transcri|dall-e|image|moderation|sora|babbage|davinci|instruct|search|computer-use/i

const EFFORTS = ['minimal', 'low', 'medium', 'high', 'xhigh']

type Turn = { role: 'user' | 'assistant'; content: string }

export const openaiProvider: Provider = {
  id: 'openai',
  label: 'OpenAI',
  needsKey: true,
  keyHint: 'sk-…',
  keyUrl: 'https://platform.openai.com/api-keys',

  async listModels(apiKey) {
    const client = new OpenAI({ apiKey, dangerouslyAllowBrowser: true })
    const out: ModelInfo[] = []
    for await (const m of client.models.list()) {
      if (NOT_CHAT.test(m.id)) continue
      out.push({ id: m.id, name: m.id, provider: 'openai', efforts: EFFORTS })
    }
    return out.sort((a, b) => a.id.localeCompare(b.id))
  },

  startSession({ apiKey, model, effort, system, signal }) {
    const client = new OpenAI({ apiKey, dangerouslyAllowBrowser: true })
    const input: Turn[] = []

    async function run(cb: Parameters<ReturnType<Provider['startSession']>['send']>[1], withSummary: boolean) {
      const stream = await client.responses.create(
        {
          model: model.id,
          instructions: system,
          input,
          stream: true,
          ...(effort
            ? {
                reasoning: {
                  effort: effort as 'low',
                  ...(withSummary ? { summary: 'auto' as const } : {}),
                },
              }
            : {}),
        },
        { signal },
      )
      let text = ''
      for await (const event of stream) {
        if (event.type === 'response.output_text.delta') {
          text += event.delta
          cb.onText(event.delta)
        } else if (event.type === 'response.reasoning_summary_text.delta') {
          cb.onThinking(event.delta)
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
          const retry =
            err instanceof OpenAI.BadRequestError && /summary|verif/i.test(err.message)
          if (!retry) throw err
          text = await run(cb, false)
        }
        input.push({ role: 'assistant', content: text })
        return text
      },
    }
  },
}
