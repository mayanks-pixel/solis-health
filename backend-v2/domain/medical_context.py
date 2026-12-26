"""Sprint E — Adaptive medical context engine.

Single deterministic function that derives:

  * `tags`            — pill-style chips the UI surfaces above the Today /
                        Solis chat input.  Only emitted when an intervention
                        is actually present (preserves minimalist UI).
  * `atmospheric_mode`— whether the cyclic calendar workspace is
                        anatomically meaningful for this user.  Hysterectomy,
                        oophorectomy, and chemotherapy history force `True`;
                        tubal-ligation-only keeps `False` because ovarian
                        function (and therefore cycle phases) is retained.
  * `default_tab`     — the tab the app should land the user on after the
                        splash → "today" for cyclic, "insights" for
                        atmospheric users.
  * `longevity_register` — whether the Solis voice/text persona should run
                           through `apply_longevity_filter`.

The output is stable + side-effect-free so it's safe to call in both REST
and WS code paths.
"""
from __future__ import annotations

from typing import Any, Dict, List, Literal


Severity = Literal["info", "structural", "pharma", "context"]

# Tag catalog.  `id` is the stable identifier the frontend pins on; `label`
# is the human-readable chip text; `suppresses_cycle` controls whether the
# cyclic UI should be hidden when this tag is active.
TAG_CATALOG: Dict[str, Dict[str, Any]] = {
    # Structural — anatomical state changes the routing layer respects.
    "hysterectomy": {
        "label": "Hysterectomy",
        "severity": "structural",
        "suppresses_cycle": True,
    },
    "oophorectomy": {
        "label": "Oophorectomy",
        "severity": "structural",
        "suppresses_cycle": True,
    },
    "tubal_ligation": {
        "label": "Tubal ligation",
        "severity": "structural",
        "suppresses_cycle": False,   # ovaries retained → cycle still tracked
    },
    "chemotherapy_history": {
        "label": "Chemotherapy history",
        "severity": "structural",
        "suppresses_cycle": True,
    },
    # Conditions — surface for context but do not auto-route.
    "endometriosis": {"label": "Endometriosis", "severity": "context", "suppresses_cycle": False},
    "adenomyosis": {"label": "Adenomyosis", "severity": "context", "suppresses_cycle": False},
    "pcos": {"label": "PCOS", "severity": "context", "suppresses_cycle": False},
    "pmdd": {"label": "PMDD", "severity": "context", "suppresses_cycle": False},
    "fibroids": {"label": "Fibroids", "severity": "context", "suppresses_cycle": False},
    "thyroid_dysfunction": {"label": "Thyroid", "severity": "context", "suppresses_cycle": False},
    "poi": {"label": "POI", "severity": "context", "suppresses_cycle": False},
    "hypothalamic_amenorrhea": {"label": "HA", "severity": "context", "suppresses_cycle": True},
    # Pharma — surface so the safety filter's behaviour is visible.
    "anticoagulants": {"label": "Anticoagulant", "severity": "pharma", "suppresses_cycle": False},
    "hrt_active": {"label": "HRT", "severity": "pharma", "suppresses_cycle": False},
    "thyroid_medication": {"label": "Thyroid Rx", "severity": "pharma", "suppresses_cycle": False},
}


def _coerce(value: Any) -> Dict[str, Any]:
    """Accept either a dict-shaped profile or a pydantic model."""
    if value is None:
        return {}
    if isinstance(value, dict):
        return value
    if hasattr(value, "model_dump"):
        return value.model_dump()  # type: ignore[no-any-return]
    return {}


def compute_medical_context(profile: Any) -> Dict[str, Any]:
    """Pure helper — derives `medical_context_tags`, routing flags, persona.

    The returned dict is JSON-serialisable and stable across calls for the
    same input.
    """
    prof = _coerce(profile)
    pathology = _coerce(prof.get("pathology", {}))
    pharma = _coerce(prof.get("pharma", {}))

    raw_keys: List[str] = []
    for k, v in pathology.items():
        if isinstance(v, bool) and v and k in TAG_CATALOG:
            raw_keys.append(k)
    if pharma.get("anticoagulants"):
        raw_keys.append("anticoagulants")
    if pharma.get("thyroid_medication"):
        raw_keys.append("thyroid_medication")
    hrt = pharma.get("hrt")
    if isinstance(hrt, str) and hrt not in ("", "none"):
        raw_keys.append("hrt_active")

    # Build the tag list (stable order: structural → context → pharma).
    severity_order = {"structural": 0, "context": 1, "pharma": 2, "info": 3}
    tags: List[Dict[str, Any]] = []
    seen = set()
    for key in raw_keys:
        if key in seen:
            continue
        meta = TAG_CATALOG.get(key)
        if not meta:
            continue
        seen.add(key)
        tags.append({"id": key, **meta})
    tags.sort(key=lambda t: (severity_order.get(t.get("severity", "info"), 9), t["id"]))

    # Routing decision.
    structural_suppressors = {k for k, m in TAG_CATALOG.items() if m["suppresses_cycle"]}
    transitional_flag = bool(prof.get("transitional_mode"))
    longevity_flag = bool(prof.get("longevity_mode"))
    has_structural_suppressor = any(t["id"] in structural_suppressors for t in tags)
    atmospheric_mode = bool(transitional_flag or longevity_flag or has_structural_suppressor)

    # Where to land the user.
    default_tab = "insights" if atmospheric_mode else "today"

    # Reason string for analytics / dev tools.
    reason_parts: List[str] = []
    if transitional_flag:
        reason_parts.append("transitional_mode")
    if longevity_flag:
        reason_parts.append("longevity_mode")
    if has_structural_suppressor:
        reason_parts.append("structural_suppressor")
    reason = ",".join(reason_parts) or "cyclic"

    # Persona / Vault filtering hints.
    vault_filter = "atmospheric" if atmospheric_mode else "cyclic"

    return {
        "tags": tags,
        "atmospheric_mode": atmospheric_mode,
        "default_tab": default_tab,
        "longevity_register": atmospheric_mode,
        "vault_filter": vault_filter,
        "reason": reason,
    }
