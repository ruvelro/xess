export type ProviderId = 'anthropic' | 'openai' | 'chatgpt' | 'openrouter' | 'local'

export interface ModelInfo {
  id: string
  name: string
  provider: ProviderId
  /** Niveles de razonamiento que se pueden pedir; vacío si el modelo no los admite. */
  efforts: string[]
  adaptiveThinking?: boolean
  maxTokens?: number
  /** Anthropic: el modelo puede declinar una petición y admite que otro la retome. */
  fallback?: boolean
  /** Dólares por token, cuando se conoce el precio del modelo. */
  pricing?: { input: number; output: number }
}

export interface StreamCallbacks {
  onThinking: (delta: string) => void
  onText: (delta: string) => void
}

/** Consumo de una jugada, sumando las correcciones si las hubo. */
export interface Usage {
  input: number
  output: number
  /** En dólares: lo que dice el proveedor en la respuesta (OpenRouter) o una estimación por precio de lista. */
  cost?: number
  /** El coste se ha calculado con el precio de lista del modelo, no lo ha dado el proveedor. */
  estimated?: boolean
}

export interface SessionOptions {
  apiKey: string
  model: ModelInfo
  effort: string
  system: string
  fen: string
  signal: AbortSignal
}

/** Conversación de una sola jugada: la primera petición y, si hace falta, las correcciones. */
export interface MoveSession {
  send: (userText: string, cb: StreamCallbacks) => Promise<string>
  /** Lo gastado hasta ahora en esta conversación. */
  usage: Usage
}

/** Lo que se sabe de un proveedor sin cargar su código. */
export interface ProviderMeta {
  id: ProviderId
  label: string
  needsKey: boolean
  keyHint?: string
  keyUrl?: string
}

export interface Provider {
  id: ProviderId
  listModels: (apiKey: string) => Promise<ModelInfo[]>
  startSession: (opts: SessionOptions) => MoveSession | Promise<MoveSession>
}
