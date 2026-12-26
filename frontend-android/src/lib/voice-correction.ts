// Sprint 9 — Context-aware voice transcription correction for "Solis".
//
// Native iOS/Android dictation engines (Apple Speech & Android SpeechRecognizer
// piped through expo-audio + whisper-1) frequently mishear "Solis" as one of
// several phonetically-adjacent words because "Solis" is not in their default
// vocabularies. The most common misspellings observed in QA:
//
//   * "Solace"   — Apple dictation
//   * "solace"   — Apple dictation lowercase fallthrough
//   * "so less"  — Android tokenised split
//   * "solids"   — whisper-1 occasional confusion
//   * "solas"    — UK English variant
//   * "Soulis" / "Soles" — secondary collisions
//
// CRITICAL: This filter MUST be context-aware. We do NOT want to break
// normal prose like:
//   "There's so less movement in my hips today."
// In that sentence the lowercase phrase is meaningful English.
// EXCEPTION: "solace" is always replaced (see ALWAYS_SOLIS_RE).
//
// The rule set we apply: a candidate word is corrected to "Solis" only when
// at least ONE of the following is true:
//
//   (A) It is the entire message (after trim & punctuation strip).
//   (B) It sits at the absolute start of a sentence (i.e. at position 0 or
//       immediately following a sentence-terminator: . ! ?).
//   (C) It is immediately preceded OR followed by a known conversational
//       greeting / direct-address cue (Hi, Hey, Hello, Hola, Tell me,
//       Listen, Who are you, Are you there, Good morning, etc.).
//
// All three conditions are token-bounded (word-boundary anchored) so we
// never partially-replace inside a longer word.

const DIRECT_ADDRESS_CUES: string[] = [
  // English
  "hi", "hey", "hello", "hiya", "okay", "ok", "yo",
  "good morning", "good afternoon", "good evening", "good night",
  "tell me", "listen", "who are you", "are you there",
  "thanks", "thank you", "thank-you", "thx",
  // Continuity addresses
  "dear", "darling",
  // Pure attention-getters
  "look", "wait",
];

// The candidate words (case-insensitive) that may be a mis-transcribed "Solis".
// Each entry is a phrase the speech engine emitted. We match word-bounded.
// "solace" is NOT here: it is the dominant mishearing and is replaced
// unconditionally (see ALWAYS_SOLIS_RE) — the context rules below missed
// ordinary phrasing like "Hi there Solace" or "I wanted to ask solace".
const CANDIDATE_PATTERNS: { regex: RegExp; canonical: string }[] = [
  // Single-token confusions
  { regex: /\bsolids\b/gi,  canonical: "solids" },
  { regex: /\bsolas\b/gi,   canonical: "solas" },
  { regex: /\bsoulis\b/gi,  canonical: "soulis" },
  { regex: /\bsoles\b/gi,   canonical: "soles" },
  // Two-token confusion: "so less"
  { regex: /\bso\s+less\b/gi, canonical: "so less" },
];

