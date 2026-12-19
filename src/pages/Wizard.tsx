import { useEffect, useState } from 'react'
import { useSearch } from '@tanstack/react-router'
import { useApiQuery, useFlag, useMe } from '@/lib/api'
import { parseDeckList } from '@/lib/decklist'
import { COUNTRIES, CONDITIONS, CONDITION_LABEL } from '@/lib/format'
import { useTitle } from '@/components/common'
import { Button, Card, Field, PageHeader, Select, Textarea, toastError, Empty } from '@/components/ui'
import { resolveDeck, type WantItem } from '@/components/wizard'
import { BasketPanel, useBestBasket } from '@/components/basket'

interface WantsList { id: string; name: string; items: WantItem[] }

export const WIZARD_HANDOFF = 'cardloft.wizard.items'

export default function Wizard() {
  useTitle('Shopping wizard')
  const search = useSearch({ strict: false }) as { list?: string }
  const me = useMe()
  const lists = useApiQuery<{ wants: WantsList[] }>(['my_lists'], 'my_lists', undefined, { auth: true })
  const [source, setSource] = useState<string>(search.list ?? 'paste')
  const [text, setText] = useState('4 Lightning Bolt\n4 Counterspell\n2 Sol Ring\n1 Llanowar Elves')
  const [country, setCountry] = useState('DE')
  const [minCond, setMinCond] = useState('EX')
  const exactOn = useFlag('shopping_wizard_ilp')
  const [busy, setBusy] = useState(false)
  const [res, setRes] = useState<{ items: WantItem[]; unknown: string[] } | null>(null)
  const basket = useBestBasket(res?.items ?? [], country, !exactOn)

  useEffect(() => { if (me.data?.country) setCountry(me.data.country) }, [me.data?.country])
  useEffect(() => {
    const handoff = sessionStorage.getItem(WIZARD_HANDOFF)
    if (handoff) {
      sessionStorage.removeItem(WIZARD_HANDOFF)
      setSource('paste')
      setText(handoff)
    }
  }, [])

  const run = async () => {
    setBusy(true)
    setRes(null)
    try {
      let items: WantItem[]
      let unknown: string[] = []
      if (source === 'paste') {
        const r = await resolveDeck(parseDeckList(text))
        items = r.items
        unknown = r.unknown
      } else {
        items = lists.data?.wants.find((w) => w.id === source)?.items ?? []
      }
      items = items.map((i) => ({ ...i, min_condition: i.min_condition && CONDITIONS.indexOf(i.min_condition as never) < CONDITIONS.indexOf(minCond as never) ? i.min_condition : minCond }))
      if (!items.length) throw new Error('Nothing to buy: add some cards first.')
      setRes({ items, unknown })
    } catch (e) { toastError(e) } finally { setBusy(false) }
  }

  return (
    <>
      <PageHeader title="Shopping wizard" subtitle="Paste any list: we build three baskets – fewest packages, balanced and cheapest – shipping included. Tip: save cards to your Wants and this happens automatically." />
      <div className="grid lg:grid-cols-[360px_1fr] gap-8 items-start">
        <Card className="p-5 space-y-4">
          <Field label="Cards" htmlFor="src">
            <Select id="src" value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="paste">Paste a list</option>
              {lists.data?.wants.map((w) => <option key={w.id} value={w.id}>Wants list: {w.name} ({w.items.length})</option>)}
            </Select>
          </Field>
          {source === 'paste' && (
            <Field label="Card list" htmlFor="list" hint="One card per line, e.g. “4 Lightning Bolt” or “1 Sol Ring (CMM) 410”.">
              <Textarea id="list" rows={10} value={text} onChange={(e) => setText(e.target.value)} className="font-mono text-sm" />
            </Field>
          )}
          <div className="grid grid-cols-2 gap-3">
            <Field label="Ship to" htmlFor="to"><Select id="to" value={country} onChange={(e) => setCountry(e.target.value)}>{Object.entries(COUNTRIES).map(([code, name]) => <option key={code} value={code}>{name}</option>)}</Select></Field>
            <Field label="Minimum condition" htmlFor="cond"><Select id="cond" value={minCond} onChange={(e) => setMinCond(e.target.value)}>{CONDITIONS.map((c) => <option key={c} value={c}>{CONDITION_LABEL[c]}</option>)}</Select></Field>
          </div>
          <Button className="w-full" size="lg" onClick={run} loading={busy}>Find the best combination</Button>
        </Card>
        <div>
          {res ? (
            <>
              {res.unknown.length > 0 && <p className="mb-3 text-sm text-ink-3">Not recognised: {res.unknown.join(', ')}</p>}
              <BasketPanel basket={basket} country={country} onCountry={setCountry} />
            </>
          ) : (
            <Empty title="Your basket will appear here" icon="⚖">The wizard compares every seller that has your cards and balances card prices against shipping.</Empty>
          )}
        </div>
      </div>
    </>
  )
}
