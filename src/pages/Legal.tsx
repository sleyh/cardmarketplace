import { useParams } from '@tanstack/react-router'
import { useTitle } from '@/components/common'
import { NotFound } from '@/components/NotFound'

const DOCS: Record<string, { title: string; body: string[] }> = {
  imprint: {
    title: 'Imprint (draft)',
    body: [
      'DRAFT – placeholder. Cardloft is a non-commercial technology demo. There is no company behind it, no goods are sold and no money is processed.',
      'Before any real operation, this page must contain the operator’s legal name, address, contact details, register entry and VAT ID as required by § 5 DDG (Germany) and comparable laws.',
    ],
  },
  terms: {
    title: 'Terms of use (draft)',
    body: [
      'DRAFT – placeholder, not legally reviewed.',
      '1. Cardloft is a demo marketplace. All sellers, shops, listings, orders and ratings are fictional or created by testers. Payments, payouts, balances, KYC and shipping labels are simulated.',
      '2. Do not enter real personal data, real addresses or passwords you use elsewhere.',
      '3. Card data and images are provided by Scryfall and are subject to the Wizards of the Coast Fan Content Policy. Cardloft is not affiliated with Wizards of the Coast or Scryfall.',
      '4. A real marketplace would need: seller/buyer terms, a fee schedule, a withdrawal policy for commercial sellers, a dispute resolution procedure, prohibited items, and platform-to-business (P2B) and DSA compliance.',
    ],
  },
  privacy: {
    title: 'Privacy notice (draft)',
    body: [
      'DRAFT – placeholder, not legally reviewed.',
      'What is stored: your account (email, username, country, preferences), the listings, orders, messages, ratings and wallet entries you create, and technical logs from the hosting provider.',
      'Where: in Supabase (EU – Frankfurt) when the live database is used, or only in your own browser (IndexedDB) in local mode. Static files are served by GitHub Pages. Card images load from Scryfall’s CDN.',
      'Cookies & local storage: only what the app needs to keep you signed in, remember your cart and preferences. No advertising or analytics trackers.',
      'Your rights: you can export all your data and delete your account under Settings → Privacy (GDPR Art. 15–20). Completed orders and ledger entries are retained in pseudonymised form for accounting.',
    ],
  },
}

export default function Legal() {
  const { doc } = useParams({ from: '/legal/$doc' })
  const d = DOCS[doc]
  useTitle(d?.title)
  if (!d) return <NotFound />
  return (
    <article className="max-w-2xl">
      <h1 className="text-3xl font-semibold tracking-tight">{d.title}</h1>
      <p className="mt-3 inline-block rounded-lg bg-warn-soft text-warn px-3 py-1 text-sm">Draft – placeholder text for a demo</p>
      <div className="mt-6 space-y-4 text-ink-2 leading-relaxed">{d.body.map((p, i) => <p key={i}>{p}</p>)}</div>
    </article>
  )
}
