# Cardloft: morning briefing

## 0a. Update: Germany first, seller onboarding, sealed products

You asked for Magic only, everything else on the roadmap, and research on Germany and seller onboarding. Here is what changed:

- **Research → [MARKET-DE.md](MARKET-DE.md).** It covers the market, competition, postage economics, the seller playbook (who, offer, channels, first 90 days, a German email opener) and the legal checklist (DAC7, VerpackG, DSA/P2B, payments). It has sources throughout, and unverified figures are marked.
- **For sellers:**
  - **/sell-with-us** landing page (German and English) with a fee calculator.
  - **Cardmarket stock-export import**: matches the exact printing by product id.
  - **Repricing rules** with preview (Seller tools → Inventory).
  - **Packing slip and label** on each sales order.
- **For buyers:**
  - Free shipping is now shown correctly in the cart, with an "add €X for free shipping" nudge.
  - **Sealed products** (/sealed): boosters, displays, bundles and Commander decks, in the same cart as singles. The product list is generated from Scryfall sets; prices and stock are fictional.
- **German:** switch the language in the footer. The new screens are translated.
- **Fixed:** prices in the card picker, deck import, CSV import fallback and buylist were 100× off; the catalogue already stores cents.

## 0. Update after your first look: the redesign

You said the first version looked underwhelming, buying and selling weren't intuitive, and wants lists with a basket from as few sellers as possible should be the headline feature. Here is what changed ([D-021](DECISIONS.md#d-021-redesign-after-first-review-wants-first-fewest-packages)):

- **Wants, everywhere.**
  - Every card tile and every card page has a ♥ that adds the card to your wants in one click: any printing by default, or "only this printing".
  - The header shows how many cards are on your wants.
- **Best basket.** The Wants page keeps a live basket next to your list and re-solves it whenever you change something. It offers three plans:
  - **Fewest packages** (pre-selected): as few sellers as possible, then the cheapest within that;
  - **Balanced**: an extra seller only if it saves at least €2.50;
  - **Cheapest**: the lowest total, however many packages.

  Each plan shows its packages, card cost, shipping, total and the difference to the cheapest. One button adds the whole plan to the cart. The optimiser is tested against brute force for every mode.
- **Buy page.**
  - A buy box with "From €X", **Buy cheapest** and **Add to wants**.
  - One-tap filters (condition, foil, language).
  - Offers shown as cards, with the best price marked.
- **Sell page.** Three clear steps:
  - pick the printing from images;
  - tap the condition;
  - accept a suggested price ("match lowest", "beat lowest", "trend").

  You see your rank among existing offers and your payout after commission before you publish.
- **Look and feel.**
  - New typeface (Geist) and a dark hero with a card fan.
  - Glass header with Marketplace / Sets / Wants / **Sell**.
  - Holographic sheen on card art, pill controls, and a mobile bottom tab bar.
  - Same clay brand colour.

## 1. Live URL, data mode, demo logins

**https://sleyh.github.io/cardmarketplace/**

The live site runs in **Supabase mode**: a real Postgres database (project `card-marketplace`, eu-central-1, free plan) with Auth, Realtime, Storage, Edge Functions and pg_cron. The banner at the top of every page says "Demo – no real payments" and names the data mode.

- **Local mode:** append `?mode=local` to any URL. The same SQL then runs in PGlite (Postgres in WebAssembly) inside your browser. This is the fallback, and CI uses it for the end-to-end tests.

**Demo logins** (all fictional; the password is a throwaway shared by every demo account):

| Role | Email | Password |
|---|---|---|
| Buyer | `buyer-demo@demo.cardloft.test` | `cardloft-demo-2026` |
| Seller (private, AT) | `seller-demo@demo.cardloft.test` | `cardloft-demo-2026` |
| Simon (professional, Hobbit vault) | `simon-demo@demo.cardloft.test` | `cardloft-demo-2026` |
| Admin | `admin-demo@demo.cardloft.test` | `cardloft-demo-2026` |
| Any of the 30 demo shops and privates | `demo-<name>@demo.cardloft.test`, e.g. `demo-kartenhaus-nord@…` | `cardloft-demo-2026` |

