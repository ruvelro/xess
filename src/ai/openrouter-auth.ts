// Inicio de sesión de OpenRouter. Va aparte del proveedor para no arrastrar su SDK al arrancar.
const BASE = 'https://openrouter.ai/api/v1'
const VERIFIER_KEY = 'xess.openrouter.verifier'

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
