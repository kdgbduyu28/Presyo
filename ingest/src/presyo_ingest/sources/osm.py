"""Fuel stations and LPG shops from OpenStreetMap, for the price map.

One Overpass query, stored in data/shops.json (ODbL, (c) OpenStreetMap
contributors). Places change slowly and Overpass is a shared free service, so
the file is only refreshed when it is older than REFRESH_DAYS.
"""

import json
import re
from collections import Counter
from datetime import date
from math import asin, cos, radians, sin, sqrt

from .. import net
from ..paths import DATA

OVERPASS = "https://overpass-api.de/api/interpreter"
# Overpass answers 406 to the browser-like name net.py uses elsewhere.
HEADERS = {"User-Agent": "price-map-ingest/1.0"}
QUERY = """[out:json][timeout:120];
area["ISO3166-1"="PH"][admin_level=2]->.ph;
(nwr["amenity"="fuel"](area.ph);nwr["shop"="gas"](area.ph););
out center tags;"""

SHOPS = DATA / "shops.json"
REFRESH_DAYS = 30
MAX_LOSS = 0.3

# Name patterns -> the brand as DOE's reports write it (sources/doe.py, sources/lpg.py).
FUEL_BRANDS = [
    (r"\bpetron\b", "Petron"), (r"\bshell\b", "Shell"), (r"\bcaltex\b", "Caltex"),
    (r"\bsea ?oil\b", "Seaoil"), (r"\bflying ?v\b", "Flying V"), (r"\bphoenix\b", "Phoenix"),
    (r"\btotal(energies)?\b", "Total"), (r"\buni ?oil\b", "Unioil"), (r"\bjetti\b", "Jetti"),
    (r"\bptt\b", "Ptt"),
]
LPG_BRANDS = [
    (r"\bgasul\b|\bpetron\b", "Gasul"), (r"\bsolane\b|\bshellane\b", "Solane"), (r"\bfiesta\b", "Fiesta Gas"),
    (r"\bpryce ?gas\b", "Pryce Gas"), (r"\bisland gas\b", "Island Gas"), (r"\bregasco\b", "Regasco"),
    (r"\bphoenix\b|^super lpg$", "Phoenix"), (r"\btown ga[sz]\b", "Town Gas"), (r"\beco.?savers?\b", "Eco-Savers Gas"),
    (r"\bbrent ?gas\b", "Brent Gas"), (r"\bshine ?ga[sz]\b", "Shinegaz"), (r"\bec ?gas\b", "EC Gas"),
    (r"\bsuper ?kalan\b", "Superkalan"),
]
# How the names are written on the map, where that differs from DOE's spelling.
SHOWN = {"Ptt": "PTT", "Seaoil": "SEAOIL"}
# Not a name: what a mapper typed when there was none.
GENERIC = re.compile(r"^(gas(oline)?|fuel|petrol|lpg)?\s*(station|store|shop|dealer)?$", re.I)


def brand_of(label: str, kind: str) -> str:
    """DOE's brand for a place, "Independent" (fuel) or "*" (LPG: the area's
    price) for any other named one, "" when nothing says what it is."""
    if GENERIC.match(label.strip()):
        return ""
    for pattern, brand in FUEL_BRANDS if kind == "fuel" else LPG_BRANDS:
        if re.search(pattern, label, re.I):
            return brand
    return "Independent" if kind == "fuel" else "*"


def km(a_lat: float, a_lng: float, b_lat: float, b_lng: float) -> float:
    d_lat, d_lng = radians(b_lat - a_lat), radians(b_lng - a_lng)
    h = sin(d_lat / 2) ** 2 + cos(radians(a_lat)) * cos(radians(b_lat)) * sin(d_lng / 2) ** 2
    return 2 * 6371 * asin(sqrt(h))


def _fold(s: str) -> str:
    return re.sub(r"[^a-z0-9]", "", s.lower())


