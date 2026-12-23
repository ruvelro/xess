import Anthropic from '@anthropic-ai/sdk'
import type { ModelInfo, Provider, Usage } from './types'

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']

// Modelos con clasificadores que pueden declinar una petición: se activa el
// fallback en servidor para que la partida no se quede a medias.
const FALLBACK_MODELS = new Set([
  'claude-fable-5-2',
  'claude-fable-5-1',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-sonnet-5-5',
])

function client(apiKey: string) {
  // La clave la pone cada jugador y solo vive en su navegador.
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true })
}

export const anthropicProvider: Provider = {
  id: 'anthropic',

  async listModels(apiKey) {
    const out: ModelInfo[] = []
    for await (const m of client(apiKey).models.list()) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const caps = (m as any).capabilities ?? {}
      const efforts = caps.effort?.supported
        ? EFFORTS.filter((e) => caps.effort?.[e]?.supported)
        : []
      out.push({
        id: m.id,
        name: m.display_name || m.id,
        provider: 'anthropic',
        efforts,
        adaptiveThinking: !!caps.thinking?.types?.adaptive?.supported,
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        maxTokens: (m as any).max_tokens ?? undefined,
      })
    }
    return out
  },

  startSession({ apiKey, model, effort, system, signal }) {
    const anthropic = client(apiKey)
    const messages: Anthropic.Beta.BetaMessageParam[] = []
    const useFallback = FALLBACK_MODELS.has(model.id)
    const usage: Usage = { input: 0, output: 0 }

    return {
      usage,
      async send(userText, cb) {
        messages.push({ role: 'user', content: userText })
        const stream = anthropic.beta.messages.stream(
          {
            model: model.id,
            max_tokens: Math.min(64000, model.maxTokens ?? 64000),
            system,
            messages,
            ...(model.adaptiveThinking
              ? { thinking: { type: 'adaptive' as const, display: 'summarized' as const } }
              : {}),
            ...(effort ? { output_config: { effort: effort as 'low' } } : {}),
            ...(useFallback
              ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const }
              : {}),
          },
          { signal },
        )
        for await (const event of stream) {
          if (event.type !== 'content_block_delta') continue
          if (event.delta.type === 'thinking_delta') cb.onThinking(event.delta.thinking)
          else if (event.delta.type === 'text_delta') cb.onText(event.delta.text)
        }
        const message = await stream.finalMessage()
        // Lo leído de caché también es entrada, aunque se cobre distinto.
        usage.input +=
          message.usage.input_tokens +
          (message.usage.cache_read_input_tokens ?? 0) +
          (message.usage.cache_creation_input_tokens ?? 0)
        usage.output += message.usage.output_tokens
        if (message.stop_reason === 'refusal') {
          throw new Error('El modelo ha declinado responder a esta petición.')
        }
        // El contenido vuelve tal cual (bloques de razonamiento incluidos) por si hay que corregir.
        messages.push({ role: 'assistant', content: message.content as Anthropic.Beta.BetaContentBlockParam[] })
        return message.content
          .flatMap((b) => (b.type === 'text' ? [b.text] : []))
          .join('')
      },
    }
  },
}
