// Every locale must carry exactly the English key set.
//
// A missing key silently falls back to English at runtime, which is how a
// "translated" app quietly ships half in English -- exactly the complaint that
// started this work. This test makes that loud instead.
const { locales } = require("./bundle.cjs");

const paths = (obj, prefix = "") =>
  Object.entries(obj).flatMap(([k, v]) =>
    typeof v === "object" && v !== null ? paths(v, `${prefix}${k}.`) : [`${prefix}${k}`],
  );

const en = paths(locales.en).sort();
let failures = 0;

for (const [code, res] of Object.entries(locales)) {
  if (code === "en") continue;
  const got = paths(res).sort();
  const missing = en.filter((k) => !got.includes(k));
  const extra = got.filter((k) => !en.includes(k));
  const untranslated = en.filter((k) => {
    const read = (o, p) => p.split(".").reduce((n, s) => (n == null ? n : n[s]), o);
    const a = read(locales.en, k);
    const b = read(res, k);
    // Proper nouns legitimately match ("Solis", "Notes" in tl, "HRV"), so this
    // is reported, not failed.
    return typeof b === "string" && b === a && a.length > 12;
  });
  const ok = missing.length === 0 && extra.length === 0;
  if (!ok) failures++;
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${code}: ${got.length} keys` +
      (missing.length ? `\n      missing: ${missing.join(", ")}` : "") +
      (extra.length ? `\n      extra: ${extra.join(", ")}` : "") +
      (untranslated.length ? `\n      note: identical to English (check): ${untranslated.join(", ")}` : ""),
  );
}

console.log(`\nEnglish keys: ${en.length}`);
console.log(failures ? `\nRESULT: ${failures} locale(s) out of parity` : "\nRESULT: ALL LOCALES IN PARITY");
process.exit(failures ? 1 : 0);
