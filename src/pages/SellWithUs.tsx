// Landing page for sellers, written for German shops first (bilingual DE/EN).
import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { usePrefs } from '@/lib/store'
import { useMoney } from '@/lib/format'
import { useTitle } from '@/components/common'
import { Segmented } from '@/components/ui'

const copy = {
  de: {
    title: 'Verkaufen auf Cardloft',
    eyebrow: 'Für Händler und private Verkäufer · Demo',
    h1a: 'Deine Karten,', h1b: 'in jedem Warenkorb.',
    sub: 'Käufer legen Suchlisten an, Cardloft baut daraus den Warenkorb mit den wenigsten Paketen. Wer viele gesuchte Karten hat, verkauft mehr pro Bestellung – und verschickt weniger Einzelbriefe.',
    ctaImport: 'Bestand importieren', ctaFirst: 'Erste Karte einstellen',
    calcTitle: 'Was bleibt dir?', calcVolume: 'Umsatz pro Monat', calcLevel: 'Verkäuferstufe',
    levels: { private: 'Privat 5 %', professional: 'Gewerblich 4 %', power: 'Powerseller 3 %' },
    calcFee: 'Provision', calcKeep: 'Auszahlung', calcNote: 'Keine Einstellgebühren, keine Provision auf Versandkosten. Demo – es fließt kein echtes Geld.',
    moveTitle: 'In 10 Minuten umgezogen',
    move: [
      ['Bestand exportieren', 'Lade deinen Bestand als CSV herunter – z. B. den Bestandsexport deines bisherigen Marktplatzes, ManaBox oder Sorted.'],
      ['Hochladen & prüfen', 'Wir ordnen jede Zeile der exakten Druckversion zu (über die Produkt-ID) und zeigen dir vorher, was übernommen wird.'],
      ['Preise automatisch', 'Lege eine Preisregel fest, z. B. „5 Cent unter dem günstigsten NM-Angebot, nie unter 0,20 €“.'],
    ],
    toolsTitle: 'Werkzeuge, die Profis erwarten',
    tools: [
      ['Wenigste-Pakete-Warenkörbe', 'Deine Angebote landen bevorzugt in Körben, die Käufern Porto sparen – mehr Karten pro Bestellung.'],
      ['„Deine Suchliste bei diesem Händler“', 'Käufer sehen im Warenkorb, welche ihrer gesuchten Karten du noch hast – ohne Extra-Porto.'],
      ['Preisregeln', 'Unterbiete oder folge dem Markt automatisch, mit Mindestpreis.'],
      ['Packzettel & Versandetikett', 'Druckfertig pro Bestellung, mit Bestellnummer und Kartenliste.'],
      ['Massenbearbeitung & Ankauf', 'Inventar-Editor, Sammel-Preisänderungen, eigene Ankaufslisten.'],
      ['API & Webhooks', 'Bestand und Bestellungen an dein Warenwirtschaftssystem anbinden.'],
    ],
    founderTitle: 'Gründungshändler-Programm',
    founder: 'Für die ersten 100 Shops zum Start in Deutschland geplant: 3 Monate 0 % Provision, danach 12 Monate 3 %, persönliches Onboarding und ein „Gründungshändler“-Abzeichen.',
    founderNote: 'Vorschlag für den Launch – in dieser Demo noch nicht aktiv.',
    faqTitle: 'Häufige Fragen',
    faq: [
      ['Brauche ich ein Gewerbe?', 'Privat verkaufen geht ohne. Wer regelmäßig mit Gewinnabsicht verkauft, braucht ein Gewerbe und verkauft als gewerblicher Händler (mit Impressum und Widerrufsbelehrung). Bei Fragen hilft deine IHK.'],
      ['Wie wird bezahlt?', 'Treuhand: Das Geld wird bei der Bestellung eingezogen und nach bestätigter Ankunft ausgezahlt. In dieser Demo ist alles simuliert.'],
      ['Wie verschicke ich?', 'Einzelkarten als Standardbrief, ab 25 € Warenwert mit Sendungsverfolgung. Der Käufer sieht die Versandkosten schon vor dem Kauf.'],
      ['Muss ich Daten an das Finanzamt melden?', 'Plattformen melden Verkäuferdaten nach dem Plattformen-Steuertransparenzgesetz (DAC7), wenn bestimmte Schwellen überschritten werden. Cardloft würde dich vorab informieren.'],
    ],
  },
  en: {
    title: 'Sell on Cardloft',
    eyebrow: 'For shops and private sellers · demo',
    h1a: 'Your cards,', h1b: 'in every basket.',
    sub: 'Buyers keep wants lists, and Cardloft turns them into the basket with the fewest packages. Sellers with many wanted cards sell more per order – and post fewer single letters.',
    ctaImport: 'Import your stock', ctaFirst: 'List your first card',
    calcTitle: 'What do you keep?', calcVolume: 'Sales per month', calcLevel: 'Seller level',
    levels: { private: 'Private 5%', professional: 'Professional 4%', power: 'Power seller 3%' },
    calcFee: 'Commission', calcKeep: 'Payout', calcNote: 'No listing fees, no commission on shipping. Demo – no real money moves.',
    moveTitle: 'Move your shop in 10 minutes',
    move: [
      ['Export your stock', 'Download your stock as CSV – e.g. the stock export of your current marketplace, ManaBox or Sorted.'],
      ['Upload & check', 'Every row is matched to the exact printing (via the product id) and you see a preview before anything is created.'],
      ['Automatic pricing', 'Set a rule such as “5 cents under the cheapest NM offer, never below €0.20”.'],
    ],
    toolsTitle: 'Tools pros expect',
    tools: [
      ['Fewest-package baskets', 'Your offers are favoured in baskets that save buyers postage – more cards per order.'],
      ['“Your wants at this seller”', 'Buyers see in the cart which of their wanted cards you also have – no extra shipping.'],
      ['Repricing rules', 'Undercut or follow the market automatically, with a floor price.'],
      ['Packing slip & label', 'Print-ready per order, with order code and card list.'],
      ['Bulk editing & buylists', 'Inventory editor, mass price changes, your own buylists.'],
      ['API & webhooks', 'Connect stock and orders to your inventory system.'],
    ],
    founderTitle: 'Founding seller programme',
    founder: 'Planned for the first 100 shops at the German launch: 3 months at 0% commission, then 12 months at 3%, personal onboarding and a “Founding seller” badge.',
    founderNote: 'Launch proposal – not active in this demo.',
    faqTitle: 'FAQ',
    faq: [
      ['Do I need a registered business?', 'Selling privately works without one. If you sell regularly to make a profit you need a registered business (Gewerbe) and sell as a professional seller, with imprint and withdrawal information.'],
      ['How do payouts work?', 'Escrow: the buyer pays at checkout and you are paid once arrival is confirmed. Everything is simulated in this demo.'],
      ['How do I ship?', 'Singles as a standard letter; tracked from €25 order value. Buyers see shipping costs before they buy.'],
      ['Is my data reported to the tax office?', 'Platforms report seller data under DAC7 once certain thresholds are exceeded. Cardloft would tell you in advance.'],
    ],
  },
}

