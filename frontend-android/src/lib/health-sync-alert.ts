/**
 * The one place that reports the outcome of an Apple Health / Health Connect
 * sync.
 *
 * WHY THIS EXISTS: three screens (Today, Profile, Settings) each built the
 * same "Pulled: N days" alert by hand, and all three announced
 * "Sync complete" even when N was zero. A user whose Health categories were
 * never switched on therefore got a success dialog reading
 * "Pulled: 0 days / Saved: 0 new - 0 updated" every single time, and
 * concluded the app could not read Apple Health at all. It could; Health was
 * handing it nothing.
 *
 * The reason the app cannot simply detect this is Apple's design: iOS never
 * reveals which READ categories were granted, and an unauthorised query
 * returns an empty result rather than an error -- identical to a user who
 * genuinely has no data. Zero rows is the only signal there is, so zero rows
 * is what we act on, and we say plainly which of the two it might be instead
 * of calling it success.
 *
 * One helper rather than three copies, because the three copies are how the
 * "Sync complete" wording drifted into all of them in the first place.
 */
import { Alert, Platform } from "react-native";

import { openWearableSettings } from "@/src/lib/wearable-deeplink";
import type { TFunction } from "@/src/lib/i18n";

export interface HealthSyncOutcome {
  /** Days of biometrics Health actually handed over. */
  pulled: number;
  inserted: number;
  updated: number;
  /** Symptoms routed into daily logs by the backend. */
  symptomsInserted?: number;
  /** Entries mirrored back into Health (opt-in write-back). */
  pushedBack?: number;
}

/** Shows the right dialog for a completed sync. */
export function reportHealthSync(t: TFunction, o: HealthSyncOutcome): void {
  if (o.pulled <= 0) {
    // Android reads from Health Connect, which has its own permission screen
    // and depends on the watch/ring app writing into it -- the iOS wording
    // ("Apple Health", "Health › Sharing") would send the user nowhere.
    const android = Platform.OS === "android";
    Alert.alert(
      t(android ? "health.nothingTitleAndroid" : "health.nothingTitle"),
      t(android ? "health.nothingBodyAndroid" : "health.nothingBody"),
      [
      { text: t("common.cancel"), style: "cancel" },
      {
        text: t(android ? "health.openHealthConnect" : "health.openHealth"),
        onPress: () => {
          void openWearableSettings().catch(() => {});
        },
      },
    ]);
    return;
  }

  const symptoms = o.symptomsInserted ?? 0;
  const pushed = o.pushedBack ?? 0;
  Alert.alert(
    t("today.syncComplete"),
    `Pulled: ${o.pulled} day${o.pulled === 1 ? "" : "s"}\n` +
      `Saved: ${o.inserted} new · ${o.updated} updated\n` +
      (symptoms > 0 ? `Symptoms: ${symptoms} written to your log\n` : "") +
      (pushed > 0 ? `Pushed back to Health: ${pushed} entries` : t("settings.noNewEntries")),
  );
}
