// Structured client logging. Logs are JSON lines kept in a ring buffer (viewable in
// Settings → Developers) and mirrored to the console in development.
type Level = 'debug' | 'info' | 'warn' | 'error'
export interface LogEntry { ts: string; level: Level; msg: string; ctx?: Record<string, unknown> }

const buffer: LogEntry[] = []
function write(level: Level, msg: string, ctx?: Record<string, unknown>) {
  const e: LogEntry = { ts: new Date().toISOString(), level, msg, ctx }
  buffer.push(e)
  if (buffer.length > 300) buffer.shift()
  if (import.meta.env.DEV) {
    const fn = level === 'error' ? console.error : level === 'warn' ? console.warn : console.debug
    fn(JSON.stringify(e))
  }
}
export const log = {
  debug: (m: string, c?: Record<string, unknown>) => write('debug', m, c),
  info: (m: string, c?: Record<string, unknown>) => write('info', m, c),
  warn: (m: string, c?: Record<string, unknown>) => write('warn', m, c),
  error: (m: string, c?: Record<string, unknown>) => write('error', m, c),
  entries: () => [...buffer],
}
