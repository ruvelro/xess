import { describe, expect, it } from 'vitest'
import { estimateCost, normalizeModelId, parseCatalog, priceOf } from '../src/ai/pricing'

const CATALOG = {
  data: [
    { id: 'anthropic/claude-opus-5.6', pricing: { prompt: '0.000004', completion: '0.00002' } },
    { id: 'anthropic/claude-opus-5.6:batch', pricing: { prompt: '0.000002', completion: '0.00001' } },
    { id: 'openai/gpt-6.2-sol', pricing: { prompt: '0.000002', completion: '0.00001' } },
    { id: 'google/gemini-x', pricing: { prompt: '0.000001', completion: '0.000002' } },
    { id: 'openai/gratis', pricing: { prompt: '0', completion: '0' } },
    { id: 42 },
  ],
}

describe('precios', () => {
  it('iguala los ids del catálogo y los de las API', () => {
    expect(normalizeModelId('anthropic/claude-opus-5.6')).toBe('claude-opus-5-6')
    expect(normalizeModelId('claude-opus-5-6')).toBe('claude-opus-5-6')
    expect(normalizeModelId('claude-opus-4-5-20251101')).toBe('claude-opus-4-5')
    expect(normalizeModelId('gpt-5-2025-08-07')).toBe('gpt-5')
    expect(normalizeModelId('openai/GPT-6.2-sol:batch')).toBe('gpt-6-2-sol')
  })

  it('se queda con Anthropic y OpenAI, sin variantes ni precios vacíos', () => {
    const table = parseCatalog(CATALOG)
    expect(table).toEqual({
      anthropic: { 'claude-opus-5-6': { input: 0.000004, output: 0.00002 } },
      openai: { 'gpt-6-2-sol': { input: 0.000002, output: 0.00001 } },
    })
    expect(parseCatalog(null)).toEqual({})
    expect(parseCatalog({ data: 'roto' })).toEqual({})
  })

  it('encuentra el precio de un modelo por su id de API y estima el coste', () => {
    const table = parseCatalog(CATALOG)
    const price = priceOf(table, 'anthropic', 'claude-opus-5-6')
    expect(price).toEqual({ input: 0.000004, output: 0.00002 })
    expect(priceOf(table, 'openai', 'gpt-6.2-sol')).toBeDefined()
    expect(priceOf(table, 'openai', 'claude-opus-5-6')).toBeUndefined()
    expect(priceOf(table, 'chatgpt', 'gpt-6.2-sol')).toBeUndefined()
    expect(estimateCost(price!, { input: 1_000_000, output: 100_000 })).toBeCloseTo(6)
  })
})
