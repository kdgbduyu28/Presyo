"""Warn when a source stops producing new documents (format change, site move).

Reads the built app/public/data/meta.json and compares each source's latest
period with how often it normally publishes. In GitHub Actions the warnings
show as annotations on the run; locally they print as plain lines. With
`--report <file>` the list is also written as Markdown, which the workflow
keeps in one GitHub issue (scripts/stale-issue.sh). No stale source: no file.
"""

import json
import os
from datetime import date
from pathlib import Path

from .paths import APP_DATA

# Days a source may go without a new document before we warn. Monthly sources
# are dated by the month they cover, which they publish weeks later.
MAX_AGE: dict[str, int] = {
    "da_index": 5,            # daily on working days
    "da_market": 5,
    "psa": 100,               # monthly, about two months behind
    "doe_ncr": 14,            # weekly
    "doe_south_luzon": 14,
    "doe_visayas": 14,
    "doe_mindanao": 14,
    "doe_north_luzon": 90,    # scanned PDFs: often unreadable
    "doe_lpg": 60,            # monthly
    "doe_power": 75,
    "meralco_bills": 45,
    "dti_srp": 240,           # when DTI updates
    "bsp_forex": 6,           # trading days
    "gadgets": 3,             # checked twice a day, stored on change
    "doh_dpri": 400,          # yearly-ish
    "osm_shops": 60,          # refreshed monthly
    "water_table": 120,       # hand-checked each quarter
    "fares_table": 120,
    "rail_table": 120,
    "utilities_table": 45,    # hand-checked each month
}


# Tables typed in by hand: nothing fetches these, someone has to look.
BY_HAND = {
    "water_table": "data/static/water.json",
    "fares_table": "data/static/fares.json",
    "rail_table": "data/static/rail.json",
    "utilities_table": "data/static/utilities.json",
}


def _as_date(period: str) -> date:
    """"2026-10-05" or "2026-10" (start of month)."""
    return date.fromisoformat(period if len(period) == 10 else f"{period[:7]}-01")


def stale(sources: dict[str, dict], today: date) -> list[tuple[str, str, int, int]]:
    """(source, latest, days old, limit) for every source past its limit."""
    out = []
    for name, info in sorted(sources.items()):
        limit = MAX_AGE.get(name)
        latest = info.get("latest")
        if limit is None or not latest:
            continue
        age = (today - _as_date(latest)).days
        if age > limit:
            out.append((name, latest, age, limit))
    return out


def report(found: list[tuple[str, str, int, int]]) -> str:
    """The stale sources as Markdown, with what to do about each kind."""
    def table(rows: list[tuple[str, str, int, int]], third: str) -> list[str]:
        return [f"| Source | Latest | {third} |", "|---|---|---|", *(
            f"| `{name}` | {latest} | "
            + (f"`{BY_HAND[name]}`" if name in BY_HAND else f"{limit} days") + " |"
            for name, latest, _, limit in rows)]

    fetched = [f for f in found if f[0] not in BY_HAND]
    by_hand = [f for f in found if f[0] in BY_HAND]
    out: list[str] = []
    if fetched:
        out += ["### No new document", "",
                "The site may have moved, changed its format, or simply be late.", "",
                *table(fetched, "Expected within"), ""]
    if by_hand:
        out += ["### Due for a check by hand", "",
                "The steps are under upkeep in ROADMAP.md. Bump `checked` even if nothing changed.",
                "", *table(by_hand, "File"), ""]
    return "\n".join([*out, "This issue is updated and closed by the Update prices workflow.", ""])


def check(today: date | None = None, report_to: Path | None = None) -> int:
    meta = json.loads((APP_DATA / "meta.json").read_text())
    found = stale(meta.get("sources", {}), today or date.today())
    gha = os.environ.get("GITHUB_ACTIONS") == "true"
    for name, latest, age, limit in found:
        msg = f"{name}: latest document is {latest} ({age} days old; expected within {limit})"
        print(f"::warning title=Stale source::{msg}" if gha else f"stale  {msg}")
    if found and report_to:
        report_to.write_text(report(found), encoding="utf-8")
    if not found:
        print("All sources are current.")
    return len(found)