def parse(elements: list[dict], kind: str) -> list[dict]:
    """[{id, name, brand, lat, lng, street?}] for one kind of place ("fuel" or "lpg")."""
    out = []
    for e in elements:
        tags = e.get("tags", {})
        if (tags.get("amenity") == "fuel") != (kind == "fuel"):
            continue
        if tags.get("access") in ("private", "no") or "yes" in (tags.get("disused"), tags.get("abandoned")):
            continue
        at = e.get("center", e)
        if "lat" not in at:
            continue
        # "Petron" in the brand tag beats "JLM Fuel Center" in the name; either will do.
        labels = [tags[k].strip() for k in ("brand", "name", "operator") if tags.get(k)]
        known = ["Independent", "*", ""]
        brands = [brand_of(x, kind) for x in labels]
        best = next((i for i, b in enumerate(brands) if b not in known), None)
        if best is None:
            best = next((i for i, b in enumerate(brands) if b), None)
        brand = brands[best] if best is not None else ""
        name = "" if best is None else SHOWN.get(brand, brand) if brand not in known else labels[best]
        out.append({"id": e["type"][0] + str(e["id"]), "name": name, "brand": brand,
                    "lat": round(at["lat"], 5), "lng": round(at["lon"], 5),
                    **({"street": tags["addr:street"].strip()} if tags.get("addr:street") else {})})
    # "Clean Fuel" and "Cleanfuel" are one brand: use the spelling most mappers chose.
    spellings: dict[str, Counter] = {}
    for s in out:
        spellings.setdefault(_fold(s["name"]), Counter())[s["name"]] += 1
    for s in out:
        s["name"] = spellings[_fold(s["name"])].most_common(1)[0][0]
    return _unique(out)


def _unique(shops: list[dict], metres: int = 40) -> list[dict]:
    """A station drawn both as a point and as an outline is one station."""
    near: dict[tuple[int, int], list[dict]] = {}
    out = []
    for s in sorted(shops, key=lambda s: ("street" not in s, s["id"])):
        cx, cy = int(s["lat"] * 1000), int(s["lng"] * 1000)
        around = (o for dx in (-1, 0, 1) for dy in (-1, 0, 1) for o in near.get((cx + dx, cy + dy), []))
        if any((o["name"] == s["name"] or not s["name"]) and km(o["lat"], o["lng"], s["lat"], s["lng"]) * 1000 < metres
               for o in around):
            continue
        near.setdefault((cx, cy), []).append(s)
        out.append(s)
    return sorted(out, key=lambda s: s["id"])


def check_loss(old: list, new: list, kind: str) -> None:
    """Overpass can answer with part of the data; never let that replace the full list."""
    if len(new) < len(old) * (1 - MAX_LOSS):
        raise RuntimeError(f"osm: only {len(new)} {kind} places, had {len(old)}; keeping the old list")


def save(shops: dict) -> None:
    """One place per line, so a refresh shows as a readable diff."""
    def lines(rows: list[dict]) -> str:
        return ",\n".join(json.dumps(r, ensure_ascii=False) for r in rows)

    SHOPS.write_text(f'{{"checked": "{shops["checked"]}",\n"fuel": [\n{lines(shops["fuel"])}\n],\n'
                     f'"lpg": [\n{lines(shops["lpg"])}\n]}}\n')


def ingest(gz, force: bool = False) -> None:
    from ..geo import Boundaries

    old = json.loads(SHOPS.read_text()) if SHOPS.exists() else {"checked": "2000-01-01", "fuel": [], "lpg": []}
    age = (date.today() - date.fromisoformat(old["checked"])).days
    if age < REFRESH_DAYS and not force:
        print(f"osm: list is {age} days old, nothing to do")
        return
    elements = net.request("POST", OVERPASS, data={"data": QUERY}, headers=HEADERS, timeout=150).json()["elements"]
    new = {"checked": date.today().isoformat()}
    where = Boundaries(gz)
    for kind in ("fuel", "lpg"):
        new[kind] = parse(elements, kind)
        check_loss(old[kind], new[kind], kind)
        for s in new[kind]:
            s["city"] = where.city(s["lat"], s["lng"])
    save(new)
    print(f"osm: {len(new['fuel'])} fuel stations, {len(new['lpg'])} LPG shops")
