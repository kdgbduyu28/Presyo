import json
import re
import xml.etree.ElementTree as ET
from html.parser import HTMLParser

import pytest

from presyo_ingest import pages
from presyo_ingest.pages import food_groups, moved, peso, script_json, sitemap, table, web_url, when

EVIL = '</script><img src=x onerror="alert(1)"> & Co'
DAYS = [f"2026-09-{d:02d}" for d in range(1, 31)]


class Strict(HTMLParser):
    """Collects what the tests look at and fails on unbalanced tags."""
    VOID = {"meta", "link", "br", "img"}

    def __init__(self, html: str):
        super().__init__()
        self.open, self.tags, self.ld, self.links = [], [], "", []
        self.feed(html)
        assert self.open == []

    def handle_starttag(self, tag, attrs):
        self.tags.append(tag)
        if tag == "a":
            self.links.append(dict(attrs)["href"])
        if tag not in self.VOID:
            self.open.append(tag)

    def handle_endtag(self, tag):
        assert self.open.pop() == tag

    def handle_data(self, data):
        if self.open[-1:] == ["script"]:
            self.ld += data


def put(root, rel, obj):
    path = root / rel
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj))


@pytest.fixture
def data(tmp_path):
    root = tmp_path / "data"
    rice = {"cat": "rice", "item": "Well Milled Rice", "unit": "kg", "key": "rice_well_milled"}
    put(root, "places.json", {
        "cols": ["code", "name", "province", "region", "lat", "lng", "flags"],
        "rows": [["137404000", "Quezon City", None, "130000000", 14.6, 121.0, 1],
                 ["072217000", "City of Cebu", "072200000", "070000000", 10.3, 123.9, 1]],
        "names": {"130000000": "NCR", "070000000": "Central Visayas", "072200000": "Cebu"}, "psa": []})
    put(root, "markets.json", [{"id": "agora", "name": "Agora <Market>"}])
    put(root, "da/index-rice.json", {"periods": DAYS, "items": [
        {**rice, "origin": "local", "s": [48.0] * 29 + [50.0]},
        {**rice, "origin": "imported", "s": [47.0] * 30},
        {"cat": "rice", "item": EVIL, "unit": "kg", "s": [60.0] * 30},
        {"cat": "rice", "item": "sTypo Rice", "unit": "kg", "s": [None] * 29 + [1.0]},
        {"cat": "rice", "item": "Old Rice", "unit": "kg", "s": [40.0] * 12 + [None] * 18}]})
    put(root, "da/latest.json", {"date": "2026-09-30", "items": [{**rice, "origin": "local", "m": {"agora": 49.0}}]})
    put(root, "psa/072200000.json", {"periods": ["2026-08"], "items": [{**rice, "item": "Rice, Well-milled", "s": [51.5]}]})
    week = {"start": "2026-09-22", "end": "2026-09-28"}
    put(root, "fuel/137404000.json", {"weeks": [{**week, "rows": [
        {"key": "fuel_diesel", "p": 87.4}, {"key": "fuel_diesel", "brand": "Shell", "p": [89.4, 90.3]}]}]})
    put(root, "fuel/072217000.json", {"weeks": [{**week, "rows": [{"key": "fuel_diesel", "brand": "Petron", "p": 85.0}]}]})
    put(root, "fuel/adjust.json", {"weeks": [{**week, "products": {"diesel": {"median": -1.3}}}]})
    put(root, "lpg/137404000.json", {"months": [
        {"start": "2026-09-01", "end": "2026-09-30", "rows": [{"brand": "Gasul", "p": 1291.0}]}]})
    put(root, "power/130000000.json", {"periods": ["2026-08", "2026-09"],
                                       "utilities": [{"id": "MERALCO", "type": "PIOU", "s": [14.0, 15.0]}]})
    put(root, "power/utilities.json", {"checked": "2026-09-20", "utilities": []})  # not a region: no page
    put(root, "grocery/srp.json", {"effective": "2026-05-11", "url": "", "sections": [
        {"name": "Sardines", "items": [{"item": "Saba", "size": "155g", "srp": 21.5}]}]})
    model = {"cat": "phones", "make": "Apple", "specs": ["128GB"], "stores": 2}
    put(root, "gadgets/index.json", {
        "stores": [{"id": "a", "name": "Store A", "url": "https://a.example", "checked": "2026-09-30"},
                   {"id": "b", "name": "Store B", "url": "https://b.example", "checked": "2026-09-30"}],
        "end": "2026-09-30", "categories": [{"id": "phones", "label": "Phones", "count": 2}],
        "models": [{**model, "key": "phone-x", "name": "Phone X", "from": 100.0},
                   {**model, "key": "phone-y", "name": "Phone Y", "from": 90.0}]})
    a = {"store": "a", "price": 100.0, "stock": True, "url": "https://a.example/x",
         "h": [["2026-09-01", 120.0], ["2026-09-10", 100.0]]}
    b = {"store": "b", "price": 80.0, "stock": False, "url": "javascript:alert(1)", "h": [["2026-09-01", 80.0]]}
    put(root, "gadgets/phone-x.json", {"variants": [{"spec": "128GB", "offers": [a, b]}]})
    put(root, "gadgets/phone-y.json", {"variants": [{"spec": "128GB", "offers": [a]}]})
    return root


@pytest.fixture
def site(data, tmp_path):
    dist = tmp_path / "dist"
    dist.mkdir()
    (dist / "index.html").write_text("the app")
    pages.write(data, dist)
    return dist


def graph(html: str) -> list[dict]:
    return json.loads(Strict(html).ld)["@graph"]


