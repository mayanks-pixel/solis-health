"""Full-history health baseline for Solis (paid tiers).

Turns every stored biometric row (as far back as the user's Apple Health /
Health Connect history was imported -- no date cutoff) plus every logged
period day into one compact snapshot: span, per-year means, all-time vs
last-30-day baseline, per-phase means and cycle-length history.
"""
from __future__ import annotations

from datetime import date
from statistics import mean, pstdev
from typing import Any, Dict, Iterable, List, Optional

METRICS = [
    ("hrv", "HRV", "ms"),
    ("rhr", "RHR", "bpm"),
    ("resp_rate", "Sleep resp. rate", "br/min"),
    ("sleep_total", "Sleep", "h"),
    ("bbt", "BBT", "°C"),
]
_FLOW_DAYS = {"light", "medium", "heavy", "spotting"}


def _d(s: str) -> Optional[date]:
    try:
        return date.fromisoformat(str(s)[:10])
    except ValueError:
        return None


def _avg(vals: List[float], nd: int = 1) -> Optional[float]:
    return round(mean(vals), nd) if vals else None


def period_starts(flow_dates: Iterable[str]) -> List[date]:
    """First day of each bleed: a flow day with no flow in the prior 10 days."""
    days = sorted({d for d in (_d(x) for x in flow_dates) if d})
    starts: List[date] = []
    prev: Optional[date] = None
    for d in days:
        if prev is None or (d - prev).days > 10:
            starts.append(d)
        prev = d
    return starts


def _phase(day_of_cycle: int) -> str:
    if day_of_cycle <= 5:
        return "menstrual"
    if day_of_cycle <= 13:
        return "follicular"
    if day_of_cycle <= 16:
        return "ovulatory"
    return "luteal"


def build_history_snapshot(rows: List[Dict[str, Any]], flow_dates: Iterable[str]) -> str:
    rows = [r for r in rows if _d(r.get("date", ""))]
    if not rows:
        return ""
    rows.sort(key=lambda r: r["date"])
    first, last = _d(rows[0]["date"]), _d(rows[-1]["date"])
    span_days = (last - first).days + 1
    starts = period_starts(flow_dates)

    def vals(rs, f):
        return [float(r[f]) for r in rs if isinstance(r.get(f), (int, float)) and r[f] > 0]

    out = [
        "\n\nFULL HEALTH HISTORY SNAPSHOT (every imported Apple Health / Health "
        "Connect day -- no date cutoff; use these exact numbers, never invent):",
        f"- span: {first} → {last} ({span_days} days ≈ {span_days / 365.25:.1f} years, "
        f"{len(rows)} days with readings, {len(starts)} logged period starts)",
    ]
    # All-time vs recent baseline
    recent = [r for r in rows if (last - _d(r["date"])).days < 30]
    base = []
    for f, label, unit in METRICS:
        a, b = _avg(vals(rows, f), 2 if f == "bbt" else 1), _avg(vals(recent, f), 2 if f == "bbt" else 1)
        if a is not None:
            base.append(f"{label} all-time {a} {unit}" + (f" / last 30d {b}" if b is not None else ""))
    if base:
        out.append("- baseline: " + " | ".join(base))
    # Per-year means
    years: Dict[int, List[Dict[str, Any]]] = {}
    for r in rows:
        years.setdefault(_d(r["date"]).year, []).append(r)
    for y, rs in sorted(years.items()):
        parts = []
        for f, label, unit in METRICS:
            a = _avg(vals(rs, f), 2 if f == "bbt" else 1)
            if a is not None:
                parts.append(f"{label} {a}")
        if parts:
            out.append(f"- {y} ({len(rs)} days): " + ", ".join(parts))
    # Per-phase means (phase from the preceding logged period start)
    if starts:
        by_phase: Dict[str, List[Dict[str, Any]]] = {}
        for r in rows:
            d = _d(r["date"])
            prior = [s for s in starts if s <= d]
            if not prior:
                continue
            doc = (d - prior[-1]).days + 1
            if doc > 45:
                continue
            by_phase.setdefault(_phase(doc), []).append(r)
        lines = []
        for ph in ("menstrual", "follicular", "ovulatory", "luteal"):
            rs = by_phase.get(ph) or []
            parts = []
            for f, label, unit in METRICS:
                a = _avg(vals(rs, f), 2 if f == "bbt" else 1)
                if a is not None:
                    parts.append(f"{label} {a}")
            if parts:
                lines.append(f"{ph} ({len(rs)}d): " + ", ".join(parts))
        if lines:
            out.append("- by cycle phase (all years): " + " | ".join(lines))
    # Cycle-length history
    lengths = [(b - a).days for a, b in zip(starts, starts[1:]) if 15 <= (b - a).days <= 60]
    if lengths:
        by_year: Dict[int, List[int]] = {}
        for a, b in zip(starts, starts[1:]):
            if 15 <= (b - a).days <= 60:
                by_year.setdefault(a.year, []).append((b - a).days)
        yrs = ", ".join(f"{y}: {round(mean(v), 1)}d (n={len(v)})" for y, v in sorted(by_year.items()))
        out.append(
            f"- cycle length: mean {round(mean(lengths), 1)}d, variability ±{round(pstdev(lengths), 1)}d "
            f"over {len(lengths)} cycles; by year: {yrs}"
        )
    out.append(
        "- Use this to describe macro-patterns (multi-year drift, phase shifts, "
        "seasonal or yearly changes) when relevant. If the span is short, say so."
    )
    return "\n".join(out)


RESONANCE_HISTORY_DIRECTIVE = (
    "\nDEEP HISTORICAL SYNTHESIS (Resonance): read the FULL HEALTH HISTORY "
    "SNAPSHOT through the VAULT PROFESSIONAL MATRIX. When she asks about her "
    "history or long-term patterns, anchor at least one pattern (e.g. HRV drift "
    "across years, the luteal BBT / RHR / breathing-rate rise, cycle-length "
    "change) to a NAMED authority from the matched records or roster, with the "
    "mechanism they describe, and apply the AUTHORITY CONFLICT RESOLUTION rule "
    "when their views differ."
)

# Topic hint used to pull the authority records that fit long-term
# biometric/cycle data (HRV, autonomic tone, luteal physiology, BBT).
HISTORY_TOPIC_HINT = (
    "heart rate variability autonomic nervous system menstrual cycle luteal "
    "phase progesterone basal body temperature"
)
