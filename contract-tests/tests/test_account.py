"""Account fields owned by the server."""
from __future__ import annotations


def test_tier_change_right_after_first_launch_is_kept(api):
    """A purchase landing right after the first request must not be undone by
    that request saving the default plan late (race fixed in the ZK store)."""
    for _ in range(20):
        uid = api.new_user()        # first request creates the account
        api.set_tier(uid, "resonance")  # e.g. a verified Play purchase
        r = api.authorities(uid)["data"]
        assert r["locked"] == 0 and r["accessible"] > 0, "paid tier was reset to the free plan"
