# Decisions

Each question that came up during the overnight build was decided without waiting for input. The reasoning is written down here so it can be revisited.

## D-001 Repository name
The brief named `sleyh/card-marketplace`. The repository that exists and is attached to this session is `sleyh/cardmarketplace`. **Decision:** use `sleyh/cardmarketplace`; do not create a second repo.

## D-002 Brand
**Decision:** "Cardloft", with a warm neutral palette and a single clay accent (`#a94a22`). It is deliberately far from the blue/teal of existing marketplaces. The logo is an original stacked-cards mark.

## D-003 Hosting: GitHub Pages
Vercel and Netlify are not reachable from the build sandbox, and both need account linking. GitHub Pages is free, already attached to the repo, and deploys from Actions. **Decision:** a static SPA on Pages at `https://sleyh.github.io/cardmarketplace/`. Unknown routes are handled by copying `index.html` to `404.html`.

## D-004 Backend: Supabase first, with an in-browser fallback
Supabase's free tier gives Postgres, Auth (including TOTP), Realtime, Storage, Edge Functions and pg_cron.
- **Decision:** Supabase is the primary backend (`card-marketplace`, eu-central-1, free plan).
- **Fallback:** if Supabase were unavailable, the same SQL migrations run in PGlite (Postgres compiled to WASM) inside a Web Worker. RLS is enforced there via `SET LOCAL ROLE authenticated` plus JWT claims.
- `?mode=local` forces the fallback. CI's end-to-end tests use it so they never touch the live database.

## D-005 Business logic lives in SQL
Every state change (checkout, order events, ledger postings, offers, ratings, buylists, admin actions) is a plpgsql `SECURITY DEFINER` function. The client only calls `rpc(name, args)`.
- This gives one implementation for both backends and makes invariants enforceable in the database (balanced ledger, no negative wallets, allowed state transitions).
- It is unit-testable in Node with PGlite.
- Internal helpers start with `_`, and EXECUTE on them is revoked from `anon` and `authenticated`.

## D-006 Catalogue: built from Scryfall bulk data, searched in the browser
Loading ~111k printings into the free-tier database would work, but every search would hit Postgres and the 500 MB limit would get tight.
- **Decision:** a CI step downloads Scryfall's `default_cards` bulk file once a day (cached) and writes compact JSON (`oracles`, `prints`, `sets`, `texts`) to Pages.
- Search runs in a Web Worker with a parser for the common Scryfall syntax (`t:`, `o:`, `c:`, `id:`, `mv`, `r:`, `s:`, `a:`, `is:foil`, `usd/eur` and others).
- Product pages fetch details and all printings from `api.scryfall.com` at runtime, within its rate limits.
- Only cards that have listings are stored in the `cards` table.

## D-007 Sign-up through an edge function
"Confirm email" is on in the project, and the free SMTP is rate-limited to a handful of mails an hour with a localhost Site URL. **Decision:** sign-up calls the `signup` edge function, which:
- validates the input;
- applies a global throttle (`_signup_guard`: at most 30 new accounts per 10 minutes);
- blocks the demo email domain;
- creates the user with the admin API with `email_confirm: true`.

The service-role key exists only inside Supabase. Magic links still go through Supabase mail, so the Site URL must be set (see BRIEFING next steps). Local mode simulates magic links.

## D-008 Migrations applied via a pg_net runner
The Supabase CLI cannot log in from the sandbox, and pasting very large SQL through tool calls is error-prone.
- **Decision:** a small `ops` schema (`ops.queue(sha, files)` and `ops.apply()`) fetches migration files from `raw.githubusercontent.com` at a pinned commit and applies them in order, recording a sha256 for each.
- The `ops` schema is revoked from the API roles.

## D-009 `check_function_bodies = off` in every migration
SQL-language functions reference tables and materialized views created later in the same file set. **Decision:** turn off body checking at the top of each migration. The test suite exercises every function, so errors still surface.

## D-010 Money
- All amounts are integer EUR cents.
- CHF and USD are display currencies with fixed demo rates (CHF 0.94, USD 1.08), clearly labelled as indicative.
- A double-entry ledger (wallet / escrow / fees / external) backs every balance. A deferred trigger rejects unbalanced journal entries, and postings are append-only.

## D-011 Order state machine
- Transitions are data (`order_transitions`): from_status, event, to_status, allowed roles, money effect, restock.
- Every event is stored in `order_events`, and `order_replay()` rebuilds the status from them. Tests assert that replay equals the projection for every seeded order.
- Timeouts:
  - unpaid / unshipped orders are cancelled after 7 days;
  - shipped orders auto-arrive after 28 days;
  - arrived orders auto-complete after 7 days.
- Timeouts run from pg_cron every 10 minutes in Supabase mode, and from a timer in local mode.

## D-012 Seller levels and fees
| Level | Fee | Max listings | Max order value | Needs |
|---|---|---|---|---|
| private | 5% | 500 | €5,000 | — |
| professional | 4% | 20,000 | €50,000 | simulated KYC |
| power | 3% | 200,000 | €1,000,000 | simulated KYC |

