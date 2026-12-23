import { useState } from 'react'
import { EFFORT_LABELS, PROVIDERS, PROVIDER_ORDER, type ProviderId } from '../ai'
import type { ModelsState } from '../hooks/useConnections'
import type { PlayerConfig } from '../store'

interface Props {
  title: string
  value: PlayerConfig
  models: ModelsState
  connected: ProviderId[]
  onChange: (value: PlayerConfig) => void
  onOpenConnections: () => void
}

export function PlayerSetup({ title, value, models, connected, onChange, onOpenConnections }: Props) {
  const [filter, setFilter] = useState('')
  const isAi = value.kind === 'ai'

  function pickProvider(provider: ProviderId) {
    const first = models[provider].list[0]
    onChange({ kind: 'ai', provider, modelId: first?.id ?? '', effort: '' })
    setFilter('')
  }

  const list = isAi ? models[value.provider].list : []
  const model = isAi ? list.find((m) => m.id === value.modelId) : undefined
  const q = filter.trim().toLowerCase()
  const shown = q
    ? list.filter((m) => m.id === model?.id || `${m.name} ${m.id}`.toLowerCase().includes(q))
    : list

  return (
    <section className="card player-setup">
      <h3>{title}</h3>
      <div className="segmented" role="group" aria-label={`Quién juega con ${title.toLowerCase()}`}>
        <button className={!isAi ? 'on' : ''} onClick={() => onChange({ kind: 'human' })}>
          Humano
        </button>
        <button
          className={isAi ? 'on' : ''}
          onClick={() => !isAi && pickProvider(connected.find((c) => c !== 'local') ?? 'local')}
        >
          IA
        </button>
      </div>

      {isAi && (
        <>
          <label>
            Proveedor
            <select value={value.provider} onChange={(e) => pickProvider(e.target.value as ProviderId)}>
              {/* El proveedor guardado puede no estar conectado ahora: se muestra para que se entienda. */}
              {PROVIDER_ORDER.filter((id) => connected.includes(id) || id === value.provider).map((id) => (
                <option key={id} value={id} disabled={!connected.includes(id)}>
                  {PROVIDERS[id].label}
                  {!connected.includes(id) && ' (sin conectar)'}
                </option>
              ))}
            </select>
          </label>
          {connected.length <= 1 && (
            <button className="link" onClick={onOpenConnections}>
              Conecta Claude, ChatGPT u OpenAI para elegir sus modelos →
            </button>
          )}

          <label>
            Modelo
            {list.length > 12 && (
              <input
                type="search"
                placeholder={`Filtrar ${list.length} modelos…`}
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
              />
            )}
            <select
              value={value.modelId}
              onChange={(e) => onChange({ ...value, modelId: e.target.value, effort: '' })}
            >
              {!model && <option value="">Elige un modelo</option>}
              {shown.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </label>

          {model && model.efforts.length > 0 && (
            <label>
              Nivel de razonamiento
              <select value={value.effort} onChange={(e) => onChange({ ...value, effort: e.target.value })}>
                {['', ...model.efforts].map((e) => (
                  <option key={e} value={e}>
                    {EFFORT_LABELS[e] ?? e}
                  </option>
                ))}
              </select>
            </label>
          )}
        </>
      )}
    </section>
  )
}
