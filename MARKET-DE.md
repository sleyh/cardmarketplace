# Cardloft in Germany – market notes and seller-onboarding playbook

*Desk research, December 2026. Figures from public web sources, not verified with the companies concerned. Each claim links its source; anything marked **(unverified)** needs checking before you rely on it. Not legal or tax advice.*

---

## 1. TL;DR

1. **Germany is the right first market.** It is the biggest Magic singles market in Europe, the incumbent marketplace is based there, and EU-wide letter shipping makes cross-border buying normal. The incumbent's strength is liquidity, though, so we cannot win "on everything". We have to win one clear wedge.
2. **The wedge: fewer packages per order.** German buyers pay about €1–3 postage per seller per order. Our wants → fewest-packages basket, "your wants at this seller" and the free-shipping nudges turn that into **larger orders per seller**. That is what sellers want too. CardTrader Zero already sells consolidation (via its own hub), so speed matters.
3. **Sellers first, buyers follow.** A marketplace with empty shelves loses. The first 6 months go into getting **50–100 German shops plus about 500 serious private sellers** to list. Buyers can then be bought cheaply through content, Discord and stores.
4. **The seller pitch in one line:** *"Same cards, bigger baskets, lower fee: move in 10 minutes with your existing stock export."* The pieces built for it: the Cardmarket stock-export import (idProduct → exact printing via Scryfall's `cardmarket_id`), the `/sell-with-us` page with fee calculator, repricing rules, packing slips.
5. **Before real money moves:** a licensed payment provider (e.g. Mangopay or Adyen for Platforms), DAC7 reporting, and VerpackG/DSA/P2B obligations. Budget for a German e-commerce lawyer. Everything in the app today is simulated.

---

## 2. The market

| Item | What we found | Source |
|---|---|---|
| German TCG market size | Estimates range widely, about **USD 0.4–0.76 bn** (all TCGs, not just Magic); analyst reports, low confidence | [Inkwood Research](https://inkwoodresearch.com/), [Straits Research](https://straitsresearch.com/) |
| Local game stores | Often cited as about 800–1,200 independent game stores in Germany **(unverified)**; Berlin alone has about 15 TCG stores | [cardcommunity.org – Berlin](https://cardcommunity.org/germany/germany-berlin) |
| Organised play | WPN stores run FNM and prereleases; the Regional Championship Qualifier season feeds the RCs; cEDH has German national qualifiers | [WPN (DE)](https://wpn.wizards.com/de), [Magic events](https://magic.wizards.com/de/play-events), [TopDeck.gg](https://topdeck.gg/) |
| Big fair | **SPIEL Essen, 22–25 October 2026** (the world's largest tabletop fair; a natural booth or meet-up venue for 2027) | [SPIEL Essen](https://www.spiel-essen.de/) |
| eBay.de | Free for private sellers since March 2023, which competes for casual sellers of bulk and high-end cards | [WinFuture](https://winfuture.de/), [eBay.de seller fees](https://www.ebay.de/help/selling/fees-credits-invoices/selling-fees) |

### Postage, which drives the whole buying experience

- **Deutsche Post Warensendung** (the classic cheap card letter): **€2.70** domestically; reportedly restricted to private customers since 2025 **(check the current terms)**, and a further increase is rumoured **(unverified)**. **Maxibrief €2.90.** Sources: [Deutsche Post price list (PDF)](https://www.deutschepost.de/), [MonsterDealz – Warensendung](https://www.monsterdealz.de/magazin/warensendung), [porto-rechner24.de](https://www.porto-rechner24.de/).
- Every extra seller in an order adds one more letter. A 12-card wants list split across 9 sellers costs about €10–25 in postage alone. **That pain is our wedge.**

---

## 3. The competition

| | Cardmarket (incumbent) | CardTrader (incl. Zero) | eBay.de | Cardloft (plan) |
|---|---|---|---|---|
| Seller fee | Reported **5%** per article (capped at €100); lower rates for pro/power sellers are reported by calculators **(unverified)**; trustee fee about 0.5–1% on tracked orders over €25 | Commission plus Zero hub shipping | Free for private sellers | **5% / 4% / 3%** by level; founding sellers 0% for 3 months *(proposal)* |
| Shipping | One letter per seller | **Zero**: buys from many sellers, consolidated into one parcel (EU from about €7.50) | One letter per seller | **Optimiser minimises packages**; free-shipping thresholds visible in the cart |
| Wants lists | Yes, with a shopping wizard | Yes | No | Wants are the home screen; 3 basket plans; "your wants at this seller" |
| Seller complaints | Opaque shipping disputes, buyer-biased decisions, unreliable API | Hub delays | Fees for pros, scams | Must prove fair disputes and a stable API |

Sources: [Flipzi fee calculator](https://flipzi.io/cardmarket-fee-calculator), [Dennis Weidner – Cardmarket broken down](https://dennis-weidner.com/cardmarket-broken-down), [TCG Ultimate – Cardmarket-Gebühren](https://tcgultimate.de/cardmarket-gebuehren), [Techgur – Erfahrungen](https://techgur.com/de/erfahrungen-mit-cardmarket), [Restock.gg – Cardmarket vs CardTrader for sellers](https://restock.gg/blog/cardmarket-vs-cardtrader-for-sellers), [Trustpilot – Cardmarket](https://www.trustpilot.com/review/www.cardmarket.com), [CardTrader Zero](https://www.cardtrader.com/en-EU/pages/zero), [Cardshire – Cardmarket alternative](https://cardshire.com/blogs/blog/cardmarket-alternative).

**Takeaway:** sellers will not leave the incumbent. They will **multi-list** if it costs them nothing. Our job is to make multi-listing free and painless: import, automatic repricing, and later two-way stock sync so a sale on one platform delists on the other.

---

## 4. Getting sellers on board – the playbook

### 4.1 Who to target, in order

1. **Small and medium German shops (10–50k articles)** that already sell on the incumbent. They carry the most stock per signup and feel the fee most. Start with the top 300 by sales in DE/AT, listing their *public* shop pages by hand (no scraping).
2. **Local game stores (LGS)** without an online singles shop. They have stock but no time. Offer "we import your inventory spreadsheet for you" plus an in-store pickup option later.
3. **Power private sellers** (Commander players with big collections). Reach them through Discord, Reddit (r/magicTCG, r/mtgfinance, German communities) and cEDH groups.

### 4.2 The offer *(proposal: this is a commercial decision for you)*

- **Founding seller programme**, capped at 100 shops: 0% commission for 3 months, then 3% for 12 months (whatever their level), a "Founding seller" badge, a personal onboarding call, and a say in the roadmap (a monthly seller council call).
- **Price-match guarantee on fees:** at or below the incumbent's effective rate for the first year.
- **No exclusivity, no listing fees, no monthly fee.** Payouts within 2 business days once a licensed provider is live.

### 4.3 Make switching cost about zero (built in this demo)

| Friction | Our answer | Status |
|---|---|---|
| Re-entering stock | **Upload the incumbent's stock export (CSV)**: `idProduct` maps to the exact Scryfall printing via `cardmarket_id`; condition, language, foil, signed/altered and comments carry over; preview before anything is created | **Built** (Seller tools → CSV import) |
| Keeping prices competitive | **Repricing rules**: undercut or match the cheapest comparable offer (same printing, language, finish, same or better condition), floor price, preview before applying | **Built** |
| Packing many small orders | **Packing slip + address label** per order, sorted by set and number | **Built** (simulated, no real postage) |
| Double-selling across platforms | Two-way stock sync through the API (webhooks on sale → delist elsewhere) | **Next**: needs the incumbent's API access per seller, which the seller grants. *No scraping.* |
| Trust | Seller levels, ratings, escrow; fair dispute rules published up front | Partly built; dispute SLA still to write |

### 4.4 Channels and the first 90 days

| Week | Action | Target |
|---|---|---|
| 1–2 | Fix pricing and terms; register Gewerbe/GmbH; sign a payment provider; lawyer review of AGB, Impressum, Widerruf and DSA notices | Legal go |
| 2–4 | List 300 target shops by hand; personal email plus a call (German, short, with a fee calculation for *their* volume) | 30 calls → 10 shops |
| 4–8 | **Concierge onboarding**: we run the import for them on a call; first 10 shops live; seed the catalogue to more than 200k articles | 10 shops / 200k articles |
| 6–10 | Discord/Reddit launch for private sellers; referral bonus (fee credit, not cash) | 300 private sellers |
| 8–12 | LGS tour in 3 cities (Berlin, Köln/Düsseldorf, München): a "list your binder" event at FNM | 20 LGS |
| 12+ | Buyer launch: content ("how we cut your postage by 60%"), deck-list import, creator partnerships | First 1,000 orders |

**Metrics that matter:** articles listed, the share of wants-list items in stock (*fill rate*), average packages per order (target: under 2), average order value per seller, seller NPS, and time to first sale.

### 4.5 Email opener *(German, for shops)*

> **Betreff:** Größere Bestellungen, weniger Briefe – Cardloft sucht Gründungshändler
>
> Hallo {Name},
>
> wir bauen gerade Cardloft, einen Marktplatz für Magic-Einzelkarten, der Warenkörbe so zusammenstellt, dass Käufer möglichst **wenige Pakete** bekommen. Für Händler heißt das: mehr Karten pro Bestellung, weniger Einzelbriefe.
>
> Deinen Bestand kannst du in ~10 Minuten mit deinem bestehenden CSV-Export umziehen – wir übernehmen das auf Wunsch gemeinsam mit dir. Für die ersten 100 Shops: 3 Monate 0 % Provision.
>
> Hast du nächste Woche 15 Minuten für einen kurzen Call?

---

## 5. Legal and compliance checklist for Germany *(before real money)*

| Topic | What it means for us | Source |
|---|---|---|
| **DAC7 / PStTG** | Platforms report seller data (income, number of sales) to the BZSt **by 31 January** each year; exemption for sellers under 30 sales and €2,000 | [count.tax – DAC7](https://count.tax/wissen/dac7) |
| **VerpackG** | Marketplaces must check that sellers are registered in LUCID for packaging (§7(7), §9(5)) | [Handelskammer Hamburg](https://www.handelskammer-hamburg.de/), [dimolaidis.de](https://dimolaidis.de/) |
| **DSA / P2B Regulation** | Notice-and-action, trader traceability (KYC of business sellers), transparent ranking (explain the optimiser and sorting), complaint handling | EU DSA and P2B texts |
| **Payments / escrow** | Holding buyer funds needs a licence; use an e-money/payment institution (**Mangopay**: wallets and escrow; **Adyen for Platforms**: split payments and delayed capture; **Stripe Connect**: no true escrow, manual payouts). With a licensed provider the platform probably needs no licence of its own, but **get a BaFin or lawyer opinion** | [Sharetribe – Adyen overview](https://www.sharetribe.com/), [Kreezalid](https://www.kreezalid.com/), [Marketplace Payments Lab](https://marketplacepaymentslab.com/) |
| **Consumer law** | Business sellers need an Impressum, a withdrawal notice (Widerrufsbelehrung) and price indications including VAT. The app separates private and business sellers, and the latter must provide these | – |
| **Brand and IP** | Stay under the WotC Fan Content Policy only while non-commercial; a commercial launch needs product photos/data licensing reviewed. Card data from Scryfall must follow their API terms | [WotC Fan Content Policy](https://company.wizards.com/en/legal/fancontentpolicy), [Scryfall API](https://scryfall.com/docs/api) |

---

## 6. What this means for the product

**Built in this round (all demo, no real money):**
- `/sell-with-us` landing page (German and English, depending on the language setting): fee calculator, 10-minute move, tools, founding-seller proposal, FAQ (Gewerbe, payouts, shipping, DAC7).
- Cardmarket-compatible stock import (`idProduct` / Scryfall `cardmarket_id` mapping, numeric language codes, signed/altered/comments).
- Competitor-aware repricing with preview and floor price.
- Cart free-shipping nudges ("add €X from this seller for free shipping"), with the cart total now matching what checkout charges.
- Printable packing slip and label (simulated).
- Sealed Magic products (boosters, displays, bundles, Commander decks) that share cart and checkout with singles.
- German translations for the new interface.

**Next, by impact on sellers:**
1. Two-way stock sync and an inventory API with webhooks (multi-listing without double-selling).
2. Real payment provider integration (Mangopay or Adyen sandbox first).
3. In-store pickup / LGS mode, and later Austria and Switzerland (same language; CHF is already supported in the app).
4. Bulk buylist for shops (we have buylists; add mass "sell to shop" for collections).
