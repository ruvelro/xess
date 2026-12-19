import OpenAI from 'openai'
import type { ModelInfo, Provider } from './types'

const BASE = 'https://openrouter.ai/api/v1'
const EFFORTS = ['low', 'medium', 'high', 'xhigh']
const VERIFIER_KEY = 'xess.openrouter.verifier'

export const openrouterProvider: Provider = {
  id: 'openrouter',
  label: 'OpenRouter',
  needsKey: true,
  keyHint: 'sk-or-…',
  keyUrl: 'https://openrouter.ai/settings/keys',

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

  startSession({ apiKey, model, effort, system, signal }) {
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
      async send(userText, cb) {
        messages.push({ role: 'user', content: userText })
        const stream = await client.chat.completions.create(
          {
            model: model.id,
            messages,
            stream: true,
            // `reasoning` es un parámetro propio de OpenRouter.
            ...(effort ? ({ reasoning: { effort } } as object) : {}),
          },
          { signal },
        )
        let text = ''
        for await (const chunk of stream) {
          const delta = chunk.choices[0]?.delta as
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

// ── OAuth (PKCE) ────────────────────────────────────────────────────────────

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '')
}

/** Lleva al jugador a OpenRouter para que autorice la app con su cuenta. */
export async function startOpenRouterLogin() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))
  sessionStorage.setItem(VERIFIER_KEY, verifier)
  const params = new URLSearchParams({
    callback_url: location.origin + location.pathname,
    code_challenge: base64url(new Uint8Array(digest)),
    code_challenge_method: 'S256',
  })
  location.href = `https://openrouter.ai/auth?${params}`
}

/** Si volvemos de OpenRouter con un código, lo canjea por una clave del usuario. */
export async function finishOpenRouterLogin(): Promise<string | null> {
  const url = new URL(location.href)
  const code = url.searchParams.get('code')
  const verifier = sessionStorage.getItem(VERIFIER_KEY)
  if (!code || !verifier) return null
  sessionStorage.removeItem(VERIFIER_KEY)
  url.searchParams.delete('code')
  history.replaceState(null, '', url.pathname + url.search)
  const res = await fetch(`${BASE}/auth/keys`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
  })
  if (!res.ok) throw new Error(`OpenRouter rechazó la autorización (${res.status}).`)
  const { key } = (await res.json()) as { key: string }
  return key
}
