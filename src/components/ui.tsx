// Cardloft design system: small, consistent primitives used everywhere.
import { forwardRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react'
import * as RDialog from '@radix-ui/react-dialog'
import * as RTabs from '@radix-ui/react-tabs'
import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'
import { create } from 'zustand'
import { cardImage } from '@/lib/catalogue/query'
import { CONDITION_LABEL, flag } from '@/lib/format'
import { log } from '@/lib/log'

/** Class names; later Tailwind utilities override conflicting earlier ones (e.g. a custom width beats the default w-full). */
export const cx = (...a: ClassValue[]) => twMerge(clsx(a))

// ---------------------------------------------------------------- Button
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'link'
type Size = 'sm' | 'md' | 'lg'
export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
}
const variants: Record<Variant, string> = {
  primary: 'bg-accent-grad text-on-accent shadow-[var(--shadow-glow)] hover:brightness-110 active:brightness-95',
  secondary: 'bg-surface text-ink border border-line-strong hover:border-ink-3 hover:bg-sunken/60',
  ghost: 'text-ink-2 hover:bg-sunken hover:text-ink',
  danger: 'bg-bad text-white hover:opacity-90',
  link: 'text-accent underline-offset-4 hover:underline px-0',
}
const sizes: Record<Size, string> = { sm: 'h-8 px-3.5 text-sm gap-1.5', md: 'h-10 px-5 text-sm gap-2', lg: 'h-12 px-7 text-[15px] gap-2' }
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'primary', size = 'md', loading, className, children, disabled, ...rest }, ref) {
  return (
    <button
      ref={ref}
      className={cx('inline-flex items-center justify-center rounded-full font-medium transition-[background-color,border-color,filter,color] duration-150 disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap', variants[variant], variant !== 'link' && sizes[size], className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading && <Spinner className="size-4" />}
      {children}
    </button>
  )
})

export function Spinner({ className }: { className?: string }) {
  return (
    <svg className={cx('animate-spin', className ?? 'size-5')} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

// ---------------------------------------------------------------- Form fields
const fieldBase = 'w-full rounded-xl border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-3 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20 disabled:opacity-60'
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement>>(function Input({ className, ...p }, ref) {
  return <input ref={ref} className={cx(fieldBase, 'h-10', className)} {...p} />
})
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cx(fieldBase, 'py-2 min-h-24', className)} {...p} />
})
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, children, ...p }, ref) {
  return (
    <select ref={ref} className={cx(fieldBase, 'h-10 pr-8 appearance-none bg-[length:12px] bg-[right_12px_center] bg-no-repeat', className)}
      style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%236f675e' stroke-width='1.6' fill='none'/%3E%3C/svg%3E\")" }} {...p}>
      {children}
    </select>
  )
})
export function Field({ label, hint, error, children, htmlFor }: { label: string; hint?: string; error?: string; children: ReactNode; htmlFor?: string }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium text-ink-2">{label}</label>
      {children}
      {error ? <p className="text-xs text-bad" role="alert">{error}</p> : hint ? <p className="text-xs text-ink-3">{hint}</p> : null}
    </div>
  )
}
export function Checkbox({ label, checked, onChange, id }: { label: string; checked: boolean; onChange: (v: boolean) => void; id?: string }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm text-ink-2 cursor-pointer select-none" htmlFor={id}>
      <input id={id} type="checkbox" className="size-4 rounded accent-[var(--color-accent)]" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      {label}
    </label>
  )
}

// ---------------------------------------------------------------- Surfaces
export function Card({ className, children, ...p }: { className?: string; children: ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cx('rounded-[var(--radius-card)] border border-line bg-surface', className)} {...p}>{children}</div>
}
export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div>
        <h1 className="text-3xl sm:text-4xl font-semibold tracking-[-0.03em] text-ink">{title}</h1>
        {subtitle && <p className="mt-2 text-ink-3 max-w-2xl text-pretty">{subtitle}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  )
}
export function Section({ title, action, children, className }: { title: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cx('mt-10', className)}>
      <div className="flex items-baseline justify-between mb-4">
        <h2 className="text-xl font-semibold tracking-[-0.02em]">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}
export function Empty({ title, children, icon }: { title: string; children?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="flex flex-col items-center text-center py-16 px-6 rounded-[var(--radius-card)] border border-dashed border-line-strong">
      <div className="text-3xl mb-3 opacity-70" aria-hidden>{icon ?? '◇'}</div>
      <p className="font-medium">{title}</p>
      {children && <div className="mt-2 text-sm text-ink-3 max-w-md">{children}</div>}
    </div>
  )
}
export function Skeleton({ className }: { className?: string }) {
  return <div className={cx('skeleton rounded-lg', className)} aria-hidden />
}