These are enforced by a trigger on `listings` and checked at checkout.

## D-013 Shipping model
- Zones: domestic, EU, rest of Europe (CH/GB/NO/LI/IS), world.
- Methods: standard letter, large letter, tracked parcel, parcel. Weight is estimated at 20 g plus 2 g per card.
- Orders worth €25 or more are always tracked.
- A seller's free-shipping threshold applies to any method. This was a bug in the first deploy, fixed in migration 0011.
- The same rules live in TypeScript (`src/lib/optimizer.ts`) for the shopping wizard, and a unit test keeps the two in sync.

## D-014 Seeding the live database
The seed edge function hit the API role's statement timeout because seeding simulates 450 orders through the real state machine. **Decision:**
- the edge function only creates the demo auth users (admin API);
- `_seed_demo` was then run directly in SQL, with the card pool fetched from Pages via pg_net;
- afterwards the `seed` function was replaced with a stub that returns 410.

## D-015 Router typing relaxed
TanStack Router's literal-type registration did not work with the generic route helper used for lazy routes. **Decision:** drop the global `Register` declaration. Links are typed as strings, and route params are still validated with zod at runtime.

## D-016 Shopping wizard solver
**Decision:** use a greedy heuristic plus an exact branch-and-bound over which sellers to buy from. The item assignment for a fixed seller set is solved directly; the search is bounded by item lower bounds plus minimum shipping.
- It runs in a Web Worker with a node/time budget and always returns the best solution found, never worse than greedy.
- An ILP library (e.g. GLPK-wasm) was considered. It adds ~1 MB and would need the value-dependent shipping linearised, so the custom solver was chosen.
- Unit tests compare it with brute force on 40 random instances.

