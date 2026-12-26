"""The Vault: articles, somatic protocols and the authority registry.

Content comes from the unchanged domain modules (vault_*.py). Access rule,
unchanged: articles and protocols are free; authorities follow the plan
(Sanctuary none, Companion the first N, Resonance and Sovereign all). Static
lists carry an ETag, so the phone re-downloads them only when they change.
"""
from __future__ import annotations

import hashlib
import json
from typing import Any, Dict, Optional, Set, Tuple

from fastapi import APIRouter, Depends, Request
from fastapi.responses import JSONResponse, Response

from app.api.deps import optional_account
from app.errors import ApiError
from app.services import accounts

router = APIRouter(prefix="/vault", tags=["vault"])


def _etag_json(request: Request, payload: Any) -> Response:
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":"), default=str).encode()
    tag = '"' + hashlib.sha256(raw).hexdigest()[:32] + '"'
    if request.headers.get("if-none-match") == tag:
        return Response(status_code=304, headers={"ETag": tag})
    return Response(content=raw, media_type="application/json",
                    headers={"ETag": tag, "Cache-Control": "public, max-age=300"})


async def access(acc: Optional[Dict[str, Any]]) -> Tuple[Optional[int], Optional[Set[str]]]:
    """(limit, allowed lower-case names); (None, None) = the whole registry."""
    from subscription import get_tier
    from vault_authorities import all_authorities

    if acc and accounts.is_master(acc["_id"]):
        return None, None
    tier = await accounts.tier_for(acc["_id"]) if acc else "sanctuary"
    limit = (get_tier(tier) or {}).get("vault_authorities_limit")
    if limit is None:
        return None, None
    return limit, {str(a.get("name", "")).strip().lower() for a in all_authorities()[:limit]}


def _locked(name: Optional[str]) -> ApiError:
    return ApiError(402, "upgrade_required",
                    "This authority is part of the Vault registry included with Resonance.", name=name)


def _pill(a):
    from vault_schema import authority_pill, entry_pill
    return entry_pill(a.get("name"), authority_pill(a))


@router.get("/articles")
async def articles(request: Request):
    from vault_authorities import VAULT_AUTHORITIES
    from vault_corpus import ARTICLES, CATEGORIES, VAULT_VERSION
    from vault_schema import article_out

    served = {a.get("category") for a in ARTICLES}
    return _etag_json(request, {
        "version": VAULT_VERSION,
        "categories": [c for c in CATEGORIES if c in served],
        "articles": [article_out(a) for a in ARTICLES],
        "counts": {"professionals": len(VAULT_AUTHORITIES), "foundational": len(ARTICLES)},
    })


@router.get("/articles/{article_id}")
async def article(article_id: str):
    from vault_corpus import by_id
    from vault_schema import article_out

    a = by_id(article_id)
    if not a:
        raise ApiError(404, "not_found", "Article not found")
    return article_out(a)


@router.get("/protocols")
async def protocols(request: Request):
    from vault_protocols import VAULT_PROTOCOLS
    return _etag_json(request, {"protocols": list(VAULT_PROTOCOLS.values())})


@router.get("/protocols/{protocol_id}")
async def protocol(protocol_id: str):
    from vault_protocols import VAULT_PROTOCOLS
    p = VAULT_PROTOCOLS.get(protocol_id)
    if not p:
        raise ApiError(404, "not_found", "Protocol not found")
    return p


@router.get("/tags")
async def tags(request: Request):
    from vault_authorities import BLOCK_TITLES, ingestion_summary
    from vault_topic_tags import tag_summary
    return _etag_json(request, {"tags": tag_summary(),
                                "registry": {"block_titles": BLOCK_TITLES, **ingestion_summary()}})


@router.get("/tags/{tag}")
async def tag_cluster(tag: str):
    from safety_interceptor import sanitize_vault_cards
    from vault_topic_tags import authorities_by_tag
    hits = authorities_by_tag(tag)
    if not hits:
        raise ApiError(404, "not_found", f"No authorities carry tag '{tag}'")
    return {"tag": tag, "count": len(hits), "items": sanitize_vault_cards(hits)}


