// Wants: one-click "add to wants" from anywhere, and the state for badges / filled buttons.
import { useState } from 'react'
import { Link, useNavigate, useRouterState } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { rpc, useApiQuery } from './api'
import { useSession } from './session'
import { catalogue } from './catalogue/client'
import { cx, toast, toastError } from '@/components/ui'

export interface WantKeys {
  units: number
  items: number
  cards: string[]
  oracles: string[]
}

export const WANT_KEYS = ['want_keys'] as const

export function useWantKeys() {
  return useApiQuery<WantKeys>(WANT_KEYS, 'my_want_keys', undefined, { auth: true, staleTime: 30_000 })
}

export function useInvalidateWants() {
  const qc = useQueryClient()
  return () => {
    for (const k of [WANT_KEYS, ['my_lists'], ['my_wants']]) void qc.invalidateQueries({ queryKey: k })
  }
}

export interface WantTarget {
  id: string
  name: string
  oracleId?: string | null
}

export function useAddWant() {
  const { user } = useSession()
  const navigate = useNavigate()
  const href = useRouterState({ select: (s) => s.location.href })
  const invalidate = useInvalidateWants()
  return async (c: WantTarget, opts: { exact?: boolean; quantity?: number; silent?: boolean; list?: string | null } = {}) => {
    if (!user) {
      toast('Sign in to keep a wants list', 'Your wants list builds the cheapest, fewest-package basket for you.')
      void navigate({ to: '/auth/sign-in', search: { next: href } as never })
      return false
    }
    try {
      let oracle = c.oracleId ?? null
      if (!oracle && !opts.exact) oracle = (await catalogue.byIds([c.id]).catch(() => []))[0]?.oracleId ?? null
      await rpc('add_want', { p_card_id: c.id, p_oracle_id: oracle, p_name: c.name, p_quantity: opts.quantity ?? 1, p_exact: Boolean(opts.exact), p_list: opts.list ?? null })
      invalidate()
      if (!opts.silent) toast('Added to your wants', <span>{c.name}{opts.exact ? ' (this printing)' : ' (any printing)'} · <Link to="/wants" className="underline">Open wants</Link></span>, 'good')
      return true
    } catch (e) {
      toastError(e)
      return false
    }
  }
}

export function isWanted(keys: WantKeys | undefined, id: string, oracleId?: string | null) {
  if (!keys) return false
  return keys.cards.includes(id) || (oracleId != null && keys.oracles.includes(oracleId))
}

const heart = (filled: boolean) => (
  <svg viewBox="0 0 24 24" className="size-[18px]" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.9" aria-hidden>
    <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" strokeLinejoin="round" />
  </svg>
)

/** Round floating button for card tiles. */
export function WantFab({ card, className }: { card: WantTarget; className?: string }) {
  const keys = useWantKeys()
  const add = useAddWant()
  const [pulse, setPulse] = useState(false)
  const wanted = isWanted(keys.data, card.id, card.oracleId)
  return (
    <button
      type="button"
      aria-label={wanted ? `${card.name} is on your wants – add another` : `Add ${card.name} to wants`}
      title={wanted ? 'On your wants (click to add one more)' : 'Add to wants'}
      onClick={async (e) => {
        e.preventDefault()
        e.stopPropagation()
        if (await add(card)) {
          setPulse(true)
          setTimeout(() => setPulse(false), 700)
        }
      }}
      className={cx(
        'size-9 rounded-full flex items-center justify-center shadow-[var(--shadow-soft)] backdrop-blur transition-[background-color,color,opacity,scale] hover:scale-105',
        wanted ? 'bg-accent text-on-accent' : 'bg-white/90 text-ink hover:bg-white dark:bg-night/80 dark:text-ink',
        pulse && 'pulse-once',
        className,
      )}
    >
      {heart(wanted)}
    </button>
  )
}

export function WantHeart({ filled }: { filled: boolean }) {
  return heart(filled)
}
