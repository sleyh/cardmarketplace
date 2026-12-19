import { Link } from '@tanstack/react-router'
import { useTitle } from '@/components/common'
import { PageHeader } from '@/components/ui'
import { DEMO_LOGINS, DEMO_PASSWORD } from '@/lib/demo-users'
import { env } from '@/lib/env'

const FAQ: [string, React.ReactNode][] = [
  ['Is this real?', 'No. Cardloft is a demo. Sellers and shops are fictional, and all money – top-ups, escrow, payouts, fees – is simulated with a double-entry ledger. Nothing is ever charged or shipped.'],
  ['How does buying work?', 'Add offers to your cart. The cart is split by seller; each seller ships separately and charges shipping by destination, size and value. At checkout your (demo) wallet pays into escrow. The seller ships, you confirm arrival, and only then is the money released to the seller minus commission.'],
  ['What if a card does not arrive?', 'Report it as not arrived on the order page. The seller can refund you; if you cannot agree, open a dispute and a moderator decides. Unshipped orders are cancelled automatically after 7 days, shipped orders auto-confirm after 28 days.'],
  ['What do the conditions mean?', 'MT Mint · NM Near Mint · EX Excellent · GD Good · LP Light Played · PL Played · PO Poor. Price guides only use MT–EX, unsigned, unaltered, non-graded offers.'],
  ['How is the price guide calculated?', 'Lowest = cheapest current offer. Trend = average of the last 7 days of sales if there are at least three, otherwise the median of the five cheapest offers. 1/7/30-day averages come from completed demo sales. Everything is refreshed every 10 minutes.'],
  ['Where does card data come from?', <>All card data and images come from <a href="https://scryfall.com" className="underline">Scryfall</a> bulk data, rebuilt with every deploy. The full catalogue (110k printings) is searched right in your browser and cached for offline use.</>],
  ['Seller levels', 'Private (5% commission, 500 listings), Professional (4%, 20,000 listings) and Power seller (3%, 200,000 listings). Professional levels require (simulated) identity verification.'],
]

export default function Help() {
  useTitle('Help')
  return (
    <div className="max-w-3xl">
      <PageHeader title="Help & FAQ" subtitle="Everything about how this demo marketplace works." />
      <div className="rounded-[var(--radius-card)] border border-line bg-surface p-5 mb-8 text-sm">
        <p className="font-medium">Demo accounts</p>
        <p className="text-ink-3 mt-1">Sign in with any of these (password <code className="font-mono text-ink">{DEMO_PASSWORD}</code>) on the <Link to="/auth/sign-in" className="text-accent underline">sign-in page</Link>:</p>
        <ul className="mt-2 flex flex-wrap gap-2">{DEMO_LOGINS.map((d) => <li key={d.username} className="rounded-full bg-sunken px-3 py-1 font-mono text-xs">{d.username}</li>)}</ul>
        <p className="mt-3 text-ink-3">Data mode: <b>{env.mode}</b>. Add <code>?mode=local</code> to any URL to try the fully offline, in-browser database instead.</p>
      </div>
      <dl className="space-y-6">
        {FAQ.map(([q, a]) => (
          <div key={q}><dt className="font-medium">{q}</dt><dd className="mt-1 text-ink-2 leading-relaxed">{a}</dd></div>
        ))}
      </dl>
    </div>
  )
}
