export type ProviderId = 'anthropic' | 'openai' | 'chatgpt' | 'openrouter' | 'local'

export interface ModelInfo {
  id: string
  name: string
  provider: ProviderId
  /** Niveles de razonamiento que se pueden pedir; vacío si el modelo no los admite. */
  efforts: string[]
  adaptiveThinking?: boolean
  maxTokens?: number
}

export interface StreamCallbacks {
  onThinking: (delta: string) => void
  onText: (delta: string) => void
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
}

export interface Provider {
  id: ProviderId
  label: string
  needsKey: boolean
  keyHint?: string
  keyUrl?: string
  listModels: (apiKey: string) => Promise<ModelInfo[]>
  startSession: (opts: SessionOptions) => MoveSession
}
