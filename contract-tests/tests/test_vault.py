"""Vault contract: every article, protocol and authority card, byte-for-byte
(via content hashes), plus search, tag clusters and tier gating.

If the rewrite changes ANY Vault text, ordering, field or access rule, one of
these fails and the diff shows exactly which record moved.
"""
from __future__ import annotations

import pytest

from harness import check_golden, sha

FIND_QUERIES = ["Sebi", "Dr. Sebi", "Stacy Sims", "stacy sims", "Jolene", "Brighten", "Dr. Nobody Atall", ""]
TOPIC_KWS = ["insulin,pcos", "sleep", "cortisol,stress", "gut", "thyroid", "endometriosis,pain",
             "menopause,bone", "fertility", "hot flashes", "zzzz-no-match"]
SEARCH_QS = ["pcos", "sleep", "gut", "fertility", "problems with my eggs", "hot flashes", "Sims", "zzzz"]


@pytest.fixture(scope="module")
def resonance(api):
    uid = api.new_user()
    api.set_tier(uid, "resonance")
    return uid


@pytest.fixture(scope="module")
def companion(api):
    uid = api.new_user()
    api.set_tier(uid, "companion")
    return uid


@pytest.fixture(scope="module")
def registry(api, resonance):
    r = api.authorities(resonance)
    assert r["status"] == 200
    return r["data"]["items"]


def test_vault_meta(api):
    check_golden("vault_meta", {
        "count": api.vault_count(),
        "summary": api.authorities_summary(),
        "tags": api.authorities_tags(),
    })


def test_articles_list_and_every_article(api):
    lst = api.vault_articles()
    assert lst["status"] == 200
    data = lst["data"]
    rows = []
    for a in data["articles"]:
        detail = api.vault_article(a["id"])
        assert detail["status"] == 200, a["id"]
        assert detail["data"] == a, f"detail != list entry for {a['id']}"
        rows.append({
            "id": a["id"], "category": a["category"], "title": a["title"], "tags": a.get("tags"),
            "vault_verified": a.get("vault_verified"), "profile": a.get("profile"),
            "summary_sha": sha(a.get("summary")), "body_sha": sha(a.get("body")), "sha": sha(a),
        })
    check_golden("vault_articles", {"version": data.get("version"), "categories": data["categories"], "articles": rows})
    assert api.vault_article("does-not-exist")["status"] == 404


def test_protocols(api):
    lst = api.vault_protocols()
    assert lst["status"] == 200
    details = {p["id"]: api.vault_protocol(p["id"]) for p in lst["data"]["protocols"]}
    check_golden("vault_protocols", {"list": lst, "details": details, "missing": api.vault_protocol("nope")["status"]})


def test_authority_registry_full(api, resonance, registry):
    rows = [{"name": a["name"], "category": a["category"], "block": a["block"], "block_title": a.get("block_title"),
             "pill": a.get("pill"), "sha": sha(a)} for a in registry]
    check_golden("vault_authorities_registry", rows)


def test_every_authority_card(api, resonance, registry):
    cards = {}
    for a in registry:
        c = api.authority_card(a["name"], resonance)
        assert c["status"] == 200, a["name"]
        cards[a["name"]] = sha(c["data"])
    check_golden("vault_authority_cards", cards)
    # Two full cards kept verbatim so a reviewer can read what a card looks like.
    check_golden("vault_authority_card_samples", {
        n: api.authority_card(n, resonance) for n in [registry[0]["name"], registry[-1]["name"]]
    })
    assert api.authority_card("Dr. Nobody Atall", resonance)["status"] == 404


def test_authority_filters_search_and_paging(api, resonance):
    out = {}
    for cat in ("academic", "traditional"):
        r = api.authorities(resonance, category=cat)["data"]
        out[f"category:{cat}"] = [a["name"] for a in r["items"]]
    out["category:bad"] = api.authorities(resonance, category="bogus")["status"]
    summary = api.authorities_summary()["data"]
    for blk in sorted({int(b) for b in (summary.get("by_block") or {}).keys()}):
        out[f"block:{blk}"] = [a["name"] for a in api.authorities(resonance, block=blk)["data"]["items"]]
    for q in SEARCH_QS:
        r = api.authorities(resonance, q=q)["data"]
        out[f"q:{q}"] = {"matched": r["matched"], "names": [a["name"] for a in r["items"]]}
    full = [a["name"] for a in api.authorities(resonance)["data"]["items"]]
    paged, offset = [], 0
    while True:
        page = api.authorities(resonance, limit=60, offset=offset)["data"]
        paged += [a["name"] for a in page["items"]]
        if not page["has_more"]:
            break
        offset += 60
    assert paged == full, "paging must walk the same list in the same order"
    out["bad_limit"] = api.authorities(resonance, limit=0)["status"]
    check_golden("vault_authorities_queries", out)


@pytest.mark.parametrize("tier", ["sanctuary", "companion", "resonance"])
def test_authority_tier_gating(api, tier):
    uid = api.new_user()
    api.set_tier(uid, tier)
    lst = api.authorities(uid)["data"]
    any_name = "Dr. Stacy Sims"
    out = {
        "list": {k: lst[k] for k in ("count", "total", "locked", "accessible", "matched")},
        "visible": [a["name"] for a in lst["items"]],
        "search_locked": {q: {"matched": (r := api.authorities(uid, q=q)["data"])["matched"],
                              "locked_matched": r["locked_matched"],
                              "locked_matches": r["locked_matches"]} for q in SEARCH_QS},
        "card": api.authority_card(any_name, uid),
        "find": {q: api.authority_find(q, uid) for q in FIND_QUERIES},
        "topic": {kw: api.authority_topic(kw, uid) for kw in TOPIC_KWS},
    }
    check_golden(f"vault_tier_{tier}", out)


def test_tag_clusters(api):
    tags = [t["tag"] for t in api.authorities_tags()["data"]["top_shared_tags"]]
    out = {t: [a["name"] for a in api.authorities_by_tag(t)["data"].get("items", [])] for t in tags}
    out["__unknown__"] = api.authorities_by_tag("NoSuchTag")
    check_golden("vault_tag_clusters", out)


@pytest.mark.parametrize("persona", ["baseline", "pcos", "menopause"])
def test_phase_protocols(api, persona):
    from harness import today
    from datetime import timedelta
    uid = api.new_user()
    start = (today() - timedelta(days=9)).isoformat()
    if persona == "pcos":
        api.set_profile(uid, pathology={"pcos": True}, last_period_start=start)
    elif persona == "menopause":
        api.set_profile(uid, life_stage="menopause")
    else:
        api.set_profile(uid, last_period_start=start)
    dtx = api.dtx_protocols(uid)
    details = {p["id"]: api.dtx_protocol(uid, p["id"]) for p in (dtx["data"].get("protocols") or []) if "id" in p}
    check_golden(f"protocols_{persona}", {
        "insights": api.insight_protocols(uid), "dtx": dtx, "dtx_details": details,
    })
