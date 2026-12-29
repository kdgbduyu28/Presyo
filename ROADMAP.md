# Presyo roadmap

Planned work, roughly in priority order. Done items move to the changelog / git history.

## Next up

- **Language**: done 2026-11-02, all tabs by 2026-11-06. Settings → Language switches labels and headings
  (`src/i18n`, `t()` keyed by English) and shows Filipino item names (`src/i18n/items.ts`: the local name DA/PSA
  give, else the everyday word). Search matches both. Still English: text that comes from the data files
  (fare notice, DTI section and item names, medicine names, store notes).
- **Variant preferences on Today**: done 2026-10-28 (summary rows carry `variants`; Today follows Settings → local / imported / cheapest).

## Done (2026-10-08)

- **Settings & personal preferences** (`src/app/settings.tsx`, `src/lib/prefs.tsx`): theme,
  GPS on open, recent places, start tab, hide tabs, fuel type + mileage, monthly kWh,
  electricity utility (moved from its own key), LPG brand, eggs per piece/tray,
  local/imported/cheapest, Basket radius + favourite markets, per-source "last updated",
  clear saved data.
- **Dark mode**: Light / Dark / Follow phone. Palettes in `src/theme.ts`; styles are
  `themed()` sheets and the root remounts under the new palette.
- **Desktop / landscape**: ≥ 1024 px gets a sidebar, two-column Today / Basket / Fuel and
  item details in a side panel; `/` focuses search, Esc closes panels; landscape allowed.

## Data
- **Gadgets**: history starts 2026-10-19 (stores only show today's price). Next: Xiaomi / realme /
  OPPO official stores, Abenson and SM Store (bot-check pages), Apple's own Mac/Watch/AirPods
  prices (different page format), Samsung tablets and watches.
- **Medicine**: older DPRI booklets (June 2026 and earlier) use a different table layout and
  parse to nothing; a text-based parser would add history across editions.
- **Water and fares upkeep**: quarterly check of MWSS-RO FCDA announcements (Jan/Apr/Jul/Oct)
  and LTFRB fare orders; edit `data/static/*.json`. Possible next: provincial water districts
  (LWUA), taxi/TNVS/UV Express, tricycle (set per LGU).
- **LRT/MRT fares**: done 2026-12-28 (`data/static/rail.json`, `RailFares.tsx`). Upkeep, each quarter and when a
  fare order or discount is announced: compare the matrices at
  [LRMC](https://lrmc.ph/our-business-featured/fare-matrix/) (its two image file names are swapped: go by the title),
  [LRTA](https://www.lrta.gov.ph/tickets-and-fares/) and [MRT-3](https://www.dotrmrt3.gov.ph/citizens-charter), then
  bump `checked`. When the 50% discount for everyone on LRT-2 and MRT-3 (since 2026-03-23, no end date published)
  ends, delete `everyone` from both lines; keep `round`.
- **Other electric utilities' own rates**: done 2026-12-28 for Visayan Electric (VECO), Davao Light and Cotabato Light
  (`data/static/utilities.json`). Upkeep, monthly around the 20th: open each `source` page → Average Monthly Rates →
  the month, add the residential figure to `months` and bump `checked`. Davao Light posts the full schedule; its total
  leaves out the ₱5 metering charge (`fixed`). Not added: MORE Power (posts only its generation charge), CEPALCO
  (no rate table found) and SFELAPCO (its own page is older than DOE's sheet).
- **North Luzon fuel & LPG**: DOE uploads scanned PDFs; add OCR (tesseract) with
  sanity checks (prices within range, brand columns from header positions).
- **Fuel history before late Aug 2026** from legacy.doe.gov.ph.
- **Ambiguous DOE place names** (San Jose, Sogod, Roxas, Sta. Cruz without province).
- **NIR / BARMM boundary changes**: newer PSGC list (current mirror predates NIR).
- **More DTI bulletins**: school supplies, Noche Buena, construction materials (seasonal).

## Features
- **Push price alerts**: built 2026-12-24 for the web app, off until the owner does the setup in
  `docs/push-alerts.md`. Opt-in Web Push, no account: Pages Functions + D1, checked after each deploy with
  the same code as Today's banner (`src/lib/alerts.ts`). Next: the Android APK (needs FCM), fuel and LPG targets.
- **Price map**: built 2026-12-28 (fuel, market food, Basket, LPG; saved prices on the device only). Next: prices
  shared between users (needs a server, spam checks and enough people), gadget store branches. Older reports are moved by the
  weekly change notices since 2026-12-29.
- **Market map**: done 2026-11-02 for the Basket (Metro Manila): your list's total on a pin at each nearby DA
  market, cheapest in green, on OpenStreetMap tiles placed by hand (`src/lib/map.ts`, no map library).
  Item details show the same map for the item's "Within 8 km" markets. Overlapping labels are nudged apart
  (`placeLabels`). The Map tab above can be moved and zoomed.
- **Share as image**: done on web 2026-11-02 (item detail → "Share as image" / "Save as image": a 1080×1080
  PNG card from `src/lib/card.ts`, shared as a file on phones, downloaded on desktop). Native builds still
  share text; an image there needs `expo-sharing` + `expo-file-system` (or `react-native-view-shot`).
- **Basket history**: done 2026-11-02. Basket shows what the list cost each week (Metro Manila: DA daily
  averages, last report of each week) or month (PSA elsewhere), from the history files the app already has
  (`basketHistory` in `src/lib/basket.ts`). It reprices today's list; it doesn't remember past lists.
- **Compare two places**: done 2026-11-02. New Compare tab (hideable): pick a second place; your Basket
  list total, fuel, LPG and every headline food item side by side, cheaper side in green
  (`src/components/CompareView.tsx`, `src/lib/compare.ts`), plus electricity (your utility's rate) and Metro
  Manila water.

## Infra
- Push touching `ingest/` also fetches: done 2026-11-06 (`update.yml` diffs the push against its base).
- Health check: done 2026-11-06. `presyo-ingest health` warns (GitHub Actions annotation) when a source's latest
  document is older than its usual cadence (`ingest/src/presyo_ingest/health.py`). Since 2026-12-28 the workflow
  also keeps one GitHub issue with the list (`scripts/stale-issue.sh`), closed when everything is current.
- Store builds (EAS) once native features (push, widgets) are needed.