@router.get("/authorities")
async def authorities(
    category: Optional[str] = None,
    block: Optional[int] = None,
    q: Optional[str] = None,
    name: Optional[str] = None,
    topic: Optional[str] = None,
    limit: Optional[int] = None,
    cursor: Optional[str] = None,
    acc: Optional[Dict[str, Any]] = Depends(optional_account),
):
    """List / search the registry. `name=` returns the single best match by
    name; `topic=a,b` matches keywords across all four fields."""
    from safety_interceptor import sanitize_vault_card, sanitize_vault_cards
    from vault_authorities import (all_authorities, authorities_by_block, authorities_by_category,
                                   authorities_by_topic, find_authority, search_authorities)

    lim, allowed = await access(acc)
    if name is not None:
        if not name.strip():
            raise ApiError(400, "bad_request", "name is required")
        a = find_authority(name)
        if not a:
            raise ApiError(404, "not_found", "Authority not found")
        if lim is not None and str(a.get("name", "")).strip().lower() not in allowed:
            raise _locked(a.get("name"))
        return sanitize_vault_card(a)
    if topic is not None:
        if not topic.strip():
            raise ApiError(400, "bad_request", "topic is required")
        keywords = [k.strip() for k in topic.split(",") if k.strip()]
        hits = authorities_by_topic(keywords)
        total = len(hits)
        if lim is not None:
            hits = [a for a in hits if str(a.get("name", "")).strip().lower() in allowed]
        return {"query": keywords, "count": len(hits), "total": total,
                "locked": max(total - len(hits), 0), "items": sanitize_vault_cards(hits)}

    if category and category not in ("academic", "traditional"):
        raise ApiError(400, "bad_request", "category must be 'academic' or 'traditional'")
    if limit is not None and limit < 1:
        raise ApiError(400, "bad_request", "limit must be >= 1")
    try:
        offset = int(cursor) if cursor else 0
    except ValueError:
        raise ApiError(400, "bad_request", "cursor is invalid")
    if offset < 0:
        raise ApiError(400, "bad_request", "cursor is invalid")
    if limit is not None:
        limit = min(limit, 200)

    items = authorities_by_category(category) if category else (
        authorities_by_block(block) if block is not None else all_authorities())
    total = len(items)
    locked_matches = []
    if lim is not None:
        if q:
            locked_matches = [
                {"name": a.get("name"), "block": a.get("block"), "block_title": a.get("block_title"), "pill": _pill(a)}
                for a in search_authorities([a for a in items if str(a.get("name", "")).strip().lower() not in allowed], q)
            ]
        items = [a for a in items if str(a.get("name", "")).strip().lower() in allowed]
    accessible = len(items)
    if q:
        items = search_authorities(items, q)
    matched = len(items)
    if limit is not None:
        items = items[offset: offset + limit]
    has_more = (offset + len(items)) < matched if limit is not None else False
    return {
        "count": len(items), "total": total, "locked": max(total - accessible, 0),
        "accessible": accessible, "matched": matched, "limit": limit,
        "has_more": has_more, "next_cursor": str(offset + len(items)) if has_more else None,
        "items": sanitize_vault_cards(items),
        "locked_matches": locked_matches[:50], "locked_matched": len(locked_matches),
    }


@router.get("/authorities/{name}")
async def authority_card(name: str, acc: Optional[Dict[str, Any]] = Depends(optional_account)):
    """The verbatim four-field Vault Card."""
    from safety_interceptor import sanitize_vault_card
    from vault_authorities import vault_card

    card = vault_card(name)
    if not card:
        raise ApiError(404, "not_found", "Authority not found")
    lim, allowed = await access(acc)
    if lim is not None and str(card.get("name", name)).strip().lower() not in allowed:
        raise _locked(card.get("name", name))
    return sanitize_vault_card(card)
