import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { RouterProvider } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import '@fontsource-variable/geist/wght.css'
import './styles.css'
import { router } from './router'
import { startSession } from './lib/session'
import { ErrorBoundary } from './components/ErrorBoundary'
import { log } from './lib/log'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: { staleTime: 15_000, refetchOnWindowFocus: false, retry: 1 },
  },
})

window.addEventListener('unhandledrejection', (e) => log.error('unhandled rejection', { reason: String(e.reason) }))
window.addEventListener('error', (e) => log.error('window error', { message: e.message }))

void startSession()

// Service worker: activate new deploys right away and reload the page once they take over.
// Also checks for a new version every 15 minutes and whenever the tab comes back into view.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  void import('virtual:pwa-register').then(({ registerSW }) => {
    registerSW({
      immediate: true,
      onRegisteredSW(_url, reg) {
        if (!reg) return
        const check = () => void reg.update().catch(() => {})
        setInterval(check, 15 * 60_000)
        document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && check())
      },
    })
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} context={{}} />
      </QueryClientProvider>
    </ErrorBoundary>
  </StrictMode>,
)