// ---------------------------------------------------------------- Badges
type Tone = 'neutral' | 'accent' | 'good' | 'warn' | 'bad'
const tones: Record<Tone, string> = {
  neutral: 'bg-sunken text-ink-2',
  accent: 'bg-accent-soft text-accent-strong',
  good: 'bg-good-soft text-good',
  warn: 'bg-warn-soft text-warn',
  bad: 'bg-bad-soft text-bad',
}
export function Badge({ tone = 'neutral', children, className, title }: { tone?: Tone; children: ReactNode; className?: string; title?: string }) {
  return <span title={title} className={cx('inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap', tones[tone], className)}>{children}</span>
}
const condTone: Record<string, Tone> = { MT: 'good', NM: 'good', EX: 'accent', GD: 'warn', LP: 'warn', PL: 'bad', PO: 'bad' }
export function ConditionBadge({ c }: { c: string }) {
  return <Badge tone={condTone[c] ?? 'neutral'} title={CONDITION_LABEL[c]} className="font-mono">{c}</Badge>
}
export function Flag({ country, className }: { country: string; className?: string }) {
  return <span className={className} role="img" aria-label={country} title={country}>{flag(country)}</span>
}
export function DemoTag() {
  return <Badge tone="warn" title="Fictional demo account">demo</Badge>
}
export function Stars({ value, max = 5 }: { value: number | null | undefined; max?: number }) {
  if (value == null) return <span className="text-ink-3 text-xs">no ratings</span>
  return (
    <span className="inline-flex items-center gap-1 text-xs text-ink-2" aria-label={`${value} out of ${max}`}>
      <span className="text-accent" aria-hidden>{'★'.repeat(Math.round(value))}<span className="text-line-strong">{'★'.repeat(max - Math.round(value))}</span></span>
      <span className="tabular">{Number(value).toFixed(1)}</span>
    </span>
  )
}

// ---------------------------------------------------------------- Card image
export function CardImage({ id, src, alt, size = 'normal', className, eager, interactive }: { id?: string; src?: string | null; alt: string; size?: 'small' | 'normal' | 'large'; className?: string; eager?: boolean; interactive?: boolean }) {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)
  const url = src ?? (id ? cardImage(id, size) : null)
  return (
    <div className={cx('card-ratio relative overflow-hidden rounded-[4.75%/3.4%] bg-sunken', interactive && 'transition-transform duration-300 hover:-translate-y-1 hover:shadow-[var(--shadow-lift)]', className)}>
      {url && !failed ? (
        <img src={url} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" width={488} height={680}
          fetchPriority={eager ? 'high' : 'auto'}
          onLoad={() => setLoaded(true)} onError={() => setFailed(true)}
          className={cx('absolute inset-0 size-full object-cover transition-opacity duration-500', loaded ? 'opacity-100' : 'opacity-0')} />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center p-3 text-center text-xs text-ink-3">{alt}</div>
      )}
      {!loaded && url && !failed && <div className="absolute inset-0 skeleton" aria-hidden />}
    </div>
  )
}

// ---------------------------------------------------------------- Dialog
export function Dialog({ open, onOpenChange, title, description, children, wide }: { open: boolean; onOpenChange: (o: boolean) => void; title: string; description?: string; children: ReactNode; wide?: boolean }) {
  return (
    <RDialog.Root open={open} onOpenChange={onOpenChange}>
      <RDialog.Portal>
        <RDialog.Overlay className="fixed inset-0 z-40 bg-ink/30 backdrop-blur-[2px] anim-fade" />
        <RDialog.Content className={cx('fixed z-50 left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[calc(100vw-2rem)] max-h-[85dvh] overflow-y-auto rounded-2xl bg-surface p-6 shadow-[var(--shadow-lift)] border border-line anim-pop', wide ? 'max-w-3xl' : 'max-w-lg')}>
          <RDialog.Title className="text-lg font-semibold">{title}</RDialog.Title>
          {description ? <RDialog.Description className="mt-1 text-sm text-ink-3">{description}</RDialog.Description> : <RDialog.Description className="sr-only">{title}</RDialog.Description>}
          <div className="mt-4">{children}</div>
          <RDialog.Close className="absolute right-4 top-4 rounded-full p-1.5 text-ink-3 hover:bg-sunken" aria-label="Close">✕</RDialog.Close>
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  )
}

// ---------------------------------------------------------------- Tabs
export function Tabs({ tabs, value, onValueChange, children }: { tabs: { value: string; label: ReactNode }[]; value: string; onValueChange: (v: string) => void; children: ReactNode }) {
  return (
    <RTabs.Root value={value} onValueChange={onValueChange}>
      <RTabs.List className="inline-flex max-w-full gap-1 rounded-full bg-sunken p-1 mb-6 overflow-x-auto no-scrollbar" aria-label="Sections">
        {tabs.map((t) => (
          <RTabs.Trigger key={t.value} value={t.value}
            className="px-4 h-9 rounded-full text-sm font-medium text-ink-3 transition-colors data-[state=active]:bg-surface data-[state=active]:text-ink data-[state=active]:shadow-[var(--shadow-soft)] hover:text-ink whitespace-nowrap">
            {t.label}
          </RTabs.Trigger>
        ))}
      </RTabs.List>
      {children}
    </RTabs.Root>
  )
}
export const TabPanel = RTabs.Content