// Escape regex-meta characters so a cue like "thank-you" matches literally.
function _escape(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// Build a single alternation regex out of the address cues (case-insensitive).
const CUE_ALT = DIRECT_ADDRESS_CUES.map(_escape).join("|");
// Cue immediately BEFORE candidate (allow comma/space between).
// e.g. "Hi Solace", "Hey, solace", "Tell me solace".
const CUE_BEFORE_RE = new RegExp(`(?:^|[\\s,!?.])(?:${CUE_ALT})[\\s,]+$`, "i");
// Cue immediately AFTER candidate (rare but real, e.g. "Solace are you there?")
const CUE_AFTER_RE = new RegExp(`^[\\s,]+(?:${CUE_ALT})\\b`, "i");

// A sentence terminator preceding the candidate (after trimming whitespace).
// Position 0 also counts as sentence-start.
const SENTENCE_START_RE = /(?:^|[.!?]\s*)$/;

interface ContextDecision {
  isolated: boolean;        // (A) whole message is just this token
  sentenceStart: boolean;   // (B) token is the start of a sentence
  cueAdjacent: boolean;     // (C) preceded/followed by direct-address cue
}

function _evaluateContext(
  fullText: string,
  matchStart: number,
  matchEnd: number,
): ContextDecision {
  const before = fullText.slice(0, matchStart);
  const after = fullText.slice(matchEnd);

  // (A) Isolated: the entire (trimmed) message is JUST this candidate,
  //     optionally surrounded by leading/trailing punctuation.
  const isolatedSurround = `${before}${after}`.replace(/[\s.,!?;:'"\-—]/g, "");
  const isolated = isolatedSurround.length === 0;

  // (B) Sentence start.
  const sentenceStart = SENTENCE_START_RE.test(before.trim() === "" ? "" : before);

  // (C) Cue adjacency on either side.
  const cueBefore = CUE_BEFORE_RE.test(before);
  const cueAfter = CUE_AFTER_RE.test(after);

  return { isolated, sentenceStart, cueAdjacent: cueBefore || cueAfter };
}

/**
 * Correct a piece of dictated text by replacing context-appropriate
 * mis-transcriptions of "Solis" with the canonical name. Leaves all
 * other prose untouched.
 *
 * Pure function — easy to unit-test, no side effects, no React deps.
 */
// Product decision: every "solace" (any casing) becomes "Solis", regardless
// of context. The prose-preservation rule (A/B/C above) no longer applies to it.
const ALWAYS_SOLIS_RE = /\bsolace\b/gi;

export function correctSolisDictation(input: string): string {
  if (!input || typeof input !== "string") return input;
  let out = input.replace(ALWAYS_SOLIS_RE, "Solis");

  // We replace iteratively per pattern so each candidate gets a fresh
  // context evaluation against the (possibly already-corrected) string.
  for (const { regex } of CANDIDATE_PATTERNS) {
    // We need positional info, so use exec/replace with a function.
    out = out.replace(regex, (matched, ...args) => {
      // Last two args of String.replace callback are offset and full string.
      const offset = args[args.length - 2] as number;
      const fullText = args[args.length - 1] as string;
      const ctx = _evaluateContext(fullText, offset, offset + matched.length);
      if (!ctx.isolated && !ctx.sentenceStart && !ctx.cueAdjacent) {
        // Conservative path — leave the prose alone.
        return matched;
      }
      // Preserve the original case-shape: if the engine emitted a capitalised
      // token ("Solace"), we keep "Solis" capitalised; if lower ("solace"),
      // we still capitalise to the proper-noun form because "solis" is a
      // proper name.
      return "Solis";
    });
  }
  return out;
}

// Test-only helpers exported so unit tests can introspect.
export const __testing = {
  DIRECT_ADDRESS_CUES,
  CANDIDATE_PATTERNS,
  evaluateContext: _evaluateContext,
};


// ---------------------------------------------------------------------------
// Phase 2b · Item #8 — Custom-tag shield wrapper.
// ---------------------------------------------------------------------------
// Apply the user's voice-custom-tag cache BEFORE the dictation correction
// runs, so proper-noun tags like "Ashwagandha" or "Vitex" survive the
// substitution pass even if a future regex flags them as candidates.
//
// Usage in the chat surface:
//   const tags = await loadCustomTags();
//   const corrected = correctSolisDictationWithTags(rawSpeech, tags);
import { shieldCustomTags, restoreShieldedTokens } from "@/src/lib/voice-custom-tags";

export function correctSolisDictationWithTags(input: string, customTags: string[]): string {
  if (!input || typeof input !== "string") return input;
  if (!customTags || customTags.length === 0) return correctSolisDictation(input);
  const { shielded, tokens } = shieldCustomTags(input, customTags);
  const corrected = correctSolisDictation(shielded);
  return restoreShieldedTokens(corrected, tokens);
}
