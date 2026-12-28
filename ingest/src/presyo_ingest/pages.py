"""Static HTML price pages for search engines, written into the built web app.

The app is a client-rendered single page, so crawlers see no prices. After
`expo export`, this turns the published JSON (app/public/data) into plain
pages under dist/prices/ plus dist/sitemap.xml. It only adds files: the app
bundle and index.html are untouched, and Cloudflare Pages serves a real file
before falling back to the app.

A page is only written when there is something to say: food nobody reported
lately and gadgets with a single offer appear in lists but get no page, and
variants of one product (local/imported, sizes) share a page.
"""

import json
import re
import shutil
import traceback
from collections import defaultdict
from dataclasses import dataclass, field
from functools import cache
from html import escape
from pathlib import Path

SITE = "https://presyo.pages.dev"
NCR = "130000000"

FOOD = {"rice": "Rice", "meat": "Meat & Eggs", "seafood": "Seafood", "vegetables": "Vegetables",
        "fruits": "Fruits", "pantry": "Pantry"}
FUEL = {"fuel_ron91": ("Gasoline RON 91", "regular unleaded"), "fuel_ron95": ("Gasoline RON 95", "premium unleaded"),
        "fuel_ron97": ("Gasoline RON 97", "super premium"), "fuel_ron100": ("Gasoline RON 100", ""),
        "fuel_diesel": ("Diesel", ""), "fuel_diesel_plus": ("Diesel Plus", "premium diesel"),
        "fuel_kerosene": ("Kerosene", "gaas")}
UNITS = {"kg": "kg", "pc": "piece", "L": "liter"}

# Page names where DA splits one product over several item names, or uses a clumsy one.
NAMES = {"rice_special": "Special Rice", "cabbage": "Cabbage", "bangus": "Bangus (Milkfish)", "garlic": "Garlic",
         "pechay": "Pechay", "cooking_oil_palm_1l": "Palm Cooking Oil"}

FRESH_REPORTS = 14   # food: reported within the last N reports (same rule as the Today card)
MIN_REPORTS = 10     # food: fewer observations than this is a one-off or a typo in the PDF
FRESH_WEEKS = 5      # fuel: a city's last report may be this much older than the newest one
MIN_OFFERS = 2       # gadgets: fewer priced offers than this makes a thin page

DA = ("DA Bantay Presyo", "https://www.da.gov.ph/price-monitoring/")
PSA = ("PSA OpenSTAT", "https://openstat.psa.gov.ph/")
DOE = ("Department of Energy", "https://www.doe.gov.ph/")
MERALCO = ("Meralco", "https://company.meralco.com.ph/news-and-advisories/rates-archives")
DTI = ("DTI", "https://www.dti.gov.ph/dti-consumer-space/dti-latest-srps-basic-necessities-prime-commodities/")


class Html(str):
    """Text that is already escaped markup; table() escapes everything else."""


@dataclass
class Page:
    path: str                    # "prices/rice/", always with the trailing slash Pages serves
    name: str                    # short label for lists and breadcrumbs
    title: str
    description: str
    h1: str
    lead: str
    body: str
    updated: str                 # data date, YYYY-MM-DD or YYYY-MM
    tab: str = "today"           # app tab the page links to
    price: str = ""              # current price as text, for lists
    ld: list[dict] = field(default_factory=list)
    parents: list[tuple[str, str]] = field(default_factory=list)  # [(name, path)]

    @property
    def url(self) -> str:
        return f"{SITE}/{self.path}"


# ---- formatting

MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
          "November", "December"]


def when(period: str) -> str:
    """"2026-10-05" -> "October 5, 2026"; "2026-09" -> "September 2026"."""
    y, m, *d = period.split("-")
    return f"{MONTHS[int(m) - 1]} {int(d[0])}, {y}" if d else f"{MONTHS[int(m) - 1]} {y}"


