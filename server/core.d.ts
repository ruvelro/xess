import type { IncomingMessage, ServerResponse } from 'node:http'

export function createHandler(opts: {
  port: number
}): (req: IncomingMessage, res: ServerResponse) => Promise<boolean>