const RATES = { private: 500, professional: 400, power: 300 } as const

export default function SellWithUs() {
  const lang = usePrefs((p) => p.lang)
  const c = copy[lang === 'de' ? 'de' : 'en']
  useTitle(c.title)
  const money = useMoney()
  const [volume, setVolume] = useState(2000)
  const [level, setLevel] = useState<keyof typeof RATES>('professional')
  const fee = Math.round(volume * 100 * RATES[level] / 10000)

  return (
    <div>
      <section className="hero-night relative overflow-hidden rounded-[28px] text-white">
        <div className="grid-fade absolute inset-0" aria-hidden />
        <div className="relative px-6 sm:px-10 pt-14 pb-16 sm:pt-20 sm:pb-20 grid lg:grid-cols-[1.2fr_1fr] gap-10 items-center">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-white/75">{c.eyebrow}</span>
            <h1 className="mt-6 text-[2.5rem] leading-[1.03] sm:text-6xl font-semibold tracking-[-0.045em] text-balance">{c.h1a} <span className="text-grad">{c.h1b}</span></h1>
            <p className="mt-6 text-lg text-white/70 max-w-xl text-pretty">{c.sub}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link to="/seller" search={{ tab: 'import' }} className="inline-flex items-center h-12 px-7 rounded-full bg-white text-ink font-medium hover:bg-white/90">{c.ctaImport}</Link>
              <Link to="/sell" className="inline-flex items-center h-12 px-6 rounded-full border border-white/20 font-medium hover:bg-white/10">{c.ctaFirst}</Link>
            </div>
          </div>
          <div className="rounded-[var(--radius-card)] border border-white/15 bg-white/10 backdrop-blur-xl p-6">
            <p className="font-semibold">{c.calcTitle}</p>
            <label className="mt-4 block text-sm text-white/70" htmlFor="vol">{c.calcVolume}: <b className="text-white tabular">{money(volume * 100)}</b></label>
            <input id="vol" type="range" min={100} max={20000} step={100} value={volume} onChange={(e) => setVolume(Number(e.target.value))} className="mt-2 w-full accent-[#e5895e]" />
            <p className="mt-4 text-sm text-white/70">{c.calcLevel}</p>
            <Segmented className="mt-2 !bg-white/10 [&_[aria-checked=false]]:text-white/75" size="sm" label={c.calcLevel} value={level} onChange={setLevel}
              options={(Object.keys(RATES) as (keyof typeof RATES)[]).map((k) => ({ value: k, label: c.levels[k] }))} />
            <dl className="mt-5 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-white/10 px-4 py-3"><dt className="text-xs text-white/60">{c.calcFee}</dt><dd className="text-xl font-semibold tabular">{money(fee)}</dd></div>
              <div className="rounded-xl bg-white text-ink px-4 py-3"><dt className="text-xs text-ink-3">{c.calcKeep}</dt><dd className="text-xl font-semibold tabular">{money(volume * 100 - fee)}</dd></div>
            </dl>
            <p className="mt-3 text-xs text-white/55">{c.calcNote}</p>
          </div>
        </div>
      </section>

      <div>
        <section className="mt-14">
          <h2 className="text-3xl font-semibold tracking-[-0.03em]">{c.moveTitle}</h2>
          <ol className="mt-6 grid gap-3 md:grid-cols-3">
            {c.move.map(([t, b], i) => (
              <li key={t} className="rounded-[var(--radius-card)] border border-line bg-surface p-6 shadow-[var(--shadow-soft)]">
                <span className="inline-flex size-8 items-center justify-center rounded-full bg-accent-soft text-accent-strong text-sm font-semibold">{i + 1}</span>
                <p className="mt-4 font-semibold text-lg tracking-tight">{t}</p>
                <p className="mt-1 text-sm text-ink-3">{b}</p>
              </li>
            ))}
          </ol>
        </section>

        <section className="mt-14">
          <h2 className="text-3xl font-semibold tracking-[-0.03em]">{c.toolsTitle}</h2>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {c.tools.map(([t, b]) => (
              <li key={t} className="rounded-2xl border border-line bg-surface p-5">
                <p className="font-semibold">{t}</p>
                <p className="mt-1 text-sm text-ink-3">{b}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="mt-14 rounded-[28px] border border-accent/30 bg-accent-soft/50 p-8 sm:p-10">
          <h2 className="text-2xl font-semibold tracking-tight">{c.founderTitle}</h2>
          <p className="mt-2 max-w-2xl text-ink-2">{c.founder}</p>
          <p className="mt-2 text-xs text-ink-3">{c.founderNote}</p>
        </section>

        <section className="mt-14 max-w-3xl">
          <h2 className="text-3xl font-semibold tracking-[-0.03em]">{c.faqTitle}</h2>
          <div className="mt-6 divide-y divide-line rounded-[var(--radius-card)] border border-line bg-surface">
            {c.faq.map(([q, a]) => (
              <details key={q} className="group px-5 py-4">
                <summary className="cursor-pointer list-none font-medium flex justify-between gap-4">{q}<span className="text-ink-3 group-open:rotate-45 transition-transform" aria-hidden>+</span></summary>
                <p className="mt-2 text-sm text-ink-2">{a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
    </div>
  )
}
