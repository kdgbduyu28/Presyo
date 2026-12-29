import pytest

from presyo_ingest.build import _latest_prices, apply_changes, pricing_area
from presyo_ingest.sources.osm import brand_of, check_loss, parse


def node(id, lat=14.5, lng=121.0, amenity="fuel", **tags):
    return {"type": "node", "id": id, "lat": lat, "lon": lng, "tags": {"amenity": amenity, **tags}}


def test_brands_are_named_as_doe_names_them():
    assert brand_of("SEAOIL", "fuel") == brand_of("Sea Oil Pasig", "fuel") == "Seaoil"
    assert brand_of("TotalEnergies", "fuel") == "Total"
    assert brand_of("EcoOil", "fuel") == "Independent"
    assert brand_of("Gas Station", "fuel") == brand_of("", "fuel") == ""
    assert brand_of("Petron Gasul", "lpg") == "Gasul"
    assert brand_of("Shellane", "lpg") == "Solane"
    assert brand_of("Kris LPG Station", "lpg") == "*"


def test_parse_reads_the_brand_before_the_name():
    [s] = parse([node(1, brand="Petron", name="JLM Fuel Center", **{"addr:street": "Pasay Road"})], "fuel")
    assert (s["id"], s["name"], s["brand"], s["street"]) == ("n1", "Petron", "Petron", "Pasay Road")
    [s] = parse([node(1, brand="Local", name="Shell Buendia")], "fuel")
    assert s["name"] == "Shell"
    [s] = parse([node(1)], "fuel")
    assert (s["name"], s["brand"]) == ("", "")


def test_parse_merges_spellings_and_duplicates():
    rows = parse([node(1, name="Cleanfuel"), node(2, name="Cleanfuel", lat=14.6), node(3, name="Clean Fuel", lat=14.7)], "fuel")
    assert {s["name"] for s in rows} == {"Cleanfuel"}
    # drawn as a point and as an outline 20 m apart; another Petron across town stays
    rows = parse([node(1, name="Petron"), node(2, name="Petron", lat=14.50018), node(3, name="Petron", lat=14.52)], "fuel")
    assert [s["id"] for s in rows] == ["n1", "n3"]


def test_parse_leaves_out_closed_and_private():
    assert parse([node(1, access="private"), node(2, disused="yes")], "fuel") == []
    assert parse([node(1, amenity="", shop="gas")], "fuel") == []


def test_a_partial_answer_does_not_replace_the_list():
    check_loss([1] * 100, [1] * 71, "fuel")
    with pytest.raises(RuntimeError):
        check_loss([1] * 100, [1] * 69, "fuel")


CENTRES = {"A": (14.5, 121.0), "B": (14.6, 121.0), "C": (15.5, 121.0)}


def test_a_shop_is_priced_by_its_city_then_the_nearest():
    prices = {"A": {"p": {"fuel_ron91": {"Petron": 60}}}, "B": {"p": {"fuel_ron91": {"Shell": 61}}},
              "C": {"p": {"fuel_ron91": {"Caltex": 62}}}}
    shop = {"city": "A", "lat": 14.5, "lng": 121.0}
    assert pricing_area({**shop, "brand": "Petron"}, prices, CENTRES) == "A"
    assert pricing_area({**shop, "brand": "Shell"}, prices, CENTRES) == "B"
    assert pricing_area({**shop, "brand": "Caltex"}, prices, CENTRES) is None  # 111 km away
    assert pricing_area({**shop, "brand": ""}, prices, CENTRES) is None


def test_only_recent_reports_price_the_map():
    row = {"key": "fuel_ron91", "brand": "Petron", "min": 60, "max": 62}
    reports = {"A": {("2026-12-08", "2026-12-14"): [row], ("2026-12-15", "2026-12-21"): [{**row, "max": 60}]},
               "B": {("2026-10-01", "2026-10-07"): [row]}}
    assert _latest_prices(reports, 35, lambda r: r["key"]) == {
        "A": {"start": "2026-12-15", "end": "2026-12-21", "p": {"fuel_ron91": {"Petron": 60}}}}


def notice(start, end, rows, status="ok"):
    return {"doc": {"period_start": start, "period_end": end, "status": status},
            "rows": [{"key": f"adj_{k}", "brand": b, "price": p} for k, b, p in rows]}


def area(start="2026-12-08", **p):
    return {"A": {"start": start, "end": "2026-12-14", "p": p or {"fuel_ron91": {"Petron": [60, 62], "Ptt": 61.1, "My Gas": 59}}}}


W15 = notice("2026-12-15", "2026-12-21", [("gasoline", "Petron", 1.2), ("gasoline", "PTT", 1), ("gasoline", "Shell", 1.2), ("diesel", "Petron", -2)])


def test_announced_changes_move_an_older_report():
    prices = area()
    apply_changes(prices, [W15], "2026-12-15")
    # a company without its own notice moves by the usual change
    assert prices["A"]["p"]["fuel_ron91"] == {"Petron": [61.2, 63.2], "Ptt": 62.1, "My Gas": 60.2}
    assert (prices["A"]["end"], prices["A"]["to"]) == ("2026-12-14", "2026-12-21")
    prices = area(fuel_diesel_plus={"Petron": 70})
    apply_changes(prices, [W15], "2026-12-20")
    assert prices["A"]["p"]["fuel_diesel_plus"] == {"Petron": 68}


def test_changes_stop_at_a_gap_and_never_run_ahead():
    later = notice("2026-12-29", "2027-01-04", [("gasoline", "Petron", 5)])
    for notices, today in (([W15], "2026-12-14"), ([later], "2026-12-30"), ([{**W15, "doc": {**W15["doc"], "status": "suspect"}}], "2026-12-20"),
                           ([notice("2026-12-15", "2026-12-21", [("diesel", "Petron", 1)])], "2026-12-20")):
        prices = area()
        apply_changes(prices, notices, today)
        assert prices == area()
    prices = area()
    apply_changes(prices, [W15, later], "2026-12-30")
    assert prices["A"]["to"] == "2026-12-21"