## D-017 Supabase safeupdate
Supabase rejects `DELETE` without `WHERE` coming through its API roles. **Decision:** use an explicit `where true` where a full-table delete is intended (the seed's notification cleanup).

## D-018 Security advisor findings
- **Fixed:** the `seller_stats` view now runs as security invoker and is hidden from the API; search_path is pinned on helper functions.
- **Accepted:**
  - "security definer function executable by anon/authenticated": these are the API by design, and each checks `auth.uid()` and ownership inside;
  - the public `price_guide` materialized view: public price data;
  - `pg_net` in the public schema: moving it could break the runner, and it holds no data.

## D-019 Demo accounts
- Demo accounts use `@demo.cardloft.test`, a reserved, non-routable domain.
- They share one throwaway password, `cardloft-demo-2026`, which is in the seed code and in BRIEFING.md on purpose.
- Every demo profile has `is_demo = true` and "(Demo)" in its display name.

## D-020 Product images
Images are hot-linked from Scryfall's CDN (`cards.scryfall.io`), as Scryfall's guidelines allow, and are never re-hosted. Listing photos uploaded by users go to Supabase Storage (2 MB limit, owner-only write).

## D-021 Redesign after first review (wants first, fewest packages)
Simon's feedback after the first build: the design felt underwhelming, buying and selling weren't intuitive, and wants lists plus a basket with as few sellers as possible should be the headline feature.
- **Optimiser objective.** The objective is now cost + a virtual penalty per seller (package). Fewer missing cards always wins first.
  - Three plans are computed from the same offers:
    - **Fewest packages**: the penalty is 10^9, which in effect minimises the number of sellers first and the total second.
    - **Balanced**: €2.50 per extra package, so a second seller is used only if it saves at least that much.
    - **Cheapest**: penalty 0.
  - The branch-and-bound gets a set-cover lower bound (uncovered wants ÷ the widest remaining seller's coverage × penalty). Candidate sellers are scored by coverage, so broad sellers stay in the search.
  - A set-cover greedy seeds the search.
  - Tests check that the penalised exact solver equals penalised brute force (30 random instances), and that fewest ≤ balanced ≤ cheapest in seller count.
  - "Fewest packages" is pre-selected and labelled Recommended, because that was the ask. The price difference to the cheapest plan is shown on each plan.
- **Wants is a first-class feature.**
  - Migration 0015 adds `add_want`, `update_want_item`, `remove_want_item` and `my_want_keys`, plus `want_items.preview_card_id` so "any printing" items still have an image.
  - A heart button is on every card tile and on the product page; it adds the card to a default list ("My wants"), which is created when needed.
  - The header shows a Wants count.
  - The Wants page puts items (stepper, printing, minimum condition, foil) next to a sticky **Best basket** panel that re-solves automatically on every change.
- **Visual language.**
  - Geist variable font, self-hosted from npm (no Google Fonts request).
  - Darker "night" hero with a card fan, a clay gradient for primary actions, glass header, pill tabs and segmented controls, a holographic sheen on card art, and a mobile bottom tab bar with a central Sell button.
  - The clay accent and warm neutrals are kept from D-002.
- **Buy page.**
  - A buy box with "From €X", **Buy cheapest** and **Add to wants**.
  - Filters are chips and segmented controls (filters with a single option are hidden) instead of four dropdowns.
  - Offers are shown as cards with a "Best price" marker.
  - Price guide, details and printings are in tabs.
- **Sell page.** A 3-step progress flow:
  - visual printing grid;
  - condition tiles;
  - a price field with one-tap "match lowest / beat lowest / trend" chips;
  - a live "your position: #n of m" and payout after commission.
  - Rarely used fields are folded into "More details".

## D-022 App updates reach open tabs
The offline service worker kept serving the cached first version, so after the redesign was deployed Simon still saw the old app.
- **Decision:**
  - The service worker now activates immediately (`skipWaiting` + `clientsClaim`) and old caches are cleaned up.
  - It is registered from `main.tsx` with auto-update, so the page reloads itself once the new version takes over.
  - It checks for a new deploy every 15 minutes and whenever the tab becomes visible again.
- The footer shows a build stamp (commit and time) so it is obvious which version is running.
- Tested by building, opening a tab, deploying a newer build and returning to the tab: it switched to the new version with no manual refresh.

## D-023 Competitive round: delivered price, cart optimiser, wants at seller
Simon asked for a comparison with Cardmarket and the features that would make Cardloft number one. The analysis is in [COMPETITIVE.md](COMPETITIVE.md), and it is based on public knowledge only (no scraping, nothing copied).
- **Built, chosen for buyer impact per hour:**
  - delivered price and "joins your package" on offers;
  - trust filters;
  - a cart optimiser;
  - wants available at a seller, in the cart and on seller pages;
  - per-card language and maximum price on wants.
- **Product page shipping:** estimated client-side with the same tariff as the server (`shippingQuote`), against the buyer's profile country (DE when signed out). Free-shipping thresholds are not in the product payload yet, so the estimate can be slightly high for those sellers. It is labelled as an estimate.
- **Cart optimiser:**
  - It treats the cart as a wants list: the same printing, at least the same condition, and the same finish and language.
  - It suggests fewer packages whenever the fewest-packages plan has fewer sellers, showing honestly whether that costs more. Otherwise it suggests a cheaper plan only for a saving of at least €0.50.
  - It never suggests a plan that drops a card.
  - It is disabled when the cart contains a negotiated offer price.
- **Not built now, and why:**
  - more games and sealed product: need licensed data sources and new listing types;
  - real payments: need a licensed provider (rule: no real money);
  - shipping labels: need a carrier API and account.

## D-024 Magic only, the rest of the roadmap, German market first
- **Context:** Simon asked to stay with Magic only, build everything else, research Germany as the launch market, and work out how to get sellers on board.
- **Seller onboarding:**
  - Cardmarket-compatible stock-export import. `idProduct` is mapped to the exact printing through Scryfall's `cardmarket_id`, written by the catalogue build to `cmids.json` and loaded lazily.
  - The import also reads numeric language codes, and signed/altered/comments are carried over.
  - Mapping uses the seller's own export file only, never scraping.
  - New `/sell-with-us` page in German and English, with a fee calculator for the existing levels 5/4/3%.
  - The founding-seller programme is shown as a *proposal*, not active, because pricing is Simon's commercial call.
- **Price unit bug:** the catalogue `eur` is already in cents. Four places treated it as euros: card picker, deck import, CSV import fallback and buylist placeholder. All are fixed, and the type comment now says cents.
- **Cart and shipping:**
  - The cart showed shipping even when the seller's free-shipping threshold applied, while checkout charged €0. The cart now uses the same rule through the `seller_shipping_info` RPC.
  - The cart nudges "add €X more for free shipping" when the gap is small: at most €15, or four times the postage.
- **Repricing:** `reprice_listings` supports undercut, match and trend modes, a floor price, and a preview before applying.
  - "Comparable" means the same printing, finish and language, in the same or better condition, from *other* sellers.
  - It is on demand, not automatic. An unattended job could race the seller's own edits; a scheduled rule can follow.
- **Packing slip and label:** printable from the order page with a print-only stylesheet. Clearly marked "DEMO · NO POSTAGE" because there is no carrier API (rule 5: everything simulated).
- **Sealed products:**
  - Generated at build time from Scryfall's set list (`scripts/build-sealed.mjs` → `data/sealed.json`), with deterministic UUIDv5-style ids.
  - Product types follow the set era: Play Boosters from MKM (Feb 2024), Draft/Set Boosters before that; Masters sets and Commander decks are included.
  - Prices are *indicative demo references*, derived from a hash, not market data. There are no product photos, so a drawn box with the set symbol is used.
  - Sealed products are stored as `cards.kind = 'sealed'`, so listings, cart, checkout and orders are shared with singles.
  - Demo stock is seeded by `_seed_sealed`: on Supabase it was run once (542 listings); in local mode it runs at start-up and is idempotent.
- **German:**
  - `translate` gained `{placeholders}`.
  - About 150 strings of the new UI are translated: navigation, home, basket, wants, product, cart, sell and sealed.
  - Further languages are not added yet: Germany first, and every language doubles the copy to maintain.
- **Research:** in MARKET-DE.md, with sources. Figures that could not be confirmed are marked unverified.
