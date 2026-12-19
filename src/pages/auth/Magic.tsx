import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { getBackend } from '@/lib/backend'
import { useSessionStore } from '@/lib/session'
import { Spinner } from '@/components/ui'

export default function Magic() {
  const navigate = useNavigate()
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void (async () => {
      try {
        const token = new URLSearchParams(location.search).get('token')
        const b = await getBackend()
        if (token && b.mode === 'local') {
          const { consumeLocalMagicToken } = await import('@/lib/backend/local/client')
          consumeLocalMagicToken(token)
        }
        useSessionStore.getState().set({ user: await b.getUser() })
        void navigate({ to: '/' })
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e))
      }
    })()
  }, [navigate])
  return <div className="py-24 flex flex-col items-center gap-3">{error ? <p className="text-bad">{error}</p> : <><Spinner /><p className="text-ink-3">Signing you in…</p></>}</div>
}
