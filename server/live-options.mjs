import { parseArgs } from 'node:util'

export function liveOptions(args, envPort) {
  const { values, positionals } = parseArgs({
    args, allowPositionals:true, options:{ port:{ type:'string' } },
  })
  if (positionals.length > 1) throw new Error('Usage: npm run live -- [--port PORT] [project]')
  const raw = values.port ?? (envPort || '4173')
  const port = Number(raw)
  if (!/^\d+$/.test(raw) || port < 1 || port > 65535) {
    throw new Error((values.port === undefined ? 'MAIAR_PORT' : '--port') + ' must be a port number from 1 to 65535.')
  }
  return { port, project:positionals[0] ?? '.' }
}