The sign-in page has one-click buttons for the four main accounts. You can also sign up with any email; it is confirmed instantly ([D-007](DECISIONS.md#d-007-sign-up-through-an-edge-function)).

**What is in the live database:**
- 34 demo accounts: 10 shops and 20 private sellers across DE/AT/CH/NL/FR, plus the 4 above;
- 6,663 active listings (22,226 cards), including 992 Hobbit items in simon-demo's shop imported read-only from `sleyh/hobbit-vault`;
- 450 past orders, run through the real state machine (302 completed, plus open, cancelled and not-arrived cases);
- 302 ratings and 1,589 messages;
- a price guide for 3,021 printings.

The ledger sums to exactly 0.

## 2. What was built

✅ done · 🟡 simplified · ❌ not done

### P0
| Area | Status | Notes |
|---|---|---|
| Auth: email/password | ✅ | Through the `signup` edge function, with throttling (D-007) |
| Magic link | 🟡 | Works in local mode (simulated link). In Supabase mode it needs the Site URL set (next step 1) |
| Profiles, avatars, country, currency, language EN/DE | ✅ | Avatars go to Supabase Storage (1 MB limit, owner-only write) |
| TOTP 2FA | ✅ | Supabase MFA. Local mode has an RFC 6238 implementation |
| Catalogue | ✅ | All Scryfall cards and sets (38,532 cards, 111,139 printings, 1,008 sets), rebuilt daily in CI |
| Search, filters, Scryfall syntax | ✅ | In-browser worker, a few ms per query. Covers the common Scryfall operators (t: o: c: id: mv r: s: a: is: usd/eur…) |
| Product pages with all printings | ✅ | Live Scryfall API plus marketplace data. Real HTML for the 4,033 cards with listings (SEO) |
| Listings | ✅ | Conditions MT–PO, language, foil/etched, signed/altered/first edition, graded fields, quantity, price, comment, photos (Storage, 2 MB) |
| Price guide | ✅ | Materialized view (low, trend, 1/7/30-day averages, foil), refreshed every 10 minutes by pg_cron (verified running); chart on product pages |
| Cart split by seller, shipping | ✅ | Zones × letter / large letter / tracked / parcel; ≥ €25 forces tracked; free-shipping thresholds |
| Event-sourced order state machine | ✅ | paid → shipped → arrived → completed, plus cancellation requests, not-arrived claims, disputes, moderation outcomes and timeouts. Replay is tested |
| Escrow and wallet on a double-entry ledger | ✅ | Balanced-entry constraint, append-only, no negative wallets. Fees by seller level |
| Realtime messages | ✅ | Unread counts, typing and presence (Supabase Realtime; BroadcastChannel in local mode) |
| Ratings and reputation | ✅ | Four criteria; seller stats (score, positive %, shipping speed) |

### P1
| Area | Status | Notes |
|---|---|---|
| Wants lists with alerts | ✅ | Notification when a matching card is listed |
| Shopping wizard | 🟡 | Greedy plus exact branch-and-bound in a Web Worker, tested against brute force. A custom solver instead of an LP library (D-016) |
| Offers and counteroffers | ✅ | Accept, decline, counter, withdraw, 3-day expiry; the accepted price is honoured at checkout |
| Price alerts, watchlist, follow sellers | ✅ | Alerts are checked by the maintenance job; following gives a feed of new listings |
| Seller tools | ✅ | CSV import (ManaBox / Sorted / generic), mass price update (trend or current ± %), inline price/quantity edits, pause/remove, vacation, stats, revenue chart, levels with limits and fees |
| Sealed and graded products | 🟡 | The schema has `product_kind` (single / sealed / graded / accessory), and listings have graded_by/grade. There is no sealed-product catalogue, because Scryfall has none |
| Buylists | ✅ | Shops manage entries; users sell; the shop settles into the seller's wallet (simulated) |
| Deck import with "Buy missing" | ✅ | Subtracts your collection and hands off to the wizard |
| Collection and portfolio | ✅ | Add card, CSV import, value at the price trend, daily value history chart, gains on tracked cost |
| Notifications centre and email digest | ✅ | The digest is a preview only; no email is sent |

### P2
| Area | Status | Notes |
|---|---|---|
| Admin and moderation | ✅ | Reports, disputes (refund/release), bans (pause listings), fraud signals (3 rules), feature flags, audit log |
| Simulated KYC | ✅ | Form in Settings; it passes on a two-word name, adult age and a document number. Required for the professional and power levels |
| GDPR | ✅ | JSON data export, account deletion (anonymises, keeps order and ledger records), cookie consent, draft legal pages |
| Public REST API | ✅ | Edge function `public-api`: API keys (hashed, shown once, read/write scopes), 60 requests per minute, OpenAPI 3.1 at `/openapi.json`. Tested live |
| Webhooks | 🟡 | Configured and recorded per order event. Not delivered over HTTP (simulated) |
| Feature flags | ✅ | Admin toggles; the client respects `offers`, `buylists` and `shopping_wizard_ilp` |
| Structured logs and error boundary | ✅ | Client ring-buffer log (visible on /developers), JSON logs in edge functions |
| Multi-game schema | 🟡 | `games` table (MTG enabled; Pokémon, Lorcana and One Piece disabled), with a `game` column on cards. No other catalogues |
| Command palette, shortcuts, dark mode | ✅ | ⌘K, `/` focuses search, `g` + key navigation, `?` for help; system/light/dark |
| WCAG AA | 🟡 | Lighthouse accessibility 100/100 on home and product pages. No manual screen-reader audit |
| EN/DE, EUR/CHF/USD | 🟡 | The interface is translatable and the main strings are in German; some long help texts are English only. CHF and USD use fixed demo rates |

### Quality bar
- **Typed end to end:** strict TypeScript; zod validates the responses that drive money and order state.
- **Unit tests:** 36 Vitest tests running on real Postgres (PGlite) with every migration. They cover:
  - ledger invariants;
  - the state machine and its replay;
  - shipping;
  - RLS (users cannot read other people's orders, messages or wallets, nor call internal functions);
  - offers, messaging, the price guide and seller tools;
  - seed consistency;
  - the optimiser (40 random instances against brute force);
  - deck and CSV parsers.
- **Playwright smoke tests** run in CI against local mode:
  - sign up → buy → seller ships → buyer confirms → rate → seller sees the release and pays out;
  - buyer ↔ seller messaging with an unread badge;
  - home, search and product page with no console errors.
- **Lighthouse (mobile, live site):**
  - home: Performance 92, Accessibility 100, Best Practices 96, SEO 100;
  - product page: Performance 94, Accessibility 100, Best Practices 96, SEO 100.
  - Best Practices loses points only because the build sandbox cannot reach Scryfall's image CDN. Those failed image loads count as console errors, and they will not happen for real visitors.
- **CI:** every push to main runs catalogue build → typecheck → lint → unit tests → build → Playwright → deploy.

## 3. Questions that came up and how they were decided
All of these are in [DECISIONS.md](DECISIONS.md):
- the repo name differs from the brief (D-001);
- brand and colour (D-002);
- where to host (D-003);
- which backend, plus the fallback (D-004);
- where business logic lives (D-005);
- how to serve 111k printings on a free tier (D-006);
- how to sign people up without SMTP (D-007);
- how to apply migrations without a CLI login (D-008);
- function body checking (D-009);
- money representation (D-010);
- the state machine design (D-011);
- seller levels and fees (D-012);
- the shipping model (D-013);
- how to seed past the API timeout (D-014);
- router typing (D-015);
- the solver choice (D-016);
- Supabase safeupdate (D-017);
- which security-advisor findings to accept (D-018);
- the demo account scheme (D-019);
- image hosting (D-020).

## 4. What failed, what was tried, and the fallback used
| Problem | What happened | Resolution |
|---|---|---|
| Supabase free plan allows only 2 projects | Project creation refused during preflight | You freed a slot; the project was created |
| Setting GitHub repo secrets from the sandbox | Blocked by the network proxy | You added `VITE_SUPABASE_URL` / `VITE_SUPABASE_ANON_KEY`; CI verified both (and the live bundle contains them) |
| First Pages deploy | "Resource not accessible by integration" | You enabled Pages (source: GitHub Actions) |
| Vercel / Netlify | Unreachable from the sandbox | GitHub Pages (D-003) |
| Supabase CLI login | Not possible here | pg_net migration runner that fetches pinned commits from GitHub (D-008) |
| Seeding via the edge function | Statement timeout for the API role (450 simulated orders) | Edge function creates the users; seeder run in SQL; seed endpoint retired (D-014) |
| `DELETE` without `WHERE` | Refused by Supabase safeupdate | `where true` (D-017) |
| Free shipping never applied | Orders ≥ €25 are always tracked, and the rule excluded tracked parcels | Fixed in migration 0011 |
| Price alerts without a finish | Compared against the foil price | Fixed in migration 0014 |
| E2E found a sign-out redirect loop | `RequireAuth` kept re-redirecting with a growing `next` | Fixed (redirect once, never from auth pages) |
| Local mode could lose the last write on reload | PGlite "relaxed durability" | Turned off; local seeding made idempotent |
| Lighthouse on product pages | GitHub Pages served SPA routes with HTTP 404 | Real HTML for static routes and 4,033 card pages, plus sitemap and robots.txt |
| Product page Performance 87 (target 90) | 290 KB gzipped main bundle | Removed the animation library and lazy-loaded the Supabase client and command palette (main bundle now 179 KB gzipped). Product page now scores 94 |
| CI failed once after the bundle change | A leftover import of the removed library; the local check had used a stale incremental build | Fixed within minutes. main was never left undeployed (Pages kept serving the previous build) |
| TanStack Router literal types | Did not work with the lazy route helper | Typing relaxed (D-015) |

## 5. What is simulated, and what it would take to make it real
| Simulated | Today | To make it real |
|---|---|---|
| Payments and wallet | Double-entry ledger; top-ups come from a simulated external account | A payment provider with marketplace support (Stripe Connect or Mangopay); map ledger accounts to provider balances; handle chargebacks |
| Escrow and payouts | Ledger transfers | Provider escrow/hold and payouts to IBAN; payout KYC; reconciliation job |
| KYC | Rule-based form, no documents stored | Provider KYC (Stripe Identity, IDnow, Onfido); store only the verification status |
| Emails | Notification centre and digest preview; only Supabase's own auth emails are real | Transactional email service (Postmark, SES or Resend), custom SMTP in Supabase, templates in EN/DE |
| Shipping labels and tracking | Free-text tracking codes, fixed price table | Carrier APIs (DHL, Deutsche Post, Sendcloud) for labels and tracking webhooks; real weights and rates |
| Webhooks | Recorded, not delivered | Delivery worker (edge function plus queue) with HMAC signatures, retries and backoff |
| Currencies | Fixed demo rates | A daily FX rate source; settle in EUR |
| Legal pages | Drafts | Lawyer review: imprint, terms, privacy, withdrawal rights, DSA/P2B obligations for marketplaces |

## 6. Costs, accounts, keys and repos
- **Cost: $0.** Everything runs on free tiers: Supabase free, GitHub Pages and Actions on a public repo, and the Scryfall API.
- **Created:**
  - the Supabase project `card-marketplace` (ref `yrvgbaviiyracddlvgxz`) in your existing organisation;
  - edge functions `signup`, `public-api`, and `seed` (retired stub);
  - storage buckets `listing-photos` and `avatars`;
  - the pg_cron job `cardloft-maintenance`;
  - an `ops` schema (migration runner).
- **GitHub:**
  - repo secrets `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, added by you; publishable key only, never committed;
  - Pages enabled;
  - no new repositories;
  - `sleyh/hobbit-vault` was only read.
- **Claude Code environment:** a personal cloud environment "cardmarketplace" that allows api.scryfall.com, data.scryfall.io, sleyh.github.io and the Supabase host.
- **No service-role key** exists in the repo or in the browser. It only exists inside Supabase edge functions.

## 7. Top 10 recommended next steps
1. **Supabase Auth → URL configuration:** set Site URL to `https://sleyh.github.io/cardmarketplace/` and add it to the redirect allowlist, so magic links and password-reset emails land on the live site. Also consider custom SMTP: the built-in sender is heavily rate-limited.
2. Turn on leaked-password protection in Supabase Auth, which the security advisor recommends.
3. Re-run Lighthouse from a normal network, where card images load. Preload the main card image on product pages and split the router bundle per route group to keep Performance above 90.
4. Add a sealed-product catalogue (manual or from a partner feed) and graded-card filters on product pages.
5. Deliver webhooks for real: a queue table plus a delivery edge function with HMAC signatures and retries.
6. Write a German translation pass for the remaining help and legal texts, and do a manual screen-reader test of checkout and messaging.
7. Run the Playwright suite against a Supabase branch database as well as local mode (Supabase branching needs a paid plan, so run a second free project or a nightly job against seeded data).
8. Add moderation tooling for listing photos (reports on images, automatic size and EXIF stripping) and a message spam filter.
9. When going beyond a demo: payment-provider integration (Stripe Connect / Mangopay) mapped onto the existing ledger accounts, and carrier label integration.
10. Move the catalogue build to Supabase Storage or a CDN and keep the scheduled refresh. Add Pokémon or Lorcana catalogues on the existing multi-game schema.