// ---------------------------------------------------------------- Toasts
interface Toast { id: number; title: string; body?: ReactNode; tone?: Tone }
const useToasts = create<{ items: Toast[]; push: (t: Omit<Toast, 'id'>) => void; dismiss: (id: number) => void }>((set) => ({
  items: [],
  push: (t) => {
    const id = Date.now() + Math.random()
    set((s) => ({ items: [...s.items.slice(-3), { ...t, id }] }))
    setTimeout(() => set((s) => ({ items: s.items.filter((x) => x.id !== id) })), t.tone === 'bad' ? 7000 : 4500)
  },
  dismiss: (id) => set((s) => ({ items: s.items.filter((x) => x.id !== id) })),
}))
export const toast = (title: string, body?: ReactNode, tone: Tone = 'neutral') => useToasts.getState().push({ title, body, tone })
export const toastError = (e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e)
  log.warn('toast error', { msg })
  toast('Something went wrong', msg.replace(/^.*?ERROR:\s*/i, ''), 'bad')
}
export function Toaster() {
  const { items, dismiss } = useToasts()
  return (
    <div className="fixed bottom-20 md:bottom-4 right-4 z-[60] flex flex-col gap-2 w-[min(24rem,calc(100vw-2rem))]" role="region" aria-live="polite" aria-label="Notifications">
      {items.map((t) => (
          <div key={t.id}
            className={cx('rounded-xl border bg-surface p-4 shadow-[var(--shadow-lift)] anim-rise', t.tone === 'bad' ? 'border-bad/40' : t.tone === 'good' ? 'border-good/40' : 'border-line')}>
            <div className="flex justify-between gap-3">
              <p className="font-medium text-sm">{t.title}</p>
              <button className="text-ink-3 text-xs" onClick={() => dismiss(t.id)} aria-label="Dismiss">✕</button>
            </div>
            {t.body && <div className="mt-1 text-sm text-ink-2 break-words">{t.body}</div>}
          </div>
        ))}
    </div>
  )
}

// ---------------------------------------------------------------- Charts (SVG, no chart library)
export interface Series { label: string; color: string; points: { x: number; y: number | null }[]; dashed?: boolean }
export function LineChart({ series, height = 200, format, xFormat }: { series: Series[]; height?: number; format: (v: number) => string; xFormat: (x: number) => string }) {
  const [hover, setHover] = useState<number | null>(null)
  const all = series.flatMap((s) => s.points.filter((p) => p.y != null)) as { x: number; y: number }[]
  if (all.length < 2) return <div className="h-[200px] flex items-center justify-center text-sm text-ink-3 rounded-xl bg-sunken">Not enough sales yet for a chart.</div>
  const W = 640, H = height, P = { l: 52, r: 12, t: 12, b: 26 }
  const xs = all.map((p) => p.x), ys = all.map((p) => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs)
  let y0 = Math.min(...ys), y1 = Math.max(...ys)
  const pad = (y1 - y0) * 0.15 || y1 * 0.1 || 1
  y0 = Math.max(0, y0 - pad); y1 = y1 + pad
  const sx = (x: number) => P.l + ((x - x0) / (x1 - x0 || 1)) * (W - P.l - P.r)
  const sy = (y: number) => P.t + (1 - (y - y0) / (y1 - y0 || 1)) * (H - P.t - P.b)
  const ticks = [0, 0.5, 1].map((f) => y0 + f * (y1 - y0))
  const uniqueX = [...new Set(xs)].sort((a, b) => a - b)
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto" role="img" aria-label="Price history chart"
        onMouseLeave={() => setHover(null)}
        onMouseMove={(e) => {
          const r = (e.currentTarget as SVGSVGElement).getBoundingClientRect()
          const x = x0 + (((e.clientX - r.left) / r.width) * W - P.l) / (W - P.l - P.r) * (x1 - x0)
          let best = uniqueX[0]
          for (const u of uniqueX) if (Math.abs(u - x) < Math.abs(best - x)) best = u
          setHover(best)
        }}>
        {ticks.map((t, i) => (
          <g key={i}>
            <line x1={P.l} x2={W - P.r} y1={sy(t)} y2={sy(t)} stroke="var(--color-line)" strokeWidth="1" />
            <text x={P.l - 8} y={sy(t) + 4} textAnchor="end" fontSize="11" fill="var(--color-ink-3)">{format(t)}</text>
          </g>
        ))}
        <text x={P.l} y={H - 6} fontSize="11" fill="var(--color-ink-3)">{xFormat(x0)}</text>
        <text x={W - P.r} y={H - 6} fontSize="11" fill="var(--color-ink-3)" textAnchor="end">{xFormat(x1)}</text>
        {series.map((s) => {
          const pts = s.points.filter((p) => p.y != null) as { x: number; y: number }[]
          const d = pts.map((p, i) => `${i ? 'L' : 'M'}${sx(p.x).toFixed(1)},${sy(p.y).toFixed(1)}`).join(' ')
          return <path key={s.label} d={d} fill="none" stroke={s.color} strokeWidth="2" strokeDasharray={s.dashed ? '4 4' : undefined} strokeLinejoin="round" strokeLinecap="round" />
        })}
        {hover != null && <line x1={sx(hover)} x2={sx(hover)} y1={P.t} y2={H - P.b} stroke="var(--color-line-strong)" />}
        {hover != null && series.map((s) => {
          const p = s.points.find((q) => q.x === hover && q.y != null)
          return p ? <circle key={s.label} cx={sx(p.x)} cy={sy(p.y!)} r="4" fill={s.color} stroke="var(--color-surface)" strokeWidth="2" /> : null
        })}
      </svg>
      <div className="mt-2 flex flex-wrap gap-4 text-xs text-ink-3">
        {series.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5"><span className="inline-block w-3 h-0.5" style={{ background: s.color }} />{s.label}</span>
        ))}
        {hover != null && (
          <span className="ml-auto text-ink-2 tabular">
            {xFormat(hover)} · {series.map((s) => { const p = s.points.find((q) => q.x === hover && q.y != null); return p ? `${s.label} ${format(p.y!)}` : null }).filter(Boolean).join(' · ')}
          </span>
        )}
      </div>
    </div>
  )
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: ReactNode }) {
  return (
    <div className="rounded-xl bg-sunken px-4 py-3">
      <div className="text-xs text-ink-3">{label}</div>
      <div className="mt-0.5 text-lg font-semibold tabular">{value}</div>
      {hint && <div className="text-xs text-ink-3 mt-0.5">{hint}</div>}
    </div>
  )
}