def test_formatting():
    assert when("2026-10-05") == "October 5, 2026"
    assert when("2026-09") == "September 2026"
    assert peso(1234.5) == "₱1,234.50"
    assert peso([10, 12]) == "₱10.00–₱12.00"
    assert peso(None) == "—"
    assert moved(102.0, 100.0) == "up ₱2.00 (2.0%)"
    assert moved(98.0, 100.0) == "down ₱2.00 (2.0%)"
    assert moved(100.0, None) == "—"


def test_escaping():
    out = table(EVIL, [EVIL], [[EVIL, EVIL]])
    assert "<img" not in out and "</script>" not in out
    assert "&amp; Co" in out
    raw = script_json({"name": EVIL + "\u2028<!--"})
    assert not re.search("[<>&\u2028]", raw)
    assert json.loads(raw)["name"] == EVIL + "\u2028<!--"
    assert web_url("https://a.example/x") and web_url("javascript:alert(1)") is None and web_url(None) is None


def test_food_groups_merge_variants_and_skip_stale_or_one_off_items(data):
    groups = food_groups(json.loads((data / "da/index-rice.json").read_text()))
    assert {name: len(items) for _, name, items in groups} == {"Well Milled Rice": 2, EVIL: 1}
    assert "rice-well-milled" in [slug for slug, _, _ in groups]


def test_every_page_is_complete_and_unique(site):
    files = sorted(site.glob("prices/**/index.html"))
    # hub, rice + 2, fuel + 1, lpg, electricity + 1, grocery, gadgets + 1
    assert len(files) == 12
    titles, descriptions = set(), set()
    for f in files:
        html = f.read_text()
        doc = Strict(html)
        url = f"https://presyo.pages.dev/{f.parent.relative_to(site).as_posix()}/"
        assert f'<link rel="canonical" href="{url}">' in html
        assert f'<meta property="og:url" content="{url}">' in html
        assert doc.tags.count("h1") == 1 and doc.tags.count("script") == 1 and "img" not in doc.tags
        titles.add(re.search("<title>(.*?)</title>", html)[1])
        descriptions.add(re.search('<meta name="description" content="(.*?)">', html)[1])
        for href in doc.links:  # internal links all lead somewhere
            if href.startswith("/prices/"):
                assert (site / href.strip("/") / "index.html").exists(), href
            else:
                assert href == "/" or href.startswith(("/?tab=", "https://")), href
    assert len(titles) == len(descriptions) == len(files)


def test_government_prices_are_datasets_not_products(site):
    html = (site / "prices/rice/rice-well-milled/index.html").read_text()
    assert "₱50.00" in html and "Agora &lt;Market&gt;" in html and "₱51.50" in html
    types = [n["@type"] for n in graph(html)]
    assert types == ["BreadcrumbList", "Dataset"]
    assert graph(html)[1]["dateModified"] == "2026-09-30"
    for f in site.glob("prices/**/index.html"):
        if "gadgets" not in f.parts:
            assert not {"Product", "Offer"} & set(re.findall(r'"@type":"(\w+)"', f.read_text())), f


def test_fuel_page_uses_metro_manila_and_lists_other_cities(site):
    html = (site / "prices/fuel/diesel/index.html").read_text()
    assert "₱87.40–₱90.30 per liter in Metro Manila" in html
    assert "Cebu City, Cebu" in html and "rollback of ₱1.30" in html


def test_gadget_offers_name_the_store_that_sells(site):
    html = (site / "prices/gadgets/phone-x/index.html").read_text()
    product = graph(html)[1]
    offers = product["offers"]
    assert offers["lowPrice"] == 100.0  # the cheaper one is out of stock
    assert [o["seller"]["name"] for o in offers["offers"]] == ["Store A"]
    assert "aggregateRating" not in product and "review" not in product
    assert "javascript:" not in html
    # one offer is too thin for a page, but the model is still listed
    assert not (site / "prices/gadgets/phone-y").exists()
    assert "Phone Y" in (site / "prices/gadgets/index.html").read_text()


def test_sitemap_lists_every_page_with_its_data_date(site):
    ns = {"s": "http://www.sitemaps.org/schemas/sitemap/0.9"}
    urls = {u.find("s:loc", ns).text: u.find("s:lastmod", ns).text
            for u in ET.fromstring((site / "sitemap.xml").read_text()).findall("s:url", ns)}
    assert len(urls) == 13  # the 12 pages and the app
    assert urls["https://presyo.pages.dev/prices/rice/rice-well-milled/"] == "2026-09-30"
    assert urls["https://presyo.pages.dev/prices/electricity/meralco/"] == "2026-09-01"
    assert urls["https://presyo.pages.dev/prices/gadgets/phone-x/"] == "2026-09-10"  # last change, not last check
    assert "&amp;" in sitemap([pages.Page("a&b/", "", "", "", "", "", "", "2026-09")])


def test_app_and_spa_fallback_are_left_alone(site):
    assert (site / "index.html").read_text() == "the app"
    assert not (site / "404.html").exists()  # one at the root would turn the fallback off
    assert 'content="noindex"' in (site / "prices/404.html").read_text()


def test_one_broken_file_only_costs_its_section(data, tmp_path, capsys):
    (data / "grocery/srp.json").write_text("{not json")
    pages.write(data, tmp_path / "dist")
    assert (tmp_path / "dist/prices/fuel/index.html").exists()
    assert not (tmp_path / "dist/prices/grocery-srp").exists()
    assert "::warning" in capsys.readouterr().out


def test_no_data_fails_the_build(tmp_path):
    with pytest.raises(SystemExit):
        pages.write(tmp_path / "nothing", tmp_path / "dist")