def slugify(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def ends(p) -> tuple[float, float]:
    """(low, high) of a price, which is one number or [min, max]."""
    return (p[0], p[1]) if isinstance(p, list) else (p, p)


def mid(p) -> float:
    lo, hi = ends(p)
    return (lo + hi) / 2


def peso(p) -> str:
    if p is None:
        return "—"
    lo, hi = ends(p)
    return f"₱{lo:,.2f}" if lo == hi else f"₱{lo:,.2f}–₱{hi:,.2f}"


def span(prices) -> list | None:
    """Lowest and highest over many prices."""
    e = [ends(p) for p in prices if p is not None]
    return [min(lo for lo, _ in e), max(hi for _, hi in e)] if e else None


def moved(now, before) -> str:
    """"up ₱1.20 (2.5%)" between two prices."""
    if now is None or before is None or not mid(before):
        return "—"
    d = mid(now) - mid(before)
    if abs(d) < 0.005:
        return "no change"
    return f"{'up' if d > 0 else 'down'} ₱{abs(d):,.2f} ({abs(d) / mid(before) * 100:.1f}%)"


def text(s) -> str:
    return s if isinstance(s, Html) else escape(str(s))


def link(label: str, href: str, rel: str = "") -> Html:
    attrs = f' rel="{escape(rel)}"' if rel else ""
    return Html(f'<a href="{escape(href)}"{attrs}>{escape(label)}</a>')


def web_url(url: str | None) -> str | None:
    """Store links come from scraped pages: only http(s) may become an href."""
    return url if url and re.match(r"https?://", url) else None


def table(caption: str, head: list[str], rows: list[list]) -> str:
    """The first cell of each row is its header. Scrolls sideways on narrow screens."""
    if not rows:
        return ""
    th = "".join(f'<th scope="col">{text(h)}</th>' for h in head)
    body = "".join(f'<tr><th scope="row">{text(r[0])}</th>{"".join(f"<td>{text(c)}</td>" for c in r[1:])}</tr>'
                   for r in rows)
    return (f'<div class="t" role="region" tabindex="0" aria-label="{escape(caption)}"><table>'
            f"<caption>{escape(caption)}</caption><thead><tr>{th}</tr></thead><tbody>{body}</tbody></table></div>\n")


def h2(s: str) -> str:
    return f"<h2>{escape(s)}</h2>\n"


def para(s) -> str:
    return f"<p>{text(s)}</p>\n"


def source(who: tuple[str, str], note: str) -> str:
    return f'<p class="m">Source: {link(*who)}. {escape(note)}</p>\n'


# ---- structured data

def script_json(obj) -> str:
    """JSON that is safe inside <script>: nothing in it can close the tag or open a comment."""
    s = json.dumps(obj, ensure_ascii=False, separators=(",", ":"))
    for c in "<>&\u2028\u2029":
        s = s.replace(c, f"\\u{ord(c):04x}")
    return s


def dataset(page: Page, who: tuple[str, str], covers: str, area: str, files: list[str], measured: list[dict]) -> dict:
    """Government observations are a schema.org Dataset: nothing here is for sale."""
    return {
        "@type": "Dataset", "name": page.h1, "description": page.description, "url": page.url,
        "dateModified": page.updated, "temporalCoverage": covers, "spatialCoverage": area,
        "isAccessibleForFree": True,
        "creator": {"@type": "Organization", "name": who[0], "url": who[1]},
        "publisher": {"@type": "Organization", "name": "Presyo", "url": f"{SITE}/"},
        "variableMeasured": measured,
        "distribution": [{"@type": "DataDownload", "encodingFormat": "application/json",
                          "contentUrl": f"{SITE}/data/{f}"} for f in files],
    }


def measure(name: str, p, unit: str) -> dict:
    lo, hi = ends(p)
    return {"@type": "PropertyValue", "name": name, "unitText": f"PHP per {unit}",
            **({"value": lo} if lo == hi else {"minValue": lo, "maxValue": hi})}


def item_list(pages: list[Page]) -> dict:
    return {"@type": "ItemList", "numberOfItems": len(pages), "itemListElement": [
        {"@type": "ListItem", "position": i, "name": p.name, "url": p.url} for i, p in enumerate(pages, 1)]}


# ---- page shell

CSS = """:root{color-scheme:light dark;--bg:#f5f5f0;--card:#fff;--text:#1c1f1a;--muted:#5c6058;--line:#dcdcd4;--link:#166534}
@media(prefers-color-scheme:dark){:root{--bg:#0f1110;--card:#191c1a;--text:#eceee9;--muted:#a1a69c;--line:#2a2e2b;--link:#4ade80}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--text);font:16px/1.55 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
header,main,footer{max-width:800px;margin:0 auto;padding:16px}
a{color:var(--link)}a:focus-visible,.t:focus-visible{outline:3px solid var(--link);outline-offset:2px}
.brand{font-size:24px;font-weight:800;text-decoration:none}
nav ol{list-style:none;display:flex;flex-wrap:wrap;margin:8px 0 0;padding:0;font-size:14px}
nav li+li::before{content:"/";margin:0 8px;color:var(--muted)}nav a{display:inline-block;padding:4px 0}
h1{font-size:28px;line-height:1.2;margin:0 0 12px}h2{font-size:20px;margin:32px 0 8px}
.lead{font-size:18px}.m,footer{font-size:14px;color:var(--muted)}
.t{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:12px;margin:12px 0}
table{border-collapse:collapse;width:100%;font-size:15px;font-variant-numeric:tabular-nums}
caption{text-align:left;padding:12px 12px 4px;font-weight:600}
th,td{text-align:left;padding:10px 12px;border-top:1px solid var(--line);vertical-align:top}
thead th{border-top:0;color:var(--muted);font-size:13px}tbody th{font-weight:600}
.app{display:inline-block;background:#166534;color:#fff;padding:12px 18px;border-radius:12px;font-weight:600;text-decoration:none}
"""


def render(page: Page) -> str:
    trail = [("Presyo", "")] + page.parents + [(page.name, page.path)]
    crumbs = "".join(f"<li>{link(name, f'/{path}')}</li>" for name, path in trail[:-1])
    graph = [{"@type": "BreadcrumbList", "itemListElement": [
        {"@type": "ListItem", "position": i, "name": name, "item": f"{SITE}/{path}"}
        for i, (name, path) in enumerate(trail, 1)]}] + page.ld
    title, desc = escape(page.title), escape(page.description)
    return f"""<!DOCTYPE html>
<html lang="en-PH">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{escape(page.url)}">
<meta property="og:site_name" content="Presyo">
<meta property="og:type" content="website">
<meta property="og:locale" content="en_PH">
<meta property="og:url" content="{escape(page.url)}">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:image" content="{SITE}/logo512.png">
<meta name="twitter:card" content="summary">
<meta name="theme-color" content="#15803D">
<link rel="icon" href="/logo192.png">
<style>{CSS}</style>
<script type="application/ld+json">{script_json({"@context": "https://schema.org", "@graph": graph})}</script>
</head>
<body>
<header>
<a class="brand" href="/">Presyo</a>
<nav aria-label="Breadcrumb"><ol>{crumbs}<li aria-current="page">{escape(page.name)}</li></ol></nav>
</header>
<main>
<h1>{escape(page.h1)}</h1>
<p class="lead">{escape(page.lead)}</p>
<p class="m">Data as of <time datetime="{escape(page.updated)}">{escape(when(page.updated))}</time></p>
<p><a class="app" href="/?tab={escape(page.tab)}">See prices near you in the app</a></p>
{page.body}</main>
<footer>Presyo collects published prices. It sells nothing and is not affiliated with the government or any store.
{link("All prices", "/prices/")}</footer>
</body>
</html>
"""


NOT_FOUND = f"""<!DOCTYPE html>
<html lang="en-PH">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Price page not found | Presyo</title>
<style>{CSS}</style>
</head>
<body>
<main>
<h1>No page for this price</h1>
<p>It may no longer be reported or sold. <a href="/prices/">See all prices</a> or <a href="/">open the app</a>.</p>
</main>
</body>
</html>
"""


# ---- food: DA daily index for Metro Manila, PSA monthly averages elsewhere

def last_index(s: list) -> int | None:
    return next((i for i in range(len(s) - 1, -1, -1) if s[i] is not None), None)


def food_groups(body: dict) -> list[tuple[str, str, list[dict]]]:
    """[(slug, name, variants)]: one entry per product, skipping what isn't reported any more."""
    n = len(body["periods"])
    live = [it for it in body["items"]
            if (i := last_index(it["s"])) is not None and i >= n - FRESH_REPORTS
            and sum(v is not None for v in it["s"]) >= MIN_REPORTS]
    # an item name with a key anywhere pulls its keyless variants into the same page
    key_of = {it["item"]: it["key"] for it in live if it.get("key")}
    groups: dict[str, list[dict]] = defaultdict(list)
    for it in live:
        groups[key_of.get(it["item"], it["item"])].append(it)
    out = {}
    for g, items in groups.items():
        name = NAMES.get(g) or min((it["item"] for it in items), key=len)
        out.setdefault(slugify(g if g in key_of.values() else name), (name, items))
    return [(slug, name, items) for slug, (name, items) in sorted(out.items(), key=lambda x: x[1][0])]


def variant_label(it: dict, name: str, items: list[dict]) -> str:
    several = len({x["item"] for x in items}) > 1
    parts = [it["item"] if several else "", (it.get("origin") or "").capitalize(), it.get("spec") or ""]
    return ", ".join(p for p in parts if p) or name


def food_page(cat: str, slug: str, name: str, items: list[dict], periods: list[str], psa: dict, places: dict,
              latest: dict | None) -> Page:
    unit = UNITS.get(items[0]["unit"], items[0]["unit"])
    label = {id(it): variant_label(it, name, items) for it in items}
    at = {id(it): last_index(it["s"]) for it in items}
    updated = periods[max(at.values())]
    current = [it for it in items if periods[at[id(it)]] == updated]
    price = peso(span(it["s"][at[id(it)]] for it in current))

    rows = []
    for it in items:
        s, i = it["s"], at[id(it)]
        month_ago = next((s[j] for j in range(i - 1, -1, -1)
                          if s[j] is not None and _days(periods[j], periods[i]) >= 28), None)
        rows.append([label[id(it)], peso(s[i]), when(periods[i]), moved(s[i], month_ago), peso(span(s))])
    body = h2("Current price in Metro Manila")
    body += table(f"{name}, price per {unit}", ["Type", "Price", "Reported", "Against a month earlier",
                                               f"Range since {when(periods[0][:7])}"], rows)
    body += source(DA, "Average prevailing retail price across monitored Metro Manila wet markets. "
                       "Your own palengke may charge more or less.")

    key = next((it["key"] for it in items if it.get("key")), None)
    if key and latest:
        sold = [x for x in latest["items"] if x.get("key") == key]
        cols = [variant_label(x, "Price", sold) for x in sold]
        by_market = {m: [peso(x["m"].get(m)) for x in sold] for x in sold for m in x["m"]}
        names = places["markets"]
        body += table(f"{name} by Metro Manila market, {when(latest['date'])}", ["Market", *cols],
                      [[names[m], *by_market[m]] for m in sorted(by_market, key=lambda m: names.get(m, "")) if m in names])

    shown = items[:4]
    recent = [i for i in range(len(periods) - 1, -1, -1) if any(it["s"][i] is not None for it in shown)][:7]
    head = [label[id(it)] for it in shown]
    body += h2("Price history")
    body += table("Latest reports", ["Date", *head],
                  [[when(periods[i]), *(peso(it["s"][i]) for it in shown)] for i in recent])
    months: dict[str, list[int]] = defaultdict(list)
    for i, p in enumerate(periods):
        months[p[:7]].append(i)
    monthly = []
    for m in sorted(months, reverse=True)[:12]:
        cells = []
        for it in shown:
            v = [mid(it["s"][i]) for i in months[m] if it["s"][i] is not None]
            cells.append(peso(sum(v) / len(v)) if v else "—")
        if any(c != "—" for c in cells):
            monthly.append([when(m), *cells])
    body += table("Monthly average of the daily reports", ["Month", *head], monthly)

    regional = psa.get((key, items[0]["unit"]))
    if regional:
        body += h2(f"{name} prices by province and city")
        body += table(f"Monthly average retail price per {unit}", ["Area", "Item", "Price", "Month"], regional)
        body += source(PSA, "Published monthly, about a month late.")

    each = ", ".join(f"{peso(it['s'][at[id(it)]])}{f' ({label[id(it)].lower()})' if len(current) > 1 else ''}"
                     for it in current[:3])
    page = Page(
        path=f"prices/{cat}/{slug}/", name=name, updated=updated, tab=cat, price=f"{price} per {unit}",
        title=f"{name} Price per {unit.capitalize()} Philippines, {when(updated)} | Presyo",
        description=f"{name} costs {price} per {unit} in Metro Manila as of {when(updated)}. "
                    "See the latest reports, monthly averages and source.",
        h1=f"{name} price in the Philippines",
        lead=f"{name} averages {each} per {unit} in Metro Manila as of {when(updated)}, "
             "according to the Department of Agriculture's daily price index.",
        body=body, parents=[("Prices", "prices/"), (FOOD[cat], f"prices/{cat}/")])
    page.ld = [dataset(page, DA, f"{periods[0]}/{updated}", "Metro Manila, Philippines",
                       [f"da/index-{cat}.json"],
                       [measure(label[id(it)], it["s"][at[id(it)]], unit) for it in current])]
    return page


def _days(a: str, b: str) -> int:
    from datetime import date

    return (date.fromisoformat(b) - date.fromisoformat(a)).days


def psa_rows(read, codes: list[str], places: dict) -> dict[tuple, list[list]]:
    """{(key, unit): [[area, PSA's item name, price, month]]}, areas in name order."""
    out: dict[tuple, list[list]] = defaultdict(list)
    for code in codes:
        body, area = read(f"psa/{code}.json"), places["names"].get(code)
        if not body or not area:
            continue
        n = len(body["periods"])
        for it in body["items"]:
            i = last_index(it["s"])
            if it.get("key") and i is not None and i >= n - 3:
                out[(it["key"], it["unit"])].append([area, it["item"], peso(it["s"][i]), when(body["periods"][i])])
    for rows in out.values():
        rows.sort(key=lambda r: (r[0], r[1]))
    return out


def food_section(read, places: dict, cat: str, psa: dict) -> list[Page]:
    body = read(f"da/index-{cat}.json")
    if not body:
        return []
    latest = read("da/latest.json")
    pages = [food_page(cat, slug, name, items, body["periods"], psa, places, latest)
             for slug, name, items in food_groups(body)]
    label = FOOD[cat]
    return index_page(cat, label, f"{label} prices in the Philippines",
                      f"Latest Metro Manila prices of {len(pages)} {label.lower()} items from DA Bantay Presyo, "
                      "with history and the market or province detail where it is published.", pages, tab=cat)


def index_page(slug: str, name: str, h1: str, about: str, pages: list[Page], tab: str, extra: str = "") -> list[Page]:
    """[category page, *pages]; nothing when the category has no pages."""
    if not pages:
        return []
    updated = max(p.updated for p in pages)
    page = Page(path=f"prices/{slug}/", name=name, updated=updated, tab=tab,
                title=f"{name} Prices Philippines, {when(updated)} | Presyo", description=about, h1=h1, lead=about,
                body=table(f"{name}: latest prices", ["Item", "Price", "As of"],
                           [[link(p.name, f"/{p.path}"), p.price, when(p.updated)] for p in pages]) + extra,
                price=f"{len(pages)} items", ld=[item_list(pages)], parents=[("Prices", "prices/")])
    return [page, *pages]


# ---- fuel and LPG: DOE, per city and brand

def summarize(rows: list[dict]) -> tuple:
    """(DOE's common price or None, [low, high] over brands and the common price)."""
    common = next((r["p"] for r in rows if not r.get("brand")), None)
    return common, span(r["p"] for r in rows)


def by_region(caption: str, head: list[str], cities: dict[str, list], places: dict) -> str:
    """One table per region; `cities` is {area code: cells}."""
    regions: dict[str, list] = defaultdict(list)
    for code, cells in cities.items():
        if code in places["names"]:
            regions[places["region"].get(code, "")].append([places["names"][code], *cells])
    order = sorted(regions, key=lambda r: (r != NCR, places["names"].get(r, "")))
    return "".join(table(f"{caption}, {places['names'].get(r, 'other areas')}", head, sorted(regions[r])) for r in order)


def fuel_section(read, places: dict, codes: list[str]) -> list[Page]:
    files = {c: f["weeks"] for c in codes if (f := read(f"fuel/{c}.json")) and f["weeks"]}
    if not files:
        return []
    adjust = (read("fuel/adjust.json") or {"weeks": []})["weeks"]
    newest = max(w[-1]["start"] for w in files.values())
    files = {c: w for c, w in files.items() if _days(w[-1]["start"], newest) <= FRESH_WEEKS * 7}
    pages = [p for key in FUEL if (p := fuel_page(key, files, places, adjust))]
    return index_page("fuel", "Fuel", "Fuel prices in the Philippines",
                      "Gasoline, diesel and kerosene pump prices by city and brand from the Department of Energy's "
                      "weekly monitoring.", pages, tab="fuel")


def fuel_page(key: str, files: dict, places: dict, adjust: list[dict]) -> Page | None:
    name, hint = FUEL[key]
    cities, latest = {}, {}
    for code, weeks in files.items():
        rows = [r for r in weeks[-1]["rows"] if r["key"] == key]
        if rows:
            common, rng = summarize(rows)
            cities[code] = [peso(rng), peso(common), when(weeks[-1]["start"])]
            latest[code] = (weeks[-1], rows)
    if not cities:
        return None
    # Metro Manila is the headline; a product not sold or monitored there uses every city
    ncr = [c for c in latest if places["region"].get(c) == NCR]
    scope, area = (ncr, "Metro Manila") if ncr else (list(latest), "monitored Philippine cities")
    start = max(latest[c][0]["start"] for c in scope)
    scope = [c for c in scope if latest[c][0]["start"] == start]
    week = latest[scope[0]][0]
    price = span(r["p"] for c in scope for r in latest[c][1])

    brands: dict[str, list] = defaultdict(list)
    for c in scope:
        for r in latest[c][1]:
            if r.get("brand"):
                brands[r["brand"]].append(r["p"])
    history: dict[str, list] = defaultdict(list)
    for c in (ncr or latest):
        for w in files[c]:
            history[w["start"]] += [r["p"] for r in w["rows"] if r["key"] == key]
    past = [(s, span(v)) for s, v in sorted(history.items(), reverse=True) if v]

    body = h2(f"By brand in {area}")
    body += table(f"{name} per liter, week of {when(start)}", ["Brand", "Lowest to highest"],
                  sorted(([b, peso(span(v))] for b, v in brands.items()), key=lambda r: r[0]))
    kind = key.removeprefix("fuel_").replace("_plus", "")
    kind = "gasoline" if kind.startswith("ron") else kind
    if adjust and kind in adjust[-1]["products"]:
        a = adjust[-1]
        m = a["products"][kind]["median"]
        change = f"{'increase' if m > 0 else 'rollback'} of ₱{abs(m):.2f} per liter" if m else "no change"
        body += para(f"Latest oil company notices ({when(a['start'])} to {when(a['end'])}): {change} for {kind}, "
                     "the middle of what companies announced.")
    body += h2("Weekly history")
    body += table(f"{name} in {area}, lowest to highest pump price", ["Week of", "Price per liter"],
                  [[when(s), peso(p)] for s, p in past[:10]])
    body += h2("By city and municipality")
    body += by_region(f"{name} per liter", ["Area", "Lowest to highest", "DOE common price", "Week of"], cities, places)
    body += source(DOE, "Weekly retail pump price monitoring. Ranges are the lowest and highest price seen at stations "
                        "in the area; the common price is DOE's own figure for it.")

    page = Page(
        path=f"prices/fuel/{slugify(name)}/", name=name, updated=start, tab="fuel", price=f"{peso(price)} per liter",
        title=f"{name} Price Philippines, Week of {when(start)} | Presyo",
        description=f"{name} costs {peso(price)} per liter in {area}, week of {when(start)}. "
                    f"Compare brands and {len(cities)} cities and towns.",
        h1=f"{name} price in the Philippines",
        lead=f"{name}{f' ({hint})' if hint else ''} sells for {peso(price)} per liter in {area} in the week of "
             f"{when(week['start'])} to {when(week['end'])}, according to the Department of Energy.",
        body=body, parents=[("Prices", "prices/"), ("Fuel", "prices/fuel/")])
    page.ld = [dataset(page, DOE, f"{past[-1][0]}/{week['end']}", "Philippines", [f"fuel/{c}.json" for c in scope[:20]],
                       [measure(f"{name}, {area}", price, "liter")])]
    return page


def lpg_section(read, places: dict, codes: list[str]) -> list[Page]:
    files = {c: f["months"] for c in codes if (f := read(f"lpg/{c}.json")) and f["months"]}
    if not files:
        return []
    newest = max(m[-1]["start"] for m in files.values())
    cities, brands, used = {}, defaultdict(list), []
    for code, months in files.items():
        last = months[-1]
        if _days(last["start"], newest) > 62:
            continue
        cities[code] = [peso(summarize(last["rows"])[1]), str(sum(1 for r in last["rows"] if r.get("brand")) or "—"),
                        when(last["start"][:7])]
        if last["start"] == newest:
            used.append(code)
            for r in last["rows"]:
                if r.get("brand"):
                    brands[r["brand"]].append(r["p"])
    ncr = [c for c in used if places["region"].get(c) == NCR]
    scope, area = (ncr, "Metro Manila") if ncr else (used, "monitored Philippine cities")
    price = span(r["p"] for c in scope for r in files[c][-1]["rows"])
    month = when(newest[:7])

    body = h2("By brand")
    body += table(f"11 kg LPG tank, all monitored areas, {month}", ["Brand", "Lowest to highest", "Areas"],
                  [[b, peso(span(v)), str(len(v))] for b, v in sorted(brands.items())])
    monthly = read("lpg/ncr-monthly.json")
    if monthly:
        body += h2("Monthly history")
        body += table("11 kg LPG tank in Metro Manila", ["Month", "Lowest to highest"],
                      [[when(p), peso(s)] for p, s in list(zip(monthly["periods"], monthly["s"]))[:-13:-1]])
    body += h2("By city and municipality")
    body += by_region("11 kg LPG tank", ["Area", "Lowest to highest", "Brands", "Month"], cities, places)
    body += source(DOE, "Monthly price monitoring of 11 kg household LPG.")
    page = Page(
        path="prices/lpg/", name="LPG", updated=newest, tab="fuel", price=f"{peso(price)} per 11 kg tank",
        title=f"LPG Price Philippines, 11 kg Tank, {month} | Presyo",
        description=f"An 11 kg LPG tank costs {peso(price)} in {area} as of {month}. "
                    f"Compare Gasul, Solane and other brands in {len(cities)} cities and towns.",
        h1="LPG price in the Philippines (11 kg tank)",
        lead=f"An 11 kg household LPG tank costs {peso(price)} in {area} in {month}, "
             "according to the Department of Energy.",
        body=body, parents=[("Prices", "prices/")])
    first = min(m[0]["start"] for m in files.values())
    page.ld = [dataset(page, DOE, f"{first}/{newest}", "Philippines", [f"lpg/{c}.json" for c in scope[:20]],
                       [measure(f"11 kg LPG tank, {area}", price, "11 kg tank")])]
    return [page]


# ---- electricity: DOE rate per utility, Meralco's own bill table

def power_section(read, places: dict, codes: list[str]) -> list[Page]:
    regions = {c: f for c in codes if (f := read(f"power/{c}.json"))}
    newest, body, count, meralco = "", "", 0, None
    files = []
    for code in sorted(regions, key=lambda c: (c != NCR, places["names"].get(c, ""))):
        periods, rows = regions[code]["periods"], []
        for u in regions[code]["utilities"]:
            i = last_index(u["s"])
            if i is None or i < len(periods) - 4:
                continue
            before = next((v for v in reversed(u["s"][:i]) if v is not None), None)
            rows.append([u.get("name") or u["id"], peso(u["s"][i]), moved(u["s"][i], before), when(periods[i])])
            newest = max(newest, periods[i])
            if u["id"] == "MERALCO":
                meralco = (code, periods, u["s"], i)
        if rows:
            count += len(rows)
            files.append(f"power/{code}.json")
            body += table(f"Residential rate per kWh, {places['names'].get(code, 'other areas')}",
                          ["Utility", "Rate per kWh", "Against the previous report", "Month"], rows)
    if not count:
        return []
    extra = h2("By region and utility") + body + source(DOE, "Residential rates per distribution utility, all charges.")
    child = [meralco_page(read, *meralco)] if meralco else []
    about = (f"Residential electricity rates per kWh of {count} Philippine distribution utilities, "
             "from the Department of Energy.")
    page = Page(path="prices/electricity/", name="Electricity", updated=newest, tab="power",
                title=f"Electricity Rates per kWh Philippines, {when(newest)} | Presyo", description=about,
                h1="Electricity rates in the Philippines", lead=about, price=f"{count} utilities",
                body="".join(para(Html(f"{link(p.name, f'/{p.path}')}: {escape(p.price)}, with the full bill by usage."))
                             for p in child) + extra,
                parents=[("Prices", "prices/")])
    page.ld = [dataset(page, DOE, f"{min(f['periods'][0] for f in regions.values())}/{newest}", "Philippines", files,
                       [{"@type": "PropertyValue", "name": "Residential electricity rate", "unitText": "PHP per kWh"}])]
    return [page, *child]


def meralco_page(read, code: str, periods: list[str], s: list, i: int) -> Page:
    rate, month = s[i], when(periods[i])
    before = next((v for v in reversed(s[:i]) if v is not None), None)
    body = h2("Monthly history")
    body += table("Meralco residential rate", ["Month", "Rate per kWh"],
                  [[when(periods[j]), peso(s[j])] for j in range(i, max(-1, i - 12), -1) if s[j] is not None])
    body += source(DOE, "Average residential rate, all charges.")
    bills = (read("power/meralco.json") or {"months": []})["months"]
    if bills:
        last = bills[-1]
        body += h2("Meralco bill by usage")
        body += table(f"Total residential bill, {when(last['month'])}", ["Monthly use", "Bill"],
                      [[f"{kwh:,} kWh", peso(total)] for kwh, total in last["regular"]])
        body += source(MERALCO, "Regular residential customers, all charges and VAT. Local franchise tax varies by city.")
    page = Page(
        path="prices/electricity/meralco/", name="Meralco rate", updated=periods[i], tab="power",
        price=f"{peso(rate)} per kWh", title=f"Meralco Rate per kWh, {month} | Presyo",
        description=f"Meralco's residential rate is {peso(rate)} per kWh in {month}. "
                    "See the monthly history and the total bill by kWh used.",
        h1="Meralco rate per kWh",
        lead=f"Meralco's residential rate is {peso(rate)} per kWh in {month}, {moved(rate, before)} "
             "against the previous report." if before is not None else
             f"Meralco's residential rate is {peso(rate)} per kWh in {month}.",
        body=body, parents=[("Prices", "prices/"), ("Electricity", "prices/electricity/")])
    page.ld = [dataset(page, DOE, f"{periods[0]}/{periods[i]}", "Meralco franchise area, Philippines",
                       [f"power/{code}.json"], [measure("Meralco residential rate", rate, "kWh")])]
    return page


# ---- grocery: DTI suggested retail prices, one bulletin on one page

def grocery_section(read) -> list[Page]:
    srp = read("grocery/srp.json")
    if not srp or not srp["sections"]:
        return []
    count, date = sum(len(s["items"]) for s in srp["sections"]), srp["effective"]
    body = "".join(table(s["name"], ["Item", "Size", "SRP"],
                         [[i["item"], i.get("size", "—"), peso(i["srp"])] for i in s["items"]]) for s in srp["sections"])
    body += source(DTI, "Suggested retail prices are national guidance; stores may sell for less.")
    page = Page(
        path="prices/grocery-srp/", name="Grocery SRP", updated=date, tab="grocery", price=f"{count} items",
        title=f"DTI SRP List Philippines, Effective {when(date)} | Presyo",
        description=f"DTI suggested retail prices of {count} grocery items: sardines, milk, coffee, bread, noodles and "
                    f"more, effective {when(date)}.",
        h1="DTI suggested retail prices (SRP)",
        lead=f"The latest DTI bulletin sets suggested retail prices for {count} basic goods, effective {when(date)}.",
        body=body, parents=[("Prices", "prices/")])
    page.ld = [dataset(page, DTI, date, "Philippines", ["grocery/srp.json"],
                       [{"@type": "PropertyValue", "name": "Suggested retail price", "unitText": "PHP"}])]
    return [page]


# ---- gadgets: store prices, so these are real offers, each by the store that made it

def gadget_section(read) -> list[Page]:
    index = read("gadgets/index.json")
    if not index:
        return []
    stores = {s["id"]: s for s in index["stores"]}
    cats = {c["id"]: c["label"] for c in index["categories"]}
    pages, listed = [], []
    for m in index["models"]:
        # one-store game listings come and go every week: the app has them
        if m["cat"] == "games":
            continue
        doc = read(f"gadgets/{m['key']}.json")
        page = gadget_page(m, doc, stores) if doc else None
        if page:
            pages.append(page)
        listed.append([link(m["name"], f"/{page.path}") if page else m["name"], cats.get(m["cat"], m["cat"]),
                       f"from {peso(m['from'])}" if m.get("from") else "out of stock"])
    if not pages:
        return []
    about = f"Lowest Philippine store prices of {len(listed)} phones, tablets, Macs, watches, earphones and consoles."
    page = Page(path="prices/gadgets/", name="Gadgets", updated=max(p.updated for p in pages), tab="gadgets",
                title="Gadget Prices Philippines: iPhone, Galaxy, iPad, Mac | Presyo", description=about,
                h1="Gadget prices in the Philippines", lead=about, price=f"{len(listed)} models",
                body=table("Models and lowest price in stock", ["Model", "Type", "Price"], listed),
                ld=[item_list(pages)], parents=[("Prices", "prices/")])
    return [page, *pages]


def gadget_page(m: dict, doc: dict, stores: dict) -> Page | None:
    offers = [(v["spec"], o) for v in doc["variants"] for o in v["offers"] if "price" in o and o["store"] in stores]
    if len(offers) < MIN_OFFERS:
        return None
    name = m["name"]
    # the data date is the last price change, not the last check: that moves twice a day
    changes = sorted(((day, spec, o["store"], p) for v in doc["variants"] for spec in [v["spec"]] for o in v["offers"]
                      if o["store"] in stores for day, p in o["h"]), key=lambda c: c[0], reverse=True)
    updated = changes[0][0]
    checked = max(stores[o["store"]]["checked"] for _, o in offers)
    rows = []
    for spec, o in offers:
        shop, url = stores[o["store"]]["name"], web_url(o.get("url"))
        stock = "pre-order" if o.get("pre") else {True: "in stock", False: "out of stock"}.get(o.get("stock"), "not stated")
        rows.append([spec, link(shop, url, "nofollow noopener") if url else shop, peso(o["price"]), stock])
    body = h2("Prices by store") + table(f"{name}, checked {when(checked)}", ["Variant", "Store", "Price", "Stock"], rows)
    # every history starts with the day tracking began: only later entries are changes
    began = {(v["spec"], o["store"]): o["h"][0][0] for v in doc["variants"] for o in v["offers"] if o["h"]}
    seen = [c for c in changes if c[0] != began[(c[1], c[2])]]
    if seen:
        body += h2("Price changes")
        body += table("Latest changes", ["Date", "Variant", "Store", "Price"],
                      [[when(d), spec, stores[st]["name"], peso(p) if p is not None else "no longer listed"]
                       for d, spec, st, p in seen[:12]])
    body += '<p class="m">Source: the stores\' own websites. Prices can change before you check out.</p>\n'
    names = sorted({stores[o["store"]]["name"] for _, o in offers})
    live = [x for x in offers if x[1].get("stock") is not False] or offers
    low, high = span(o["price"] for _, o in live)
    best = f"starts at {peso(low)}" if m.get("from") else f"is out of stock and was listed from {peso(low)}"
    page = Page(
        path=f"prices/gadgets/{slugify(m['key'])}/", name=name, updated=updated, tab="gadgets",
        price=f"from {peso(m['from'])}" if m.get("from") else "out of stock",
        title=f"{name} Price Philippines, Compare Stores | Presyo",
        description=f"{name} {best} in the Philippines. Compare {len(offers)} offers from {', '.join(names[:3])}"
                    f"{' and more' if len(names) > 3 else ''}.",
        h1=f"{name} price in the Philippines",
        lead=f"{name} {best} at {len(names)} Philippine {'store' if len(names) == 1 else 'stores'}, "
             f"checked on {when(checked)}.",
        body=body, parents=[("Prices", "prices/"), ("Gadgets", "prices/gadgets/")])

    def offer(spec: str, o: dict) -> dict:
        shop, url = stores[o["store"]], web_url(o.get("url"))
        state = "PreOrder" if o.get("pre") else {True: "InStock", False: "OutOfStock"}.get(o.get("stock"))
        return {"@type": "Offer", "name": f"{name} {spec}", "price": o["price"], "priceCurrency": "PHP",
                **({"url": url} if url else {}), **({"availability": f"https://schema.org/{state}"} if state else {}),
                "seller": {"@type": "Organization", "name": shop["name"], "url": shop["url"]}}

    page.ld = [{"@type": "Product", "name": name, "url": page.url, "description": page.description,
                **({"brand": {"@type": "Brand", "name": m["make"]}} if m.get("make") not in (None, "Other") else {}),
                "offers": {"@type": "AggregateOffer", "priceCurrency": "PHP", "lowPrice": low, "highPrice": high,
                           "offerCount": len(live), "offers": [offer(*x) for x in live]}}]
    return page


# ---- everything

def load_places(read) -> dict:
    """{names: code -> label, region: code -> region code, markets: id -> name}"""
    doc = read("places.json") or {"cols": [], "rows": [], "names": {}}
    names = {**doc["names"], NCR: "Metro Manila", "PH": "Philippines"}
    region = {}
    for row in doc["rows"]:
        r = dict(zip(doc["cols"], row))
        city = re.sub(r"^City of (.+)$", r"\1 City", r["name"])
        where = None if r["region"] == NCR else doc["names"].get(r["province"] or "")
        names[r["code"]] = f"{city}, {where}" if where else city
        region[r["code"]] = r["region"]
    return {"names": names, "region": region, "markets": {m["id"]: m["name"] for m in read("markets.json") or []}}


def collect(data: Path) -> list[Page]:
    """Every page, hub first. One broken file costs its own section, not the rest."""
    def read(rel: str):
        path = data / rel
        return json.loads(path.read_text()) if path.exists() else None

    def codes(folder: str) -> list[str]:
        return sorted(p.stem for p in (data / folder).glob("*.json"))

    places = load_places(read)
    psa = cache(lambda: psa_rows(read, codes("psa"), places))
    sections = [(cat, lambda cat=cat: food_section(read, places, cat, psa())) for cat in FOOD]
    sections += [
        ("fuel", lambda: fuel_section(read, places, [c for c in codes("fuel") if c != "adjust"])),
        ("lpg", lambda: lpg_section(read, places, [c for c in codes("lpg") if c != "ncr-monthly"])),
        ("electricity", lambda: power_section(read, places, [c for c in codes("power") if c not in ("meralco", "utilities")])),
        ("grocery", lambda: grocery_section(read)),
        ("gadgets", lambda: gadget_section(read)),
    ]
    tops, pages = [], []
    for name, section in sections:
        try:
            found = section()
        except Exception as e:
            traceback.print_exc()
            print(f"::warning title=presyo-ingest pages: {name} failed::{e!r}")
            continue
        tops += found[:1]
        pages += found
    if not tops:
        return []
    about = ("Current prices of rice, meat, fish, vegetables, fuel, LPG, electricity, groceries and gadgets in the "
             "Philippines, each with its date and source.")
    hub = Page(path="prices/", name="Prices", title="Prices in the Philippines: Food, Fuel, LPG, Power, Gadgets | Presyo",
               description=about, h1="Prices in the Philippines", lead=about, updated=max(p.updated for p in tops),
               body=table("Price categories", ["Category", "Latest", "As of"],
                          [[link(p.name, f"/{p.path}"), p.price, when(p.updated)] for p in tops]),
               ld=[item_list(tops)])
    return [hub, *pages]


def sitemap(pages: list[Page]) -> str:
    """lastmod is the date of the data on the page, so it only moves when a price does."""
    urls = [(f"{SITE}/", pages[0].updated)] + [(p.url, p.updated) for p in pages]
    body = "".join(f"<url><loc>{escape(u)}</loc><lastmod>{d if len(d) == 10 else f'{d}-01'}</lastmod></url>\n"
                   for u, d in urls)
    return ('<?xml version="1.0" encoding="UTF-8"?>\n'
            f'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n{body}</urlset>\n')


def write(data: Path, dist: Path) -> int:
    """Write the pages and the sitemap into a finished web build. Returns the page count."""
    pages = collect(data)
    if not pages:
        raise SystemExit(f"pages: no data in {data}; run `presyo-ingest build` first")
    shutil.rmtree(dist / "prices", ignore_errors=True)
    for page in pages:
        path = dist / page.path / "index.html"
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(render(page))
    # Cloudflare Pages uses the nearest 404.html, so a dropped price page is a real 404
    # while every other unknown path still opens the app (no 404.html at the root).
    (dist / "prices" / "404.html").write_text(NOT_FOUND)
    (dist / "sitemap.xml").write_text(sitemap(pages))
    print(f"pages: {len(pages)} price pages + sitemap.xml in {dist}")
    return len(pages)
