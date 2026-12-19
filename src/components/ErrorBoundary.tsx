import { Component, type ReactNode } from 'react'
import { log } from '@/lib/log'

export class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state = { error: null as Error | null }
  static getDerivedStateFromError(error: Error) {
    return { error }
  }
  componentDidCatch(error: Error, info: { componentStack?: string | null }) {
    log.error('render error', { message: error.message, stack: info.componentStack ?? undefined })
  }
  render() {
    if (!this.state.error) return this.props.children
    return (
      <div className="min-h-dvh flex items-center justify-center p-6">
        <div className="max-w-md text-center">
          <p className="text-4xl mb-4" aria-hidden>⟡</p>
          <h1 className="text-xl font-semibold">Something broke on this page</h1>
          <p className="mt-2 text-ink-3 text-sm">The error has been logged. Reloading usually helps.</p>
          <pre className="mt-4 text-left text-xs bg-sunken p-3 rounded-lg overflow-auto">{this.state.error.message}</pre>
          <button className="mt-6 rounded-full bg-accent text-on-accent px-5 h-10 text-sm font-medium" onClick={() => location.reload()}>Reload</button>
        </div>
      </div>
    )
  }
}
