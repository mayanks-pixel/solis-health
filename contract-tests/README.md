# Solis contract tests

Behaviour lock for the Android backend rewrite. Recorded against the current
backend (`../backend`, the Emergent pod build) so the rewrite can prove that
**Solis AI and the Vault behave exactly as before**.

52 tests, ~10 s, no real AI calls and no network.

## What is pinned

| Area | File | How |
|---|---|---|
| Vault content | `tests/test_vault.py` | every article, protocol and authority card (content hash), categories, tags, tag clusters, filters, search, paging |
| Vault access | `tests/test_vault.py` | what free / Companion / Resonance can see, search for, and open (402 bodies included) |
| Solis prompts | `tests/test_solis_ai.py` | the **exact system prompt** for 4 personas x 9 question types: directives, profile context, biometrics, history, Vault RAG, professionals, authority records |
| Pre-LLM rules | `tests/test_solis_ai.py` | good-night, contraception, intimacy, jailbreak: exact reply, LLM never called |
| Post-LLM safety | `tests/test_solis_ai.py` | a deliberately bad AI reply run through all sanitisers, per persona |
| Proof cards | `tests/test_solis_ai.py` | authorities named in a reply -> Vault cards (+ consensus peers), saved on the message |
| Limits | `tests/test_solis_ai.py` | free-tier silent vault + catch-up after upgrade, monthly token lock (402), LLM failure fallback |
| Other Solis | `tests/test_solis_ai.py` | parse-log, intro, opening, daily briefing, conversation history, app-language lock |
| Cycle engine | `tests/test_cycle.py` | summary + forecast per persona, fresh account |
| Data ownership | both | chats, logs, biometrics, steps stay on the phone; the server DB holds none |

## How it works

* `conftest.py` starts a throw-away MongoDB and the backend with uvicorn.
* `fake_llm/` replaces `emergentintegrations`: every LLM call is recorded
  (system prompt, text, model) and answered from a script the test controls.
  A rewrite that falls back to `emergentintegrations` when no direct API keys
  are set is tested through the same seam.
* Tests call domain operations on an **adapter** (`adapters/base.py`), never
  URLs. `adapters/legacy.py` speaks the current API; the rewrite gets its own
  adapter and must pass the same tests with the same goldens.
* The clock is fixed: the tests and the backend start at 2026-11-12 15:50 UTC,
  when the goldens were recorded (`GOLDEN_NOW` in `conftest.py`, applied to the
  backend by `fake_clock/sitecustomize.py`). Moon phase and dates in prose would
  otherwise change daily. `SOLIS_FAKE_NOW=2027-02-01T12:00:00+00:00` tries another
  moment, `SOLIS_FAKE_NOW=real` the real one; date-dependent goldens then differ.
* Every run starts the backend with a random `PYTHONHASHSEED`, so any result
  that depends on hash order fails (set `SOLIS_HASHSEED` to reproduce a run).
* `golden/*.json` are the recorded answers. Volatile values are normalised
  (`harness.py`): dates become `{D-9}` relative to today, ids `<id>`, the
  randomly drawn phase sign-off `<sign-off:phase>` (the pool itself is
  `golden/phase_sign_offs.json`).

## Running

Needs `mongod` on PATH and a Python 3.11 env with the backend's requirements
(minus the private `emergentintegrations` / `litellm`) plus `pytest`:

```bash
python3.11 -m venv .venv
grep -vE '^(emergentintegrations|litellm)' ../backend/requirements.txt > /tmp/req.txt
.venv/bin/pip install -r /tmp/req.txt -r requirements.txt
.venv/bin/python -m pytest                 # compare with goldens
UPDATE_GOLDEN=1 .venv/bin/python -m pytest # re-record (only on purpose!)
```

Against another backend:

```bash
SOLIS_BACKEND_DIR=../backend-v2 SOLIS_APP=app.main:app SOLIS_ADAPTER=v2 \
  SOLIS_HEALTH_PATH=/v2/healthz .venv/bin/python -m pytest
```

Re-recording goldens is a product decision: review the diff, then commit it
with a note saying which behaviour changed and why.

## Bugs found while recording, fixed in `../backend` (2026-11-12)

Goldens were re-recorded after these fixes; every golden change was reviewed
and traced to one of them.

| # | Bug | Fix | Proof |
|---|---|---|---|
| 1 | Blood-thinner users could be told to take aspirin, fish oil, ginkgo | `safety_filter.py`: any sentence suggesting a bleeding-risk supplement or painkiller is replaced by one check-with-your-prescriber line; the prompt gets the same rule | `solis_sanitised_anticoagulant_free` |
| 2 | "Oh sweetie," survived the persona sanitiser | `solis_ai.py`: interjection + endearment at sentence start is removed | `solis_sanitised_*` |
| 3 | Diagnosis rewrite repeated a clause; the directive rewrite ate full stops | `solis_ai.py`: repeated clause collapsed; directive patterns keep the sentence boundary | `solis_sanitised_*` |
| 4 | "Your hormonal baseline dose might be too low" for non-HRT users | `solis_ai.py`: sentences giving HRT dose or medication advice are dropped for non-HRT users | `solis_sanitised_baseline_free` |
| 5 | Free users got Resonance-only authority cards in chat | `server.py`: chat proof cards use the Vault's own access rule | `solis_proof_cards_baseline_free` |
| 6 | A purchase right after first launch could be reset to the free plan | `server.py`: account fields saved before the reply, compare-and-set per field | `tests/test_account.py` (fails 3/3 on the old code) |
| 7 | Ranking ties followed hash order, different on every restart | `vault_corpus.py`, `vault_topic_tags.py`: ties broken by citation (Solis prompt) or Vault order (related lists) | suite passes with a random `PYTHONHASHSEED` every run |
| 8 | Today's related articles changed on every refresh | `server.py`: articles are matched on the briefing without its randomly drawn sign-off | `cycle_*` stable across runs |

Known, not changed: relevance scoring ignores life stage (a menopause profile
can be shown a PCOS article when scores tie).
