# Price map: design

Approved by the owner in chat on 2026-12-28 ("Yes, run with it"), with reported prices kept on the phone only.

## Why

Decide where to go before leaving the house. TankFul (fuel map) is the reference; Presyo does the same for
fuel and for the other products where a place has a price.

## Goals

- A **Map** tab with four layers: Fuel, Market food, Basket, LPG. "See on map" in Fuel, food items and Basket opens it.
- Price pins marked cheaper / average / pricier than nearby, by symbol and colour. Estimates have "~" and a dashed
  edge. Crowded pins group together.
- Filters: brand, fuel type, distance. "Search this area" after moving the map. Locate button.
- Bottom sheet with "Cheapest close by" that pulls up into a list, sorted by price, distance or real cost
  (what you buy plus the drive there and back).
- Station page: prices with their dates, your usual fill against the local average, directions, favourite,
  "Is this price right?", "I filled up here".
- Vehicles: fuel type, tank size, mileage.
- Dark mode, Filipino, list beside the map on desktop.

## Non-goals

- Shared reports, accounts, any server. Gadget branches. Medicine and groceries (no price per store).
- Company logos.

## Anti-goals

- Never show an estimate as if it were the price at that station.
- Never send a saved price, fill-up or location anywhere.

## Facts that shape it

- DOE gives a range per brand per city, so all stations of a brand in a city share one estimate. Brands DOE does not
  name count as "Independent", which is what DOE does.
- A station with no brand or name in OpenStreetMap gets no estimate; you can still save its price.
- DA prices are real prices per market, Metro Manila only.
- OpenStreetMap (Dec 2026): about 11,000 fuel stations and 700 LPG shops. ODbL: credit it.

## Approaches

1. **Grow Presyo's own tile map (chosen).** Drag, pinch, wheel and keyboard on top of `lib/map.ts`. One code path for
   web and Android, no new dependency. Whole zoom levels only, raster tiles.
2. MapLibre with vector tiles. Smoother and has dark styles, but a large download on the web and a separate native
   module and config on Android.
3. Google Maps. Needs a key and billing.

The owner left the how to the builder; this is the builder's call.

## Decisions

- **Stations** come from Overpass into `data/shops.json`, refreshed when older than 30 days, never replaced by a
  result that lost more than 30% of the places. Each is assigned to its city by boundary, then nearest centre.
- **Files for the app**: `map/index.json`, `map/fuel/<cell>.json` (0.25° cells, stations plus the latest prices of the
  areas they use), `map/lpg.json`.
- **Which area prices a station**: its own city if DOE lists the brand there, else the nearest monitored area within
  20 km that does. The station page names the area.
- **Nearby** = within the chosen distance of you, or of the map centre after "Search this area". The average, the
  pins and the list all use that same set. Cheaper / pricier = more than 0.75% from the average.
- **Real cost** = amount × price + fuel for the round trip, with road distance taken as 1.3 × straight line.
- **Usual fill** = middle of your last five fill-ups with that vehicle, else 80% of the tank.
- **A saved price** replaces the estimate for 10 days (same rule as DOE reports), then is marked out of date.
- Choosing a vehicle also sets the app's fuel and mileage, so Today and the trip calculator agree.
- Saved prices, favourites and fill-ups live under one `presyo.` storage key, so "Clear saved data" erases them.
- When the location is a picked city, distances are from its centre and the map says so.