// ---------------------------------------------------------------- Choice controls
/** Pill segmented control (radio group). */
export function Segmented<T extends string>({ value, onChange, options, label, size = 'md', className }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: ReactNode; hint?: string }[]; label: string; size?: 'sm' | 'md'; className?: string
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cx('inline-flex max-w-full gap-1 rounded-full bg-sunken p-1 overflow-x-auto no-scrollbar', className)}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} title={o.hint} onClick={() => onChange(o.value)}
          className={cx('rounded-full font-medium whitespace-nowrap transition-colors', size === 'sm' ? 'h-7 px-3 text-xs' : 'h-9 px-4 text-sm',
            value === o.value ? 'bg-surface text-ink shadow-[var(--shadow-soft)]' : 'text-ink-3 hover:text-ink')}>
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Toggle chip. */
export function Chip({ active, onClick, children, className, title }: { active?: boolean; onClick?: () => void; children: ReactNode; className?: string; title?: string }) {
  return (
    <button type="button" aria-pressed={active} onClick={onClick} title={title}
      className={cx('inline-flex items-center gap-1.5 h-8 px-3.5 rounded-full border text-sm font-medium whitespace-nowrap transition-colors',
        active ? 'border-ink bg-ink text-bg' : 'border-line-strong bg-surface text-ink-2 hover:border-ink-3 hover:text-ink', className)}>
      {children}
    </button>
  )
}

/** − n + quantity stepper. */
export function Stepper({ value, onChange, min = 1, max = 99, label, size = 'md' }: { value: number; onChange: (v: number) => void; min?: number; max?: number; label: string; size?: 'sm' | 'md' }) {
  const b = cx('flex items-center justify-center rounded-full text-ink-2 hover:bg-sunken hover:text-ink disabled:opacity-30 disabled:pointer-events-none', size === 'sm' ? 'size-7' : 'size-9')
  return (
    <div className={cx('inline-flex items-center rounded-full border border-line-strong bg-surface', size === 'sm' ? 'h-8 p-0.5' : 'h-10 p-0.5')} role="group" aria-label={label}>
      <button type="button" className={b} onClick={() => onChange(Math.max(min, value - 1))} disabled={value <= min} aria-label={`Decrease ${label}`}>−</button>
      <span className={cx('tabular text-center font-medium', size === 'sm' ? 'w-6 text-sm' : 'w-8')} aria-live="polite">{value}</span>
      <button type="button" className={b} onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label={`Increase ${label}`}>+</button>
    </div>
  )
}
