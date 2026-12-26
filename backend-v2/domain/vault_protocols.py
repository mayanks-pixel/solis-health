"""Interactive Somatic Support Protocols (moved unchanged from server.py)."""
from typing import Any, Dict

VAULT_PROTOCOLS: Dict[str, Dict[str, Any]] = {
    "brandt_daroff": {
        "id": "brandt_daroff",
        "title": "Brandt-Daroff Movement Sequence",
        "subtitle": "Inner-ear alignment · 4 phases · ≈ 2 minutes",
        "category": "vestibular_recovery",
        "description": (
            "A gentle four-position habituation exercise designed by Drs. Brandt and Daroff "
            "to settle benign positional vertigo by repositioning displaced inner-ear crystals. "
            "Move into each position deliberately and stay until the inner-ear movement settles."
        ),
        "rest_seconds": 30,
        "steps": [
            {"n": 1, "duration": 30, "title": "Sit upright, chin to the LEFT",
             "body": "Sit tall on the edge of the bed. Rotate your chin 45 degrees to the left. Breathe."},
            {"n": 2, "duration": 30, "title": "Lower onto the RIGHT side",
             "body": "Rapidly lower your torso down onto your right side, keeping the neck rotated so your gaze maps 45 degrees up toward the ceiling. Hold until the inner-ear movement ceases, up to 30 seconds."},
            {"n": 3, "duration": 30, "title": "Return upright",
             "body": "Return cleanly to an upright sitting posture for 30 seconds."},
            {"n": 4, "duration": 30, "title": "Mirror to the LEFT side",
             "body": "Re-rotate your chin 45 degrees to the right. Quickly drop down onto your left side. Hold for 30 seconds."},
        ],
    },
    "half_somersault": {
        "id": "half_somersault",
        "title": "Half-Somersault Balance Sequence",
        "subtitle": "Foster manoeuvre · 5 phases · ≈ 2.5 minutes",
        "category": "vestibular_recovery",
        "description": (
            "Dr. Carol Foster's half-somersault sequence is a gentle, gravity-assisted alternative to the Epley "
            "manoeuvre for benign positional vertigo. Move smoothly between positions and pause until any "
            "inner-ear movement settles."
        ),
        "rest_seconds": 30,
        "steps": [
            {"n": 1, "duration": 10, "title": "Kneel and look up",
             "body": "Kneel comfortably on the floor or a large bed. Tilt your head straight upward until you are looking directly at the ceiling. Hold for 10 seconds."},
            {"n": 2, "duration": 30, "title": "Tuck the chin to the floor",
             "body": "Lower your head toward the floor, tucking the chin deeply toward the chest so the back of your head rests gently toward the floor. Hold for 30 seconds."},
            {"n": 3, "duration": 30, "title": "Turn 45° to the affected elbow",
             "body": "Slowly turn your head 45 degrees to face the elbow of the affected side (the side causing the dizziness), centering the elbow in your view. Hold for 30 seconds."},
            {"n": 4, "duration": 30, "title": "Raise to back-level",
             "body": "Keeping the head turned 45 degrees to the side, quickly raise your head and upper body up to back-level — spine and head parallel to the floor. Hold for 30 seconds."},
            {"n": 5, "duration": 15, "title": "Return fully upright",
             "body": "Quickly bring the head and upper torso fully upright into a neutral kneeling position, maintaining the 45-degree head rotation until you are fully upright."},
        ],
    },
}
