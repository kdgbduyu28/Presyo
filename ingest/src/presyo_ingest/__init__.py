"""presyo-ingest: fetch PH government price reports and build the app's data.

    presyo-ingest geo            rebuild data/areas.json (rarely needed)
    presyo-ingest psa|da|doe     fetch new reports for one source
    presyo-ingest lpg            DOE household LPG reports
    presyo-ingest adjust         DOE weekly fuel price adjustment notices
    presyo-ingest power          DOE residential electricity rates (Google Sheet)
    presyo-ingest dti            DTI suggested retail prices (grocery SRP bulletin)
    presyo-ingest meralco        Meralco residential bills at typical kWh levels (monthly)
    presyo-ingest forex          BSP reference exchange rates (daily + history backfill)
    presyo-ingest gadgets        phones, tablets, Macs, consoles... at PH stores (+ Apple abroad)
    presyo-ingest medicine       DOH Drug Price Reference Index + maximum retail prices
    presyo-ingest shops          fuel stations and LPG shops from OpenStreetMap (monthly)
    presyo-ingest markets        geocode DA markets missing coordinates
    presyo-ingest all            everything above + build
    presyo-ingest build          write app/public/data from data/
    presyo-ingest pages <dist>   write the static price pages + sitemap into a web build
    presyo-ingest health         warn about sources with no new document for too long
    (add --force to re-parse documents already on disk)
"""

import sys


def main() -> None:
    from . import build, geo, health
    from .sources import da, doe, dpri, dti, forex, gadgets, lpg, meralco, osm, power, psa

    cmd = sys.argv[1] if len(sys.argv) > 1 else "all"
    force = "--force" in sys.argv
    if cmd == "geo":
        geo.save(geo.build())
    elif cmd == "psa":
        psa.ingest(geo.Gazetteer(), force=force)
    elif cmd == "da":
        da.ingest(force=force)
    elif cmd == "doe":
        doe.ingest(geo.Gazetteer(), force=force)
    elif cmd == "lpg":
        lpg.ingest(geo.Gazetteer(), force=force)
    elif cmd == "adjust":
        doe.ingest_adjustments(force=force)
    elif cmd == "power":
        power.ingest(force=force)
    elif cmd == "dti":
        dti.ingest(force=force)
    elif cmd == "meralco":
        meralco.ingest(force=force)
    elif cmd == "forex":
        forex.ingest(force=force)
    elif cmd == "gadgets":
        gadgets.ingest(force=force)
    elif cmd == "medicine":
        dpri.ingest(force=force)
    elif cmd == "shops":
        osm.ingest(geo.Gazetteer(), force=force)
    elif cmd == "markets":
        da.geocode_markets(geo.Gazetteer())
    elif cmd == "build":
        build.build()
    elif cmd == "pages":
        from pathlib import Path

        from . import pages
        from .paths import APP_DATA

        if len(sys.argv) < 3:
            print(__doc__)
            sys.exit(2)
        pages.write(APP_DATA, Path(sys.argv[2]))
    elif cmd == "health":
        i = sys.argv.index("--report") + 1 if "--report" in sys.argv else 0
        if i and i >= len(sys.argv):
            print("usage: presyo-ingest health [--report <file>]")
            sys.exit(2)
        health.check(report_to=Path(sys.argv[i]) if i else None)
    elif cmd == "all":
        # One government site being down must not block the others (or the
        # build): run every source, report failures, and still build.
        import traceback

        gz = geo.Gazetteer()
        steps = [
            ("psa", lambda: psa.ingest(gz, force=force)),
            ("da", lambda: da.ingest(force=force)),
            ("markets", lambda: da.geocode_markets(gz)),
            ("doe", lambda: doe.ingest(gz, force=force)),
            ("lpg", lambda: lpg.ingest(gz, force=force)),
            ("adjust", lambda: doe.ingest_adjustments(force=force)),
            ("power", lambda: power.ingest(force=force)),
            ("dti", lambda: dti.ingest(force=force)),
            ("meralco", lambda: meralco.ingest(force=force)),
            ("forex", lambda: forex.ingest(force=force)),
            ("gadgets", lambda: gadgets.ingest(force=force)),
            ("medicine", lambda: dpri.ingest(force=force)),
            ("shops", lambda: osm.ingest(gz, force=False)),
        ]
        failed = []
        for name, step in steps:
            try:
                step()
            except Exception as e:
                failed.append(name)
                traceback.print_exc()
                # GitHub Actions annotation; harmless in a terminal
                print(f"::warning title=presyo-ingest {name} failed::{e!r}")
        build.build()
        if failed:
            print(f"presyo-ingest: finished with failures in {', '.join(failed)}")
    else:
        print(__doc__)
        sys.exit(2)
