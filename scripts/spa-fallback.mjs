// GitHub Pages has no SPA rewrites. Unknown paths get 404.html (a copy of index.html), which works
// for people but returns HTTP 404 – bad for search engines and Lighthouse. So we also write real
// index.html files for every static route and for every card that has demo listings, each with its
// own <title>, description and Open Graph tags.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const base = process.env.BASE_PATH || '/'
const site = 'https://sleyh.github.io' + base.replace(/\/$/, '')
const html = readFileSync('dist/index.html', 'utf8')
copyFileSync('dist/index.html', 'dist/404.html')
writeFileSync('dist/.nojekyll', '')

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
function page(path, title, description, image) {
  let out = html
    .replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`)
    .replace(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${esc(description)}" />`)
  const tags = [
    `<link rel="canonical" href="${site}${path}" />`,
    `<meta property="og:title" content="${esc(title)}" />`,
    `<meta property="og:description" content="${esc(description)}" />`,
    `<meta property="og:type" content="website" />`,
    image ? `<meta property="og:image" content="${esc(image)}" />` : '',
  ].filter(Boolean).join('\n    ')
  out = out.replace('</head>', `    ${tags}\n  </head>`)
  // GitHub Pages serves /card/<id> from card/<id>.html without a redirect
  const file = `dist${path}.html`
  mkdirSync(file.slice(0, file.lastIndexOf('/')), { recursive: true })
  writeFileSync(file, out)
}

const statics = {
  '/search': ['Search cards – Cardloft', 'Search every Magic: The Gathering card with Scryfall-style syntax and filters.'],
  '/sets': ['All sets – Cardloft', 'Browse every Magic: The Gathering set.'],
  '/cart': ['Cart – Cardloft', 'Your cart, split by seller with shipping.'],
  '/wizard': ['Shopping wizard – Cardloft', 'Find the cheapest combination of sellers for a list of cards, shipping included.'],
  '/deck': ['Deck import – Cardloft', 'Paste a deck list, see what you own and buy the rest.'],
  '/buylists': ['Buylists – Cardloft', 'Sell cards directly to shops.'],
  '/sealed': ['Sealed Magic products – Cardloft', 'Boosters, displays, bundles and Commander decks from shops.'],
  '/sell-with-us': ['Sell on Cardloft – Cardloft', 'Low fees, wants-driven baskets and a 10-minute stock import for card shops.'],
  '/help': ['Help – Cardloft', 'How buying, selling, escrow and shipping work on Cardloft.'],
  '/developers': ['Developers – Cardloft', 'Cardloft public REST API and webhooks.'],
  '/auth/sign-in': ['Sign in – Cardloft', 'Sign in to Cardloft.'],
  '/auth/sign-up': ['Create an account – Cardloft', 'Create a Cardloft account.'],
  '/legal/terms': ['Terms (draft) – Cardloft', 'Draft terms of use.'],
  '/legal/privacy': ['Privacy (draft) – Cardloft', 'Draft privacy notice.'],
  '/legal/imprint': ['Imprint (draft) – Cardloft', 'Draft imprint.'],
}
for (const [p, [t, d]] of Object.entries(statics)) page(p, t, d)

let cards = 0
const seen = new Set()
for (const f of ['public/data/seed-pool.json', 'public/data/hobbit-vault.json']) {
  if (!existsSync(f)) continue
  for (const c of JSON.parse(readFileSync(f, 'utf8'))) {
    if (!c.id || seen.has(c.id) || !/^[0-9a-f-]{36}$/.test(c.id)) continue
    seen.add(c.id)
    const set = (c.set_code || '').toUpperCase()
    page(`/card/${c.id}`, `${c.name} (${set}) – buy singles | Cardloft`, `${c.name} from ${c.set_name || set}: compare offers from demo sellers, price trend and all printings.`, c.image)
    cards++
  }
}
// sitemap for the prerendered pages
const urls = ['/', ...Object.keys(statics), ...[...seen].map((id) => `/card/${id}`)]
writeFileSync('dist/sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((u) => `  <url><loc>${site}${u === '/' ? '/' : u}</loc></url>`).join('\n')}\n</urlset>\n`)
writeFileSync('dist/robots.txt', `User-agent: *\nAllow: /\nSitemap: ${site}/sitemap.xml\n`)
console.log(`spa-fallback: 404.html, ${Object.keys(statics).length} static routes, ${cards} card pages, sitemap`)
