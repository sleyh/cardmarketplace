// Demo accounts. All names are fictional and every account is flagged as demo in the UI.
// The shared password below is a throwaway demo credential (also listed in BRIEFING.md).
export const DEMO_PASSWORD = 'cardloft-demo-2026'
export const DEMO_EMAIL_DOMAIN = 'demo.cardloft.test'

export type DemoKind = 'shop' | 'private' | 'buyer' | 'admin' | 'simon'
export interface DemoUser {
  username: string
  display_name: string
  country: string
  kind: DemoKind
  seller_level?: 'private' | 'professional' | 'power'
  role?: 'user' | 'admin'
  shop_name?: string
}

const shops: [string, string, string, 'professional' | 'power'][] = [
  ['demo-kartenhaus-nord', 'Kartenhaus Nord (Demo)', 'DE', 'power'],
  ['demo-alpenmana', 'Alpenmana (Demo)', 'AT', 'professional'],
  ['demo-limmat-cards', 'Limmat Cards (Demo)', 'CH', 'professional'],
  ['demo-tulpen-tcg', 'Tulpen TCG (Demo)', 'NL', 'power'],
  ['demo-le-grimoire', 'Le Grimoire Fictif (Demo)', 'FR', 'professional'],
  ['demo-rheinsingles', 'Rheinsingles (Demo)', 'DE', 'professional'],
  ['demo-donau-decks', 'Donau Decks (Demo)', 'AT', 'professional'],
  ['demo-grachten-games', 'Grachten Games (Demo)', 'NL', 'professional'],
  ['demo-cartes-de-loire', 'Cartes de Loire (Demo)', 'FR', 'professional'],
  ['demo-elbe-hobby', 'Elbe Hobby (Demo)', 'DE', 'power'],
]
const privates: [string, string, string][] = [
  ['demo-anna-k', 'Anna K. (Demo)', 'DE'], ['demo-lukas-m', 'Lukas M. (Demo)', 'AT'], ['demo-sophie-r', 'Sophie R. (Demo)', 'CH'],
  ['demo-jonas-b', 'Jonas B. (Demo)', 'DE'], ['demo-marie-l', 'Marie L. (Demo)', 'FR'], ['demo-felix-w', 'Felix W. (Demo)', 'DE'],
  ['demo-lea-s', 'Lea S. (Demo)', 'NL'], ['demo-tim-h', 'Tim H. (Demo)', 'DE'], ['demo-noah-v', 'Noah V. (Demo)', 'NL'],
  ['demo-emma-d', 'Emma D. (Demo)', 'FR'], ['demo-luca-f', 'Luca F. (Demo)', 'CH'], ['demo-mila-g', 'Mila G. (Demo)', 'AT'],
  ['demo-ben-t', 'Ben T. (Demo)', 'DE'], ['demo-julia-p', 'Julia P. (Demo)', 'AT'], ['demo-paul-z', 'Paul Z. (Demo)', 'CH'],
  ['demo-nina-o', 'Nina O. (Demo)', 'NL'], ['demo-max-e', 'Max E. (Demo)', 'DE'], ['demo-clara-n', 'Clara N. (Demo)', 'FR'],
  ['demo-leon-j', 'Leon J. (Demo)', 'DE'], ['demo-ida-q', 'Ida Q. (Demo)', 'NL'],
]

export const DEMO_USERS: DemoUser[] = [
  ...shops.map(([username, shop_name, country, seller_level]) => ({ username, display_name: shop_name, shop_name, country, seller_level, kind: 'shop' as const })),
  ...privates.map(([username, display_name, country]) => ({ username, display_name, country, kind: 'private' as const })),
  { username: 'simon-demo', display_name: 'Simon (Demo)', country: 'DE', kind: 'simon', seller_level: 'professional', shop_name: 'Simon\u2019s Hobbit Vault (Demo)' },
  { username: 'buyer-demo', display_name: 'Demo Buyer', country: 'DE', kind: 'buyer' },
  { username: 'seller-demo', display_name: 'Demo Seller', country: 'AT', kind: 'private' },
  { username: 'admin-demo', display_name: 'Demo Admin', country: 'DE', kind: 'admin', role: 'admin' },
]

export const demoEmail = (username: string) => `${username}@${DEMO_EMAIL_DOMAIN}`

export const DEMO_LOGINS = [
  { label: 'Buyer', username: 'buyer-demo' },
  { label: 'Seller', username: 'seller-demo' },
  { label: 'Simon (Hobbit vault)', username: 'simon-demo' },
  { label: 'Admin', username: 'admin-demo' },
]
