/**
 * Phase 2C · Batch 4 · Custom Expo Config Plugin — audio-loudspeaker-default
 *
 * Forces Solis's text-to-speech engine to bypass the earpiece receiver and
 * default to the outer loudspeaker across iOS AND Android.
 *
 * iOS side (AppDelegate.swift — Expo SDK 51+ default — OR AppDelegate.mm
 * for older projects):
 *   - Adds an `AVAudioSession` bootstrap block inside
 *     `didFinishLaunchingWithOptions` that sets the category to
 *     `.playback`, which already opens on the loudspeaker. NOTE: the
 *     `.defaultToSpeaker` option is only legal with `.playAndRecord` --
 *     pairing it with `.playback` made setCategory throw into the catch
 *     below, so this bootstrap silently did nothing. Earpiece routing is
 *     handled at runtime by the local `solis-audio-route` module.
 *     The audio
 *     graph opens on the loudspeaker.
 *
 * Android side (MainActivity.kt):
 *   - Adds an `onCreate` block that fetches the system `AudioManager`
 *     and calls `setSpeakerphoneOn(true)` + `setMode(MODE_NORMAL)` so
 *     playback tokens stream through STREAM_MUSIC on the outer speaker.
 *
 * The plugin is a NO-OP inside Expo Go — it only runs during native
 * prebuild (`npx expo prebuild`) or when the user clicks Publish.
 */

const { withAppDelegate, withMainActivity } = require("@expo/config-plugins");

const IOS_HEADER = "// PHASE-2C · Solis loudspeaker override — DO NOT REMOVE";

// -- Swift block (Expo SDK 51+ default AppDelegate.swift) --------------------
const IOS_SWIFT_BLOCK = `    ${IOS_HEADER}
    do {
      try AVAudioSession.sharedInstance().setCategory(
        .playback,
        mode: .spokenAudio,
        options: [.allowBluetooth, .allowBluetoothA2DP]
      )
      try AVAudioSession.sharedInstance().setActive(true)
    } catch {
      // Non-fatal: continue without loudspeaker override.
    }
`;

// -- Objective-C block (legacy AppDelegate.mm) -------------------------------
const IOS_OBJC_BLOCK = `${IOS_HEADER}
  NSError *audioSessionError = nil;
  [[AVAudioSession sharedInstance]
       setCategory:AVAudioSessionCategoryPlayback
              mode:AVAudioSessionModeSpokenAudio
           options:AVAudioSessionCategoryOptionAllowBluetooth |
                   AVAudioSessionCategoryOptionAllowBluetoothA2DP
             error:&audioSessionError];
  if (audioSessionError == nil) {
    [[AVAudioSession sharedInstance] setActive:YES error:nil];
  }
`;

const ANDROID_HEADER = "// PHASE-2C · Solis loudspeaker override — DO NOT REMOVE";
const ANDROID_BLOCK = `        ${ANDROID_HEADER}
        try {
          val audioManager = getSystemService(Context.AUDIO_SERVICE) as android.media.AudioManager
          audioManager.setMode(android.media.AudioManager.MODE_NORMAL)
          audioManager.setSpeakerphoneOn(true)
        } catch (e: Exception) {
          // Non-fatal: continue without loudspeaker override.
        }
`;

function insertOnceAt(source, needle, insertion) {
  if (source.includes(IOS_HEADER) || source.includes(ANDROID_HEADER)) return source;
  const idx = source.indexOf(needle);
  if (idx < 0) return source;
  const end = source.indexOf("\n", idx) + 1;
  return source.slice(0, end) + insertion + source.slice(end);
}

