/**
 * Expo config plugin — Android Health Connect wiring that
 * `react-native-health-connect`'s own plugin does NOT do.
 *
 * The library's app.plugin.js only adds the
 * ACTION_SHOW_PERMISSIONS_RATIONALE intent-filter. Without the three pieces
 * below, Health Connect cannot work on a real Android build:
 *
 * 1. MainActivity.onCreate must call
 *    HealthConnectPermissionDelegate.setPermissionDelegate(this).
 *    Otherwise requestPermission() hits an uninitialised `lateinit`
 *    launcher inside the library and the app crashes natively (JS cannot
 *    catch it).
 *
 * 2. An activity-alias for VIEW_PERMISSION_USAGE (Android 14+). Health
 *    Connect uses it to show the app's privacy-policy rationale; without it
 *    Android 14 does not list the app as able to request health permissions.
 *
 * 3. minSdkVersion 26. Health Connect's client library does not support
 *    anything lower. Set via the `android.minSdkVersion` Gradle property,
 *    which the Expo SDK 54 template reads — no extra package needed.
 *
 * Runs only at native prebuild / EAS build; a no-op in Expo Go.
 */

const {
  withMainActivity,
  withAndroidManifest,
  withGradleProperties,
} = require("@expo/config-plugins");

const MARKER = "// Solis · Health Connect permission delegate — DO NOT REMOVE";
const DELEGATE_IMPORT =
  "import dev.matinzd.healthconnect.permissions.HealthConnectPermissionDelegate";
const MIN_SDK = "26";

function withPermissionDelegate(config) {
  return withMainActivity(config, (cfg) => {
    if (!cfg.modResults || cfg.modResults.language !== "kt") return cfg;
    let src = cfg.modResults.contents;
    if (src.includes(MARKER)) return cfg;

    // Register right after super.onCreate(...) — the activity-result launcher
    // must be registered before the activity reaches STARTED.
    const superCall = /(\n([ \t]*)super\.onCreate\([^)]*\)\s*\n)/;
    if (!superCall.test(src)) {
      throw new Error(
        "[withHealthConnectAndroid] Could not find super.onCreate(...) in MainActivity.kt",
      );
    }
    src = src.replace(
      superCall,
      (_m, line, indent) =>
        `${line}${indent}${MARKER}\n${indent}HealthConnectPermissionDelegate.setPermissionDelegate(this)\n`,
    );

    if (!src.includes(DELEGATE_IMPORT)) {
      src = src.replace(/package\s+[^\n]+\n/, (m) => `${m}\n${DELEGATE_IMPORT}\n`);
    }
    cfg.modResults.contents = src;
    return cfg;
  });
}

function withPermissionUsageAlias(config) {
  return withAndroidManifest(config, (cfg) => {
    const app = cfg.modResults.manifest.application?.[0];
    if (!app) return cfg;
    app["activity-alias"] = app["activity-alias"] || [];
    const exists = app["activity-alias"].some(
      (a) => a.$?.["android:name"] === "ViewPermissionUsageActivity",
    );
    if (!exists) {
      app["activity-alias"].push({
        $: {
          "android:name": "ViewPermissionUsageActivity",
          "android:exported": "true",
          "android:targetActivity": ".MainActivity",
          "android:permission": "android.permission.START_VIEW_PERMISSION_USAGE",
        },
        "intent-filter": [
          {
            action: [{ $: { "android:name": "android.intent.action.VIEW_PERMISSION_USAGE" } }],
            category: [{ $: { "android:name": "android.intent.category.HEALTH_PERMISSIONS" } }],
          },
        ],
      });
    }
    return cfg;
  });
}

function withMinSdk26(config) {
  return withGradleProperties(config, (cfg) => {
    const props = cfg.modResults;
    const existing = props.find((p) => p.type === "property" && p.key === "android.minSdkVersion");
    if (existing) {
      if (parseInt(existing.value, 10) < parseInt(MIN_SDK, 10)) existing.value = MIN_SDK;
    } else {
      props.push({ type: "property", key: "android.minSdkVersion", value: MIN_SDK });
    }
    return cfg;
  });
}

module.exports = function withHealthConnectAndroid(config) {
  config = withPermissionDelegate(config);
  config = withPermissionUsageAlias(config);
  config = withMinSdk26(config);
  return config;
};
