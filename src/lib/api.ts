// Typed, validated access to the backend RPCs. Every response that drives money or
// order state is parsed with Zod so a schema drift fails loudly instead of silently.
import { useQuery, useMutation, useQueryClient, type UseQueryOptions } from '@tanstack/react-query'
import { z } from 'zod'
import { getBackend } from './backend'
import { useSession } from './session'

export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const b = await getBackend()
  return b.rpc<T>(fn, args)
}

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------
const cents = z.number().int()
export const MeSchema = z.looseObject({
  id: z.string(),
  username: z.string(),
  display_name: z.string(),
  country: z.string(),
  currency: z.enum(['EUR', 'CHF', 'USD']),
  language: z.enum(['en', 'de']),
  role: z.enum(['user', 'moderator', 'admin']),
  seller_level: z.enum(['private', 'professional', 'power']),
  vacation: z.boolean(),
  kyc: z.enum(['none', 'pending', 'verified', 'rejected']),
  balance: z.coerce.number(),
  is_demo: z.boolean(),
  avatar_url: z.string().nullable(),
  bio: z.string(),
  shop_name: z.string().nullable(),
  free_shipping_from: z.number().nullable(),
  banned_at: z.string().nullable(),
  level_rules: z.object({ fee_bps: z.number(), max_listings: z.number(), max_price_cents: z.number() }),
})
export type Me = z.infer<typeof MeSchema>

export const OfferRowSchema = z.looseObject({
  id: z.string(),
  condition: z.string(),
  language: z.string(),
  finish: z.enum(['nonfoil', 'foil', 'etched']),
  signed: z.boolean(),
  altered: z.boolean(),
  first_edition: z.boolean(),
  graded_by: z.string().nullable(),
  grade: z.coerce.number().nullable(),
  quantity: z.number(),
  price_cents: cents,
  comment: z.string(),
  photos: z.array(z.string()),
  seller: z.looseObject({
    id: z.string(), username: z.string(), country: z.string(), seller_level: z.string(), is_demo: z.boolean(),
    shop_name: z.string().nullable(), sales: z.number(), score: z.coerce.number().nullable(), avg_ship_days: z.coerce.number().nullable(),
  }),
})
export type OfferRow = z.infer<typeof OfferRowSchema>

export const GuideSchema = z.looseObject({
  low_cents: z.number().nullable(), low_foil_cents: z.number().nullable(), available: z.number(),
  avg1_cents: z.number().nullable(), avg7_cents: z.number().nullable(), avg30_cents: z.number().nullable(),
  trend_cents: z.number().nullable(), trend_foil_cents: z.number().nullable(), sales30: z.number(),
})
export const MarketSchema = z.object({
  card: z.looseObject({ id: z.string(), name: z.string() }).nullable(),
  guide: GuideSchema.nullable(),
  offers: z.array(OfferRowSchema),
  chart: z.array(z.object({ day: z.string(), avg_cents: z.number(), sold: z.number() })),
  history: z.array(z.looseObject({ day: z.string(), low_cents: z.number().nullable(), trend_cents: z.number().nullable() })),
})
export type Market = z.infer<typeof MarketSchema>

export const ORDER_STATUSES = ['paid', 'shipped', 'arrived', 'completed', 'cancellation_requested', 'cancelled', 'not_arrived', 'disputed', 'refunded'] as const
export const OrderDetailSchema = z.looseObject({
  id: z.string(),
  code: z.string(),
  status: z.enum(ORDER_STATUSES),
  my_role: z.enum(['buyer', 'seller', 'admin']),
  items_cents: cents,
  shipping_cents: cents,
  fee_cents: cents,
  total_cents: cents,
  item_count: z.number(),
  tracked: z.boolean(),
  shipping_method: z.string(),
  tracking_code: z.string().nullable(),
  ship_to: z.record(z.string(), z.any()),
  created_at: z.string(),
  buyer: z.object({ id: z.string(), username: z.string(), country: z.string() }),
  seller: z.object({ id: z.string(), username: z.string(), country: z.string(), shop_name: z.string().nullable() }),
  items: z.array(z.object({ id: z.number(), card_id: z.string(), quantity: z.number(), unit_price_cents: cents, snapshot: z.record(z.string(), z.any()) })),
  events: z.array(z.object({ seq: z.number(), event: z.string(), actor_role: z.string(), from: z.string().nullable(), to: z.string(), payload: z.any(), at: z.string() })),
  actions: z.array(z.string()),
  conversation_id: z.string().nullable(),
  rating: z.any().nullable(),
})
export type OrderDetail = z.infer<typeof OrderDetailSchema>

export const WalletSchema = z.object({
  balance: z.coerce.number(),
  pending_sales: z.coerce.number(),
  history: z.array(z.object({ id: z.number(), kind: z.string(), order_id: z.string().nullable(), memo: z.string(), created_at: z.string(), amount_cents: z.coerce.number() })),
})

// ---------------------------------------------------------------------------
// Query keys & hooks
// ---------------------------------------------------------------------------
export const qk = {
  me: ['me'] as const,
  market: (id: string) => ['market', id] as const,
  overview: ['overview'] as const,
  order: (id: string) => ['order', id] as const,
  orders: (side: string) => ['orders', side] as const,
  wallet: ['wallet'] as const,
  conversations: ['conversations'] as const,
  messages: (id: string) => ['messages', id] as const,
  unread: ['unread'] as const,
}

export function useApiQuery<T>(key: readonly unknown[], fn: string, args?: Record<string, unknown>, opts?: Partial<UseQueryOptions<T>> & { auth?: boolean; schema?: z.ZodType<T> }) {
  const { user } = useSession()
  const { auth, schema, ...rest } = opts ?? {}
  return useQuery<T>({
    queryKey: [...key, auth ? user?.id ?? 'anon' : 'public'],
    queryFn: async () => {
      const r = await rpc<T>(fn, args)
      return schema ? schema.parse(r) : r
    },
    enabled: auth ? Boolean(user) : true,
    ...rest,
  })
}

export function useMe() {
  return useApiQuery<Me>(qk.me, 'me', undefined, { auth: true, schema: MeSchema as unknown as z.ZodType<Me>, staleTime: 30_000 })
}

/** Feature flags (admin → Feature flags). Unknown flags default to on so a missing row never hides a feature. */
export function useFlag(key: string) {
  const q = useApiQuery<{ flags: Record<string, boolean> }>(['client_config'], 'client_config', undefined, { staleTime: 60_000 })
  return q.data?.flags[key] ?? true
}

export function useRpcMutation<A extends Record<string, unknown>, T = unknown>(fn: string, invalidate: readonly (readonly unknown[])[] = []) {
  const qc = useQueryClient()
  return useMutation<T, Error, A>({
    mutationFn: (args: A) => rpc<T>(fn, args),
    onSuccess: () => {
      for (const k of invalidate) void qc.invalidateQueries({ queryKey: k as unknown[] })
      void qc.invalidateQueries({ queryKey: qk.me })
      void qc.invalidateQueries({ queryKey: qk.unread })
    },
  })
}
