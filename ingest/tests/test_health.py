import json
import sys
from datetime import date
from pathlib import Path

from presyo_ingest import health, main
from presyo_ingest.health import BY_HAND, MAX_AGE, report, stale


def test_stale_flags_only_sources_past_their_limit():
    today = date(2026, 11, 6)
    sources = {
        "da_index": {"latest": "2026-11-05"},       # 1 day: fine
        "doe_ncr": {"latest": "2026-10-13"},        # 24 days > 14
        "psa": {"latest": "2026-09"},               # from Sep 1: 66 days, fine
        "doe_power": {"latest": "2026-07"},         # from Jul 1: 128 days > 75
        "unknown_source": {"latest": "2020-01-01"}, # no limit: ignored
        "gadgets": {},                              # no date: ignored
    }
    assert stale(sources, today) == [
        ("doe_ncr", "2026-10-13", 24, 14),
        ("doe_power", "2026-07", 128, 75),
    ]


def test_report_separates_hand_kept_tables():
    text = report([("doe_ncr", "2026-10-13", 24, 14), ("rail_table", "2026-06-01", 158, 120)])
    fetched, by_hand = text.split("### Due for a check by hand")
    assert "| `doe_ncr` | 2026-10-13 | 14 days |" in fetched and "rail_table" not in fetched
    assert "| `rail_table` | 2026-06-01 | `data/static/rail.json` |" in by_hand


def test_report_is_the_same_on_the_next_day():
    # The issue is only edited when its text changes, so ages are left out.
    day = [("doe_ncr", "2026-10-13", age, 14) for age in (24, 25)]
    assert report(day[:1]) == report(day[1:])


def test_hand_kept_files_exist():
    root = Path(__file__).parents[2]
    assert set(BY_HAND) <= set(MAX_AGE)
    assert all((root / path).is_file() for path in BY_HAND.values())


def test_the_command_writes_a_report_only_when_something_is_stale(tmp_path, monkeypatch):
    monkeypatch.setattr(health, "APP_DATA", tmp_path)
    out = tmp_path / "stale.md"
    monkeypatch.setattr(sys, "argv", ["presyo-ingest", "health", "--report", str(out)])
    meta = tmp_path / "meta.json"
    meta.write_text(json.dumps({"sources": {"psa": {"latest": date.today().isoformat()}}}))
    main()
    assert not out.exists()
    meta.write_text(json.dumps({"sources": {"psa": {"latest": "2020-01"}}}))
    main()
    assert "`psa`" in out.read_text()
