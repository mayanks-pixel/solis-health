# Solis Android app

Expo SDK 54 app. It talks to `../backend-v2`; health data and chat stay on the phone.

```bash
yarn install
cp .env.example .env                      # backend URL, RevenueCat key
npx expo prebuild --platform android --clean
npx expo run:android                      # Health Connect needs a real build, not Expo Go
```

`android/` is generated and not in git. Always prebuild with `--clean`: a second
prebuild over an existing folder adds the Health Connect intent filter twice.

Checks:

```bash
bash tests/health-connect-android/run.sh
bash tests/wearable-detect/run.sh
bash tests/i18n-parity/run.sh
for t in tests/*.test.js; do node "$t"; done
```
