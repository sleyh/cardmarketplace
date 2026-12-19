# Cardloft vs Cardmarket: feature comparison and the road to number one

**Sources.** This compares Cardloft with Cardmarket as it is publicly known (its help pages, how buying and selling work there, and common community feedback). It is not a live audit: nothing was scraped and none of Cardmarket's design or text was copied. Cardmarket changes over time, so check the "Cardmarket" column before using it in a pitch.

Legend: ✅ strong · 🟡 partial · ❌ missing

## 1. Side by side

| Area | Cardmarket | Cardloft today | Verdict |
|---|---|---|---|
| **Catalogue breadth** | Many games (Magic, Pokémon, Yu-Gi-Oh!, One Piece, Lorcana, Flesh and Blood, …), sealed product, accessories | Magic singles only (~110k printings) | ❌ Biggest gap |
| **Liquidity** (sellers and stock) | Very large, especially the big EU shops | 34 fictional sellers, ~6.7k demo listings | ❌ Business gap, not a code gap |
| Search | Name search plus filters; widely seen as slow and fiddly | Instant client-side search, Scryfall-style syntax, autocomplete, ⌘K palette | ✅ Ahead |
| Product page | Offer table, price trend, 1/7/30-day averages, chart, many filters | Offer cards, **price including shipping to you**, "joins your package" hint, trust filters, chart, tabs | ✅ Ahead on clarity |
| Wants lists | Yes, with per-item specs (condition, language, foil, max price) | Yes: **one-tap ♥ from anywhere**, inline editing, condition, language, foil, max price | ✅ Ahead (speed) |
| Shopping wizard | Yes; known to be slow, opaque, and to split across many sellers | **Three plans**: fewest packages / balanced / cheapest; exact optimiser, under a second; live next to the wants list | ✅ Clear differentiator |
| Combined shipping | Manual: the buyer has to notice that a seller has more of their cards | **Cart optimiser** ("same cards, N fewer packages"), **"your wants at this seller"** in the cart and on seller pages | ✅ Differentiator |
| Shipping costs | Per seller and method; often only clear in the cart | Estimated on every offer; actual in the cart; tracked shipping forced above €25 | ✅ |
| Escrow / buyer protection | Yes (core trust feature) | Yes, simulated: ledger, arrival confirmation, disputes, timeouts | 🟡 Needs a real payment provider |
| Seller ratings | Overall rating, sales count, rating categories | Score, sales, positive %, ship time, 3 rating categories | ✅ On par |
| Seller tools | Stock management, CSV, mass pricing, price-guide download for pros, API | Inventory editor, CSV import (ManaBox/Sorted), mass price, buylists, public API + webhooks | 🟡 On par for small and mid sellers; no shipping labels or repricing rules |
| Offers / negotiation | Limited | Make offer / counter / accept | ✅ |
| Buylists | Not a core feature | Store buylists | ✅ |
| Collection and portfolio | Limited | Collection value history, deck import | ✅ |
| Mobile | Apps exist | Installable PWA, mobile tab bar; no native app | 🟡 |
| Languages and currencies | Many EU languages | EN/DE, EUR/CHF/USD display | 🟡 |
| Payments | Real money: bank transfer, card, wallet | Simulated wallet only | ❌ Intentional for the demo |
| Shipping labels and tracking integration | Partly | Manual tracking code | ❌ |
| Fees | Commission (~5%) plus payment costs | 5% / 4% / 3% by level (simulated) | — |

## 2. Where we win (lead with these)

1. **"Want it. We'll bundle it."** No competitor makes *fewest packages* the default. For a buyer of 30 singles, going from about 12 envelopes to about 4 saves real money (each letter costs €1–4 of shipping) and a lot of hassle.
2. **Delivered price, not sticker price.** Every offer shows what it costs you including shipping, and whether it can ship in a package you're already buying.
3. **Speed and clarity.** Instant search, one-tap wants, a 3-step sell flow with price suggestions and your rank before you publish.

## 3. Built in this round

- **Delivered price on every offer.**
  - Offers are sorted by price including shipping by default.
  - The buy box has a "Delivered to you" figure and a "Buy best deal" button.
  - Offers from a seller already in your cart are marked "joins your package", with the marginal shipping cost.
- **Trust filters:** "Ships from {my country}", "Pro sellers", "★ 4.5+".
- **Cart optimiser.**
  - Re-solves your cart for the same printings in the same or better condition, and offers "Same cards, N fewer packages" (or a lower total) with one click.
  - The current cart is priced with the same rules (including free-shipping thresholds), so the comparison is fair. A more expensive option is labelled as such.
- **"Your wants at this seller"**: in each cart package ("add them to the same package, no extra shipping fee") and on seller pages, with "Add all".
- **Wants: per-card language and maximum price**, used by every basket plan.

## 4. Roadmap to number one (prioritised)

**Product (code):**
1. **More games.** Start with Pokémon, then Lorcana, One Piece and Yu-Gi-Oh! The data model is already per-printing. It needs a catalogue source per game whose licence allows it.
2. **Sealed product and accessories** (boosters, displays, sleeves). These are a different listing type: no condition grid; a quantity per lot.
3. **Free-shipping nudges.** "Add €3.20 from this seller for free shipping", using `free_shipping_from`, which is already in the data.
4. **Price-drop and back-in-stock alerts for whole wants lists**, by push and email, with a daily digest.
5. **Seller repricing rules** ("stay €0.05 under the lowest NM offer, never below €X") and **shipping labels** through a carrier API.
6. **Native-feel mobile:** a camera card scanner for selling and collection (on-device OCR of name and set).
7. **Deck-first buying:** paste a decklist URL or text, then three baskets, then a one-tap "buy the missing cards" against your collection.
8. **More languages** (FR/IT/ES/NL/PL) and local payment methods.

**Business (not code):**
- **Real payments and escrow.** This needs a licensed payment provider with marketplace support (split payouts, KYC). It is the biggest step from demo to real.
- **Seller acquisition.** Liquidity decides who wins. Offer low launch fees, migration tools (CSV import already exists), and the "your stock appears in fewest-package baskets" story for mid-size shops.
- **Trust:** verified shops, a clear dispute policy, and published delivery-time statistics per seller.
