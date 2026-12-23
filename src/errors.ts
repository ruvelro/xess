/** Traduce un error de un proveedor a algo que el jugador pueda entender y arreglar. */
export function describeError(err: unknown): string {
  const { status, code } = (err ?? {}) as { status?: number; code?: string }
  if (code === 'subscription_sharing_usage_limit_exceeded')
    return 'Has agotado el límite de tu plan de ChatGPT para esta app. Puedes revisarlo en chatgpt.com/settings/usage.'
  if (code === 'subscription_sharing_user_not_eligible')
    return 'Tu plan de ChatGPT no incluye el uso desde otras apps.'
  if (code === 'chatgpt_signed_out') return 'Tu sesión de ChatGPT ha caducado. Vuelve a iniciar sesión en Conexiones.'
  if (code === 'chatgpt_refresh_failed')
    return 'No se ha podido renovar la sesión de ChatGPT. Comprueba la conexión y reinténtalo.'
  if (status === 401 || status === 403) return 'El proveedor ha rechazado la clave. Revísala en Conexiones.'
  if (status === 429) return 'Has alcanzado el límite de uso o no queda saldo en la cuenta.'
  if (status === 404) return 'Tu cuenta no tiene acceso a este modelo.'
  return err instanceof Error ? err.message : String(err)
}
