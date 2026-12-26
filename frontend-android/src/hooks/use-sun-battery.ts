/**
 * useSunBattery — Phase 14b (final).
 *
 * Foreground location poller for the silent Sun Battery logger.  Follows
 * the project-wide `<handle_permissions_contract>`:
 *   - runs on launch, so it NEVER shows a system dialog: no permission
 *     request and no "turn on Location" prompt. Both belong to the
 *     "Share location" button (LocationShareCard), which then calls
 *     `requestSunBatterySample()`,
 *   - falls back to the user's `climate_archetype` if permissions are off,
 *   - degrades silently if `OPENWEATHER_API_KEY` is missing server-side
 *     (the endpoint returns 503 `weather_unconfigured`).
 *
 * Polls on a 30-minute foreground interval by default — passing `intervalMs`
 * lets the Today screen request a fresh sample on resume. Nothing runs while
 * the app is in the background.
 *
 * The hook returns the most recent human-translated phrases and the
 * `just_charged` flash so the Today tab can surface the universal
 * completion notification once per day.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import * as Location from "expo-location";

import { api, setLocationSharing } from "@/src/lib/api";

const DEFAULT_INTERVAL_MS = 30 * 60 * 1000; // 30 minutes
// Phase 14d-Final Sprint B · Safeguard 9 (AppState Debounce).
// Guard the OpenWeather API key budget from rapid foreground/background
// flicks (multitasking, banner taps, push notification taps).  600 seconds
// = 10 minutes between AppState-triggered resamples.
const APPSTATE_DEBOUNCE_MS = 600 * 1000;
// Battery: a GPS fix is by far the most expensive thing this hook can do, and
// only the altitude needs it (pressure at her height). So the position comes from
// the phone's cache or Wi-Fi/cell, and GPS runs only when there is no altitude for
// roughly this place (~1 km) from the last few hours.
const CACHED_FIX_MAX_AGE_MS = 15 * 60 * 1000;
const ALTITUDE_MAX_AGE_MS = 6 * 60 * 60 * 1000;
let _altitudeCache: { key: string; altitude: number | null; at: number } | null = null;
const areaKey = (lat: number, lon: number) => `${lat.toFixed(2)},${lon.toFixed(2)}`;

type Coords = { latitude: number; longitude: number; altitude: number | null };
const toCoords = (p: Location.LocationObject): Coords => ({
  latitude: p.coords.latitude,
  longitude: p.coords.longitude,
  altitude: p.coords.altitude ?? null,
});

async function readCoords(): Promise<Coords | null> {
  // Android: mayShowUserSettingsDialog false, or Google's "Location Accuracy" dialog pops up.
  const fix = (accuracy: Location.Accuracy) =>
    Location.getCurrentPositionAsync({ accuracy, mayShowUserSettingsDialog: false }).then(toCoords);
  const last = await Location.getLastKnownPositionAsync({ maxAge: CACHED_FIX_MAX_AGE_MS }).catch(() => null);
  const coords = last ? toCoords(last) : await fix(Location.Accuracy.Balanced).catch(() => null);

  const cached = _altitudeCache;
  if (
    coords && cached && cached.key === areaKey(coords.latitude, coords.longitude) &&
    Date.now() - cached.at < ALTITUDE_MAX_AGE_MS
  ) {
    return { ...coords, altitude: coords.altitude ?? cached.altitude };
  }
  const best = coords && coords.altitude !== null ? coords : (await fix(Location.Accuracy.High).catch(() => null)) ?? coords;
  // Remembered even without an altitude (indoors), so GPS is not retried every sample.
  if (best) _altitudeCache = { key: areaKey(best.latitude, best.longitude), altitude: best.altitude, at: Date.now() };
  return best;
}

export interface SunBatteryState {
  // Last human-voiced environment strings — UI surfaces ONLY these.
  uv_human?: string | null;
  pressure_note?: string | null;
  air_quality_note?: string | null;
  pollen_note?: string | null;
  // Sun Battery charge flags.
  charged: boolean;
  just_charged: boolean;
  // Standardised universal notification (delivered only on the transition).
  notification?: string | null;
  // Operational status the UI can surface gracefully.
  permission_state: "unknown" | "granted" | "denied" | "blocked" | "unavailable";
}

const INITIAL: SunBatteryState = {
  charged: false,
  just_charged: false,
  permission_state: "unknown",
};

// Place name from the phone's own geocoder (Apple CoreLocation on iOS), e.g.
// "Orpington / Bromley". Cached per ~1 km so it isn't asked every sample.
let _placeCache: { key: string; name: string | undefined } | null = null;
async function localityFor(lat: number, lon: number): Promise<string | undefined> {
  const key = areaKey(lat, lon);
  if (_placeCache?.key === key) return _placeCache.name;
  let name: string | undefined;
  try {
    const [p] = await Location.reverseGeocodeAsync({ latitude: lat, longitude: lon });
    const parts = [p?.district || p?.city, p?.subregion || p?.city]
      .filter((x): x is string => !!x)
      .filter((x, i, a) => a.indexOf(x) === i);
    name = parts.length ? parts.join(" / ").slice(0, 80) : undefined;
  } catch {
    name = undefined;
  }
  _placeCache = { key, name };
  return name;
}

// Lets the "Share location" button refresh Today right after it is switched on.
const sampleListeners = new Set<() => void>();
export function requestSunBatterySample(): void {
  sampleListeners.forEach((fn) => fn());
}

export function useSunBattery(intervalMs: number = DEFAULT_INTERVAL_MS): SunBatteryState {
  const [state, setState] = useState<SunBatteryState>(INITIAL);
  const lastSampleRef = useRef<number>(0);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stoppedRef = useRef(false);

  const trySample = useCallback(async () => {
    if (stoppedRef.current || AppState.currentState !== "active") return;
    // 1) Permissions check — never request from here (see the header).
    const perm = await Location.getForegroundPermissionsAsync();
    setLocationSharing(perm.status === "granted");
    if (perm.status !== "granted") {
      setState((s) => ({
        ...s,
        permission_state: perm.canAskAgain ? "denied" : "blocked",
      }));
      return;
    }
    // The phone's own Location switch is off: no fix is possible.
    if (!(await Location.hasServicesEnabledAsync().catch(() => false))) {
      setState((s) => ({ ...s, permission_state: "unavailable" }));
      return;
    }
    setState((s) => ({ ...s, permission_state: "granted" }));

    // 2) Where is she? Cheapest source that will do -- see readCoords().
    const coords = await readCoords();
    if (!coords) {
      setState((s) => ({ ...s, permission_state: "unavailable" }));
      return;
    }

    // 3) POST to the backend silent logger.
    const now = Date.now();
    const minutesSincePrev = lastSampleRef.current
      ? Math.max(1, Math.round((now - lastSampleRef.current) / 60000))
      : undefined;
    lastSampleRef.current = now;

    try {
      const r = await api.environmentSample(
        coords.latitude,
        coords.longitude,
        minutesSincePrev,
        coords.altitude ?? undefined,
        await localityFor(coords.latitude, coords.longitude),
      );
      setState((s) => ({
        ...s,
        uv_human: r.uv_human,
        // Phase 14c — pressure_note is now BACKGROUND ONLY.  We retain it in
        // state so Solis chat can reference it WHEN the user asks how she's
        // feeling, but we never auto-surface it as a notification or banner.
        pressure_note: r.pressure_note,
        air_quality_note: r.air_quality_note ?? null,
        pollen_note: r.pollen_note ?? null,
        charged: r.charged,
        just_charged: r.just_charged,
        notification: r.notification,
      }));
    } catch {
      // Quiet: the silent logger is allowed to skip cycles without alarming.
    }
  }, []);

  useEffect(() => {
    stoppedRef.current = false;
    void trySample();
    const onRequest = () => void trySample();
    sampleListeners.add(onRequest);
    timerRef.current = setInterval(() => {
      void trySample();
    }, intervalMs);

    // Re-sample when the app comes to the foreground so the UI is fresh.
    // Phase 14d-Final Sprint B · Safeguard 9 — debounce to protect the
    // OpenWeather budget against rapid multitasking flicks.
    let lastAppStateSample = 0;
    const sub = AppState.addEventListener("change", (next) => {
      if (next !== "active") return;
      const now = Date.now();
      // Also counts the launch / timer samples, not only earlier resumes.
      if (now - Math.max(lastAppStateSample, lastSampleRef.current) < APPSTATE_DEBOUNCE_MS) return;
      lastAppStateSample = now;
      void trySample();
    });

    return () => {
      stoppedRef.current = true;
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = null;
      sampleListeners.delete(onRequest);
      sub.remove();
    };
  }, [intervalMs, trySample]);

  // Auto-clear `just_charged` after a tick so consumers can fire the
  // celebration notification exactly once.
  useEffect(() => {
    if (!state.just_charged) return;
    const t = setTimeout(() => {
      setState((s) => ({ ...s, just_charged: false }));
    }, 8000);
    return () => clearTimeout(t);
  }, [state.just_charged]);

  return state;
}
