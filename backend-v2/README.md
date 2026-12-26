# Solis API v2 (Android)

New backend for the Android app. Design: "Solis Android Backend v2 — Design"
(Claude Docs). The old backend stays unchanged in `../backend` and
`../backend-legacy`; iOS keeps using it.

## Status: all four phases built

| Phase | Scope | Proof |
|---|---|---|
| 1 | MongoDB schema + indexes, AI provider layer, email + password sign-in (scrypt, lockout), guest accounts, RevenueCat billing, Vault | unit tests; Vault contract tests |
| 2 | Profile, logs, biometrics, steps, Health Connect merge, cycle summary / forecast, briefing, protocols | cycle + protocol contract tests |
| 3 | Solis AI: chat, history, notes, parse-log, opening, intro, scan, chat image, voice log | every Solis contract test, prompt for prompt |
| 4 | Usage, voice lease, trial claim, ladder, transcribe, studio voice, environment, PDF report, backup key | 9 flow tests |

- Contract suite (`../contract-tests`): **52/52 on v2**, the same goldens as the old backend, stable across random hash seeds. Breaking a sanitiser in `domain/` fails 3 of them.
- v2 unit tests: **30/30**.

## Run

```bash
cp .env.example .env   # fill in what you have
uvicorn app.main:app --port 8000
```

Any host works: the service needs a MongoDB URL and whichever keys exist.
Nothing depends on Emergent; `EMERGENT_LLM_KEY` is only an AI fallback and needs
the `emergentintegrations` package installed separately.

```bash
docker build -t solis-api .
docker run -p 8000:8000 --env-file .env solis-api   # listens on $PORT, default 8000
```

- Health check path: `/v2/healthz`. Do not deploy `.env`; set the variables on the host.
- The MongoDB user needs `readWrite`. Add `dbAdmin` when a release changes a
  validator in `app/db/mongo.py`, otherwise startup logs an error and keeps the old one.
- The app needs `EXPO_PUBLIC_BACKEND_URL` (https) at build time. `.env` is not in git,
  so for EAS builds set it as an EAS environment variable.

## How the phone's data travels

Health data and chat stay on the phone. An endpoint that needs them takes

```json
{"phone": {"profile": {...}, "collections": {"logs": [...], "biometrics": [...]}}, ...fields}
```

in the app's own storage format (bson extended JSON, dates as `{"$date": ...}`),
and answers `{"data": ..., "changes": {...}}`; the phone saves `changes`
(`{"<collection>": {"upsert": [...], "delete": [ids]}, "profile": {...}}`).
`GET /v2/phone-manifest` lists which collections each endpoint needs, so the
phone sends only those. Photo and audio endpoints are multipart with the same
JSON in a `phone` form field.

Inside a request the data sits in an in-memory store (`app/services/phone_store.py`)
that the domain code queries as before; it is never written to MongoDB. The
whole-session test checks the server database for every value the session
typed or synced.

## Layout

- `app/api/` routers: `account` (/auth/device, /auth/register, /auth/login, /auth/password, /me), `billing` (RevenueCat), `vault`,
  `phone` (profile, logs, cycle, health merge, protocols), `solis`, `extras`
  (usage, voice, environment, report, backup key).
- `app/services/` accounts and plans, billing, the phone store, the LLM shims,
  and `core_overrides.py` (what changed meaning in v2: account ids, plans from
  subscriptions, free-period anchor on the account).
- `app/db/mongo.py` 8 collections, each with a `$jsonSchema` validator that
  refuses unknown (health) fields: accounts, sessions, subscriptions, usage,
  usage_daily, voice_sessions, backup_keys, events.
- `app/providers/llm.py` Claude and Whisper: own keys first, Emergent key as fallback.
- `domain/` moved **unchanged** from the old backend (with the 8 bug fixes):
  Vault, Solis AI, safety filters, cycle engine, `v1_features.py`, and
  `legacy_core.py` = the old `server.py` minus iOS, Stripe, old auth, guest
  merging, IAP, the old middleware and startup migrations. Split it further
  only with the contract tests green.

## Not carried over (on purpose)

- Apple and Google sign-in (email + password instead), Apple IAP, Apple JWS / revoke, Stripe checkout / portal / webhook / overage.
- Guest-to-account merging and uid aliases (v2 upgrades the guest account in place).
- `/voice/ws` streaming: the studio voice is Sovereign-only and Sovereign is not
  sold on Android; `POST /v2/voice/speak` keeps the HTTP version.
- Diagnostics: `/vault/authorities/summary` (now inside `GET /v2/vault/tags`),
  `/vault/count` (inside `GET /v2/vault/articles`), `/solis/session/language`.

## Test

```bash
python -m pytest                                    # v2 unit + flow tests (needs mongod)
cd ../contract-tests && SOLIS_BACKEND_DIR=../backend-v2 SOLIS_APP=app.main:app \
  SOLIS_ADAPTER=v2 SOLIS_HEALTH_PATH=/v2/healthz python -m pytest   # behaviour contract
```
