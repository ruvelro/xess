import type { IncomingMessage, ServerResponse } from 'node:http'

export function createHandler(opts: {
  port: number
  home?: string
}): (req: IncomingMessage, res: ServerResponse) => Promise<boolean>
