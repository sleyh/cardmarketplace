import { createRootRoute, createRoute, createRouter, lazyRouteComponent } from '@tanstack/react-router'
import { z } from 'zod'
import { Layout } from './components/Layout'
import { NotFound } from './components/NotFound'
import { env } from './lib/env'

const rootRoute = createRootRoute({ component: Layout, notFoundComponent: NotFound })
const page = (load: () => Promise<{ default: React.ComponentType }>) => lazyRouteComponent(load)

const searchSchema = z.object({
  q: z.string().optional().catch(undefined),
  set: z.string().optional().catch(undefined),
  rarity: z.string().optional().catch(undefined),
  colors: z.string().optional().catch(undefined),
  type: z.string().optional().catch(undefined),
  lang: z.string().optional().catch(undefined),
  foil: z.enum(['foil', 'nonfoil']).optional().catch(undefined),
  min: z.coerce.number().optional().catch(undefined),
  max: z.coerce.number().optional().catch(undefined),
  unique: z.enum(['cards', 'prints']).optional().catch(undefined),
  sort: z.enum(['relevance', 'name', 'price_asc', 'price_desc', 'newest', 'popular', 'set']).optional().catch(undefined),
  page: z.coerce.number().int().min(1).optional().catch(undefined),
})
export type SearchQuery = z.infer<typeof searchSchema>

const r = (path: string, component: ReturnType<typeof page>, extra: Record<string, unknown> = {}) =>
  createRoute({ getParentRoute: () => rootRoute, path, component, ...extra })

const routeTree = rootRoute.addChildren([
  r('/', page(() => import('./pages/Home'))),
  r('/search', page(() => import('./pages/Search')), { validateSearch: searchSchema }),
  r('/card/$id', page(() => import('./pages/Product'))),
  r('/sets', page(() => import('./pages/Sets'))),
  r('/sealed', page(() => import('./pages/Sealed'))),
  r('/sealed/$id', page(() => import('./pages/Sealed').then((m) => ({ default: m.SealedDetail })))),
  r('/cart', page(() => import('./pages/Cart'))),
  r('/auth/sign-in', page(() => import('./pages/auth/SignIn'))),
  r('/auth/sign-up', page(() => import('./pages/auth/SignUp'))),
  r('/auth/magic', page(() => import('./pages/auth/Magic'))),
  r('/orders', page(() => import('./pages/Orders')), { validateSearch: z.object({ side: z.enum(['buyer', 'seller']).optional().catch(undefined) }) }),
  r('/orders/$id', page(() => import('./pages/OrderDetail'))),
  r('/messages', page(() => import('./pages/Messages'))),
  r('/messages/$id', page(() => import('./pages/Messages'))),
  r('/notifications', page(() => import('./pages/Notifications'))),
  r('/wallet', page(() => import('./pages/Wallet'))),
  r('/settings', page(() => import('./pages/Settings')), { validateSearch: z.object({ tab: z.string().optional().catch(undefined) }) }),
  r('/u/$username', page(() => import('./pages/SellerProfile'))),
  r('/sell', page(() => import('./pages/Sell')), { validateSearch: z.object({ card: z.string().optional().catch(undefined) }) }),
  r('/sell-with-us', page(() => import('./pages/SellWithUs'))),
  r('/seller', page(() => import('./pages/SellerDashboard')), { validateSearch: z.object({ tab: z.string().optional().catch(undefined) }) }),
  r('/wants', page(() => import('./pages/Wants'))),
  r('/wizard', page(() => import('./pages/Wizard')), { validateSearch: z.object({ list: z.string().optional().catch(undefined) }) }),
  r('/deck', page(() => import('./pages/DeckImport'))),
  r('/collection', page(() => import('./pages/Collection'))),
  r('/offers', page(() => import('./pages/Offers'))),
  r('/buylists', page(() => import('./pages/Buylists'))),
  r('/admin', page(() => import('./pages/Admin'))),
  r('/developers', page(() => import('./pages/Developers'))),
  r('/help', page(() => import('./pages/Help'))),
  r('/legal/$doc', page(() => import('./pages/Legal'))),
])

export const router = createRouter({
  routeTree,
  basepath: env.base.replace(/\/$/, '') || '/',
  defaultPreload: 'intent',
  scrollRestoration: true,
})

// Note: routes are built with a small helper, so links are checked at runtime (router
// notFound) rather than at the type level. See DECISIONS.md D-015.
