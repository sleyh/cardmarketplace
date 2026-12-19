import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { qk, rpc, useApiQuery } from '@/lib/api'
import { getBackend } from '@/lib/backend'
import { useSession } from '@/lib/session'
import { useT } from '@/lib/i18n'
import { timeAgo } from '@/lib/format'
import { usePrefs } from '@/lib/store'
import { RequireAuth, useTitle } from '@/components/common'
import { Button, Empty, Input, Skeleton, cx, toastError } from '@/components/ui'

interface Conv { id: string; order_id: string | null; subject: string; last_message_at: string; others: { id: string; username: string; display_name: string; avatar_url: string | null }[] | null; last_body: string | null; unread: number }
interface Msg { id: string; sender_id: string | null; body: string; created_at: string }

export function Thread({ conversationId }: { conversationId: string }) {
  const t = useT()
  const { user } = useSession()
  const lang = usePrefs((p) => p.lang)
  const qc = useQueryClient()
  const msgs = useApiQuery<Msg[]>(qk.messages(conversationId), 'list_messages', { p_conversation: conversationId }, { auth: true })
  const [body, setBody] = useState('')
  const [typing, setTyping] = useState<number>(0)
  const [online, setOnline] = useState<number>(0)
  const chan = useRef<{ send: (t: string) => void; close: () => void } | null>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const lastTyping = useRef(0)

  useEffect(() => {
    let closed = false
    void getBackend().then((b) => {
      if (closed) return
      chan.current = b.channel(conversationId, (e) => {
        if (e.userId === user?.id) return
        if (e.type === 'typing') setTyping(Date.now())
        if (e.type === 'here' || e.type === 'typing') setOnline(Date.now())
        if (e.type === 'here-ping') chan.current?.send('here')
      })
      chan.current.send('here-ping')
    })
    const ping = setInterval(() => chan.current?.send('here'), 20_000)
    const tick = setInterval(() => setTyping((x) => (x && Date.now() - x > 3000 ? 0 : x)), 1000)
    return () => {
      closed = true
      clearInterval(ping)
      clearInterval(tick)
      chan.current?.close()
    }
  }, [conversationId, user?.id])

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
    if (msgs.data?.length) void rpc('mark_read', { p_conversation: conversationId }).then(() => {
      void qc.invalidateQueries({ queryKey: qk.unread })
      void qc.invalidateQueries({ queryKey: qk.conversations })
    })
  }, [msgs.data, conversationId, qc])

  const send = async (e: React.FormEvent) => {
    e.preventDefault()
    const text = body.trim()
    if (!text) return
    setBody('')
    try {
      await rpc('send_message', { p_conversation: conversationId, p_body: text })
      void qc.invalidateQueries({ queryKey: qk.messages(conversationId) })
      void qc.invalidateQueries({ queryKey: qk.conversations })
    } catch (err) {
      setBody(text)
      toastError(err)
    }
  }

  return (
    <div className="flex flex-col h-full">
      <div className="flex-1 overflow-y-auto px-4 py-4 space-y-2" aria-live="polite">
        {msgs.isLoading ? <Skeleton className="h-20" /> : (msgs.data ?? []).map((m) => {
          const mine = m.sender_id === user?.id
          if (!m.sender_id) return <p key={m.id} className="text-center text-xs text-ink-3 py-1">{m.body} · {timeAgo(m.created_at, lang)}</p>
          return (
            <div key={m.id} className={cx('flex', mine ? 'justify-end' : 'justify-start')}>
              <div className={cx('max-w-[75%] rounded-2xl px-3.5 py-2 text-sm', mine ? 'bg-accent text-on-accent rounded-br-md' : 'bg-sunken rounded-bl-md')}>
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                <p className={cx('text-[10px] mt-0.5', mine ? 'opacity-75' : 'text-ink-3')}>{timeAgo(m.created_at, lang)}</p>
              </div>
            </div>
          )
        })}
        <div ref={endRef} />
      </div>
      <div className="px-4 h-5 text-xs text-ink-3">{typing ? `… ${t('is typing…')}` : online && Date.now() - online < 45_000 ? '● online' : ''}</div>
      <form onSubmit={send} className="flex gap-2 p-3 border-t border-line">
        <Input value={body} placeholder={t('Type a message…')} aria-label={t('Type a message…')} maxLength={4000}
          onChange={(e) => {
            setBody(e.target.value)
            if (Date.now() - lastTyping.current > 1500) { chan.current?.send('typing'); lastTyping.current = Date.now() }
          }} />
        <Button type="submit" disabled={!body.trim()}>{t('Send')}</Button>
      </form>
    </div>
  )
}

export default function Messages() {
  const t = useT()
  useTitle(t('Messages'))
  const params = useParams({ strict: false }) as { id?: string }
  const lang = usePrefs((p) => p.lang)
  const convs = useApiQuery<Conv[]>(qk.conversations, 'list_conversations', undefined, { auth: true })
  const active = params.id ?? null
  const current = convs.data?.find((c) => c.id === active)

  return (
    <RequireAuth>
      <h1 className="text-2xl font-semibold mb-6">{t('Messages')}</h1>
      <div className="grid md:grid-cols-[300px_1fr] rounded-[var(--radius-card)] border border-line bg-surface overflow-hidden h-[70dvh]">
        <ul className={cx('border-r border-line overflow-y-auto', active && 'max-md:hidden')}>
          {convs.isLoading && <li className="p-4"><Skeleton className="h-12" /></li>}
          {convs.data?.length === 0 && <li className="p-6 text-sm text-ink-3">No conversations yet. Message a seller from their profile.</li>}
          {convs.data?.map((c) => (
            <li key={c.id}>
              <Link to="/messages/$id" params={{ id: c.id }} className={cx('block px-4 py-3 border-b border-line hover:bg-sunken/60', c.id === active && 'bg-sunken')}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-sm truncate">{c.subject || c.others?.map((o) => o.username).join(', ') || 'Conversation'}</span>
                  {c.unread > 0 && <span className="min-w-5 h-5 px-1.5 rounded-full bg-accent text-on-accent text-[11px] flex items-center justify-center">{c.unread}</span>}
                </div>
                <p className="text-xs text-ink-3 truncate mt-0.5">{c.order_id ? `with ${c.others?.map((o) => o.username).join(', ')} · ` : ''}{c.last_body ?? ''}</p>
                <p className="text-[11px] text-ink-3">{timeAgo(c.last_message_at, lang)}</p>
              </Link>
            </li>
          ))}
        </ul>
        <div className={cx('min-w-0 flex flex-col', !active && 'max-md:hidden')}>
          {active ? (
            <>
              <div className="px-4 py-3 border-b border-line flex items-center gap-3 text-sm">
                <Link to="/messages" className="md:hidden text-ink-3">←</Link>
                <span className="font-medium">{current?.subject || current?.others?.map((o) => o.display_name || o.username).join(', ')}</span>
                {current?.order_id && <Link to="/orders/$id" params={{ id: current.order_id }} className="ml-auto text-accent">View order →</Link>}
                {!current?.order_id && current?.others?.[0] && <Link to="/u/$username" params={{ username: current.others[0].username }} className="ml-auto text-accent">Profile →</Link>}
              </div>
              <div className="flex-1 min-h-0"><Thread conversationId={active} /></div>
            </>
          ) : <div className="m-auto"><Empty title="Select a conversation" icon="✉" /></div>}
        </div>
      </div>
    </RequireAuth>
  )
}