function withIosAudioSession(config) {
  return withAppDelegate(config, (cfg) => {
    if (!cfg.modResults) return cfg;

    // Idempotent guard — never inject twice, and never mix Obj-C into Swift.
    if (cfg.modResults.contents.includes(IOS_HEADER)) return cfg;

    const lang = cfg.modResults.language; // "swift" | "objc" | "objcpp"
    const isSwift = lang === "swift";

    // ---- 1. Ensure AVFoundation import ------------------------------------
    if (isSwift) {
      if (!cfg.modResults.contents.includes("import AVFoundation")) {
        // Add `import AVFoundation` right after the first `import UIKit`
        // (or after any first import if UIKit is not present).
        const importAnchor = /^(import\s+UIKit\s*\n)/m;
        if (importAnchor.test(cfg.modResults.contents)) {
          cfg.modResults.contents = cfg.modResults.contents.replace(
            importAnchor,
            "$1import AVFoundation\n",
          );
        } else {
          cfg.modResults.contents = cfg.modResults.contents.replace(
            /^(import\s+\S+\s*\n)/m,
            "$1import AVFoundation\n",
          );
        }
      }
    } else if (!cfg.modResults.contents.includes("<AVFoundation/AVFoundation.h>")) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /#import\s+["<]RCTBridgeDelegate\.h[">]/,
        (match) => `${match}\n#import <AVFoundation/AVFoundation.h>`,
      );
      // Fallback: if RCTBridgeDelegate.h is not present, drop the import
      // after the top-of-file #import block instead.
      if (!cfg.modResults.contents.includes("<AVFoundation/AVFoundation.h>")) {
        cfg.modResults.contents = cfg.modResults.contents.replace(
          /^(#import\s+[^\n]+\n)+/m,
          (block) => `${block}#import <AVFoundation/AVFoundation.h>\n`,
        );
      }
    }

    // ---- 2. Inject the audio-session bootstrap ---------------------------
    // Swift AppDelegate signature spans multiple lines; the safest anchor
    // is the closing `) -> Bool {` that opens the method body.  Fallback
    // to the classic Obj-C selector line for legacy `.mm` projects.
    if (isSwift) {
      // Locate the didFinishLaunchingWithOptions method opening brace.
      const swiftAnchor =
        /(didFinishLaunchingWithOptions[\s\S]*?->\s*Bool\s*\{[ \t]*\n)/;
      if (swiftAnchor.test(cfg.modResults.contents)) {
        cfg.modResults.contents = cfg.modResults.contents.replace(
          swiftAnchor,
          `$1${IOS_SWIFT_BLOCK}`,
        );
      }
    } else {
      // Legacy Obj-C(++) AppDelegate.mm — anchor to the opening `{` of
      // the didFinishLaunching method body so the block lands INSIDE the
      // method, not between the multi-line selector segments.
      const objcAnchor =
        /(didFinishLaunchingWithOptions:[\s\S]*?\)\s*launchOptions\s*\n?\s*\{[ \t]*\n)/;
      if (objcAnchor.test(cfg.modResults.contents)) {
        cfg.modResults.contents = cfg.modResults.contents.replace(
          objcAnchor,
          `$1${IOS_OBJC_BLOCK}`,
        );
      } else {
        // Older single-line signature fallback.
        cfg.modResults.contents = insertOnceAt(
          cfg.modResults.contents,
          "didFinishLaunchingWithOptions:",
          IOS_OBJC_BLOCK,
        );
      }
    }

    return cfg;
  });
}

function withAndroidLoudspeakerDefault(config) {
  return withMainActivity(config, (cfg) => {
    if (!cfg.modResults) return cfg;
    if (cfg.modResults.language !== "kt") return cfg;
    // Add the AudioManager routing inside onCreate().
    const needle = "override fun onCreate(";
    cfg.modResults.contents = insertOnceAt(
      cfg.modResults.contents,
      needle,
      ANDROID_BLOCK,
    );
    // Ensure `import android.content.Context` is available.
    if (!cfg.modResults.contents.includes("import android.content.Context")) {
      cfg.modResults.contents = cfg.modResults.contents.replace(
        /package\s+[^\n]+\n/,
        (m) => `${m}import android.content.Context\n`,
      );
    }
    return cfg;
  });
}

module.exports = function (config) {
  config = withIosAudioSession(config);
  config = withAndroidLoudspeakerDefault(config);
  return config;
};
