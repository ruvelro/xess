// Precios por modelo para estimar el coste con clave de Anthropic u OpenAI, cuyas API dicen
// los tokens gastados pero no el dinero. Ninguno de los dos publica sus tarifas en un formato
// que una página pueda leer, así que salen del catálogo público de OpenRouter, que lista el
// precio oficial de cada modelo. Se piden de nuevo cada vez que se conecta una cuenta.
import type { ProviderId } from './types'

/** Dólares por token. */
export interface Price {
  input: number
  output: number
}
export type PriceTable = Partial<Record<ProviderId, Record<string, Price>>>

const CATALOG = 'https://openrouter.ai/api/v1/models'
const CACHE = 'xess.prices'
const FRESH_MS = 60_000
// Prefijo del catálogo → proveedor de Xess.
const VENDORS: Record<string, ProviderId> = { anthropic: 'anthropic', openai: 'openai' }

/**
 * Deja un id de modelo en una forma común al catálogo y a las API: sin fabricante, sin
 * variante, sin fecha de versión y con guiones en vez de puntos
 * (`anthropic/claude-opus-5.6` y `claude-opus-5-6-20261221` → `claude-opus-5-6`).
 */
export function normalizeModelId(id: string): string {
  return id
    .toLowerCase()
    .replace(/^[^/]*\//, '')
    .replace(/:.*$/, '')
    .replace(/\./g, '-')
    .replace(/-(\d{8}|\d{4}-\d{2}-\d{2})$/, '')
}

/** Convierte la respuesta del catálogo en una tabla por proveedor. */
export function parseCatalog(data: unknown): PriceTable {
  const table: PriceTable = {}
  const models = (data as { data?: unknown })?.data
  if (!Array.isArray(models)) return table
  for (const model of models as { id?: unknown; pricing?: { prompt?: unknown; completion?: unknown } }[]) {
    if (typeof model.id !== 'string') continue
    // Las variantes (`:batch`, `:free`…) tienen otro precio que la API normal.
    if (model.id.includes(':')) continue
    const provider = VENDORS[model.id.split('/')[0]]
    const input = Number(model.pricing?.prompt)
    const output = Number(model.pricing?.completion)
    if (!provider || !(input > 0) || !(output > 0)) continue
    ;(table[provider] ??= {})[normalizeModelId(model.id)] = { input, output }
  }
  return table
}

export function priceOf(table: PriceTable, provider: ProviderId, modelId: string): Price | undefined {
  return table[provider]?.[normalizeModelId(modelId)]
}

/** Coste estimado de un consumo con un precio dado. */
export const estimateCost = (price: Price, usage: { input: number; output: number }) =>
  usage.input * price.input + usage.output * price.output

function cached(): PriceTable {
  try {
    return (JSON.parse(localStorage.getItem(CACHE) ?? 'null') as PriceTable | null) ?? {}
  } catch {
    return {}
  }
}

let pending: { at: number; table: Promise<PriceTable> } | null = null

/** Tabla de precios al día. Si no hay red, la última que se guardó (o vacía: se verán solo tokens). */
export function loadPrices(): Promise<PriceTable> {
  // Conectar varias cuentas a la vez no debe pedir el catálogo varias veces.
  if (pending && Date.now() - pending.at < FRESH_MS) return pending.table
  // Con tope de tiempo: la lista de modelos espera a los precios y no debe quedarse colgada.
  const table = fetch(CATALOG, { signal: AbortSignal.timeout(8000) })
    .then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status)))))
    .then((data) => {
      const fresh = parseCatalog(data)
      if (!Object.keys(fresh).length) return cached()
      try {
        localStorage.setItem(CACHE, JSON.stringify(fresh))
      } catch {
        /* sin sitio: se usa igualmente en esta sesión */
      }
      return fresh
    })
    .catch(() => cached())
  pending = { at: Date.now(), table }
  return table
}
