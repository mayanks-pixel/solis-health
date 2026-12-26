// Solis is a light-only app. `userInterfaceStyle: "light"` alone is applied after
// React Native has already coloured the Home/Back buttons from the phone's own
// dark mode, which leaves them white on cream. Setting it before any activity
// exists fixes that.
const { withMainApplication } = require("expo/config-plugins");

const LINE = "    androidx.appcompat.app.AppCompatDelegate.setDefaultNightMode(androidx.appcompat.app.AppCompatDelegate.MODE_NIGHT_NO)\n";

module.exports = (config) =>
  withMainApplication(config, (c) => {
    if (c.modResults.contents.includes(LINE)) return c;
    const next = c.modResults.contents.replace(/( +super\.onCreate\(\)\n)/, `$1${LINE}`);
    if (next === c.modResults.contents) throw new Error("withLightMode: super.onCreate() not found in MainApplication");
    c.modResults.contents = next;
    return c;
  });
