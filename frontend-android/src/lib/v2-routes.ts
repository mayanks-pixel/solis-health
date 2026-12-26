/**
 * The app's calls -> backend-v2 (`/v2`).
 *
 * The screens still call the paths they always did (`req("/profile")`,
 * `req("/logs?days=60")` ...). This table turns each one into the v2 call:
 * the v2 path and method, the JSON body v2 expects, and whether the phone's
 * own data travels with it. Endpoints that work on health data are POSTs with
 * `{"phone": {profile, collections}, ...fields}` and answer
 * `{"data", "changes"}`; `api.ts` sends the data and saves the changes.
 *
 * Pure (no React Native imports) so it can be tested against a running v2.
 */

export type ContextMode = "default" | "chat" | "full";

export interface V2Call {
  method: "GET" | "POST" | "PATCH" | "DELETE";
  /** Path under /v2, with its query string when it has one. */
  path: string;
  /** JSON fields sent besides `phone` (or the whole body when phone is false). */
  body?: Record<string, unknown>;
  /** Carry the phone's data and save the `changes` that come back. */
  phone: boolean;
  /** How much history travels (phone calls only). */
  mode?: ContextMode;
  /** Reshape v2's answer into what the screen expects. */
  unwrap?: (data: any) => any;
  /** Answered on the phone, no request. */
  local?: () => unknown;
}

export interface CallContext {
  appLanguage?: string;
  locationSharing?: "1" | "0" | null;
}

function parse(fullPath: string): { path: string; q: Record<string, string> } {
  const i = fullPath.indexOf("?");
  const path = i < 0 ? fullPath : fullPath.slice(0, i);
  const q: Record<string, string> = {};
  if (i >= 0) {
    for (const part of fullPath.slice(i + 1).split("&")) {
      if (!part) continue;
      const [k, v = ""] = part.split("=");
      q[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, " "));
    }
  }
  return { path, q };
}

function int(v: string | undefined): number | undefined {
  if (v === undefined || v === "") return undefined;
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : undefined;
}

function clean(o: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
  return out;
}

const phone = (path: string, body: Record<string, unknown> = {}, mode?: ContextMode): V2Call => ({
  method: "POST", path, body: clean(body), phone: true, mode,
});
const plain = (method: V2Call["method"], path: string, body?: Record<string, unknown>): V2Call => ({
  method, path, body, phone: false,
});

/** Products sold on Google Play (via RevenueCat). */
const IAP_PRODUCTS = [
  { product_id: "solis_companion_499", tier: "companion", price_gbp: 4.99 },
  { product_id: "solis_resonance_999", tier: "resonance", price_gbp: 9.99 },
];

/**
 * Translate one app call. Returns null for a path v2 does not have, so the
 * caller fails loudly instead of sending it somewhere wrong.
 */
export function toV2(method: string, fullPath: string, bodyText: string | null | undefined, ctx: CallContext = {}): V2Call | null {
  const m = (method || "GET").toUpperCase();
  const { path, q } = parse(fullPath);
  let body: any = {};
  if (bodyText) {
    try {
      body = JSON.parse(bodyText);
    } catch {
      body = {};
    }
  }
  let r: RegExpMatchArray | null;

  // ---- profile -------------------------------------------------------------
  if (path === "/profile" && m === "GET") return phone("/profile/get");
  if (path === "/profile" && m === "PUT") return phone("/profile/save", { profile: body });
  if (path === "/profile/additions" && m === "POST") return phone("/profile/additions", { addition: body });
  if (path === "/profile/medical-context") return phone("/profile/medical-context");
  if (path === "/profile/reset" && m === "DELETE") return phone("/profile/reset");

  // ---- logs, biometrics, steps ----------------------------------------------
  if (path === "/logs" && m === "GET") return phone("/logs/list", { days: int(q.days) });
  if (path === "/logs" && m === "POST") return phone("/logs/save", { log: body });
  if (path === "/logs/transcript" && m === "POST") return phone("/logs/transcript/append", { turn: body });
  if ((r = path.match(/^\/logs\/(\d{4}-\d{2}-\d{2})\/transcript$/))) return phone("/logs/transcript/get", { date: r[1] });
  if ((r = path.match(/^\/logs\/(\d{4}-\d{2}-\d{2})$/)) && m === "GET") return phone("/logs/get", { date: r[1] });
  if (path === "/biometrics") return phone("/biometrics/list", { days: int(q.days) });
  if (path === "/activity") return phone("/activity/list", { days: int(q.days) });
  if (path === "/health/sync" && m === "POST") return phone("/health/merge", { rows: body.rows ?? [] });

  // ---- cycle, protocols ------------------------------------------------------
  if (path === "/cycle/summary") return phone("/cycle/summary");
  if (path === "/cycle/length-estimate") return phone("/cycle/length-estimate");
  if (path === "/cycle/forecast") return phone("/cycle/forecast", { horizon: int(q.horizon) });
  if (path === "/briefing" || path === "/briefing/today") return phone("/briefing");
  if (path === "/insights/protocols") return phone("/protocols/phase");

  // ---- Solis ----------------------------------------------------------------
  if (path === "/solis/chat" && m === "POST") {
    return phone("/solis/chat", {
      text: body.text,
      local_date: body.local_date,
      app_language: ctx.appLanguage,
      location_sharing: ctx.locationSharing == null ? undefined : ctx.locationSharing === "1",
    }, "chat");
  }
  if (path === "/solis/messages" && m === "GET") return phone("/solis/messages", { limit: int(q.limit) });
  if (path === "/solis/messages" && m === "DELETE") return phone("/solis/messages/clear");
  if (path === "/solis/queued") return phone("/solis/queued");
  if (path === "/solis/opening") return phone("/solis/opening");
  if (path === "/solis/intro") return plain("GET", "/solis/intro");
  if (path === "/solis/parse-log" && m === "POST") {
    return phone("/solis/parse-log", { text: body.text, save: q.save === "true" || body.save === true });
  }
  if (path === "/somatic-notes") return phone("/solis/notes", {}, "full");
  if ((r = path.match(/^\/somatic-notes\/(\d{4}-\d{2}-\d{2})$/))) return phone("/solis/notes/get", { day: r[1] }, "full");
  if (path === "/v1/vision/confirm" && m === "POST") return phone("/solis/scan/confirm", { confirm: body });

  // ---- Vault (no personal data) ------------------------------------------------
  if (path === "/vault/count") {
    return { ...plain("GET", "/vault/articles"), unwrap: (d) => d?.counts ?? {} };
  }
  if (path === "/vault/articles" || /^\/vault\/articles\/[^/]+$/.test(path)) return plain("GET", path);
  if (path === "/vault/protocols/log" && m === "POST") return phone("/vault/protocols/log", { entry: body });
  if (path === "/vault/protocols/log/recent") return phone("/vault/protocols/log/recent", { limit: int(q.limit) });
  if (path === "/vault/protocols" || /^\/vault\/protocols\/[^/]+$/.test(path)) return plain("GET", path);
  if (path === "/vault/authorities") {
    // v2 pages with an opaque cursor (today the offset) instead of `offset`.
    const p = new URLSearchParams();
    for (const k of ["category", "block", "q", "limit"]) if (q[k]) p.set(k, q[k]);
    if (q.offset && q.offset !== "0") p.set("cursor", q.offset);
    const s = p.toString();
    const offset = int(q.offset) ?? 0;
    return {
      ...plain("GET", "/vault/authorities" + (s ? "?" + s : "")),
      unwrap: (d) => {
        if (!d || typeof d !== "object") return d;
        const { next_cursor, ...rest } = d;
        return { ...rest, offset, has_more: rest.has_more ?? !!next_cursor };
      },
    };
  }
  if (path.startsWith("/vault/")) return plain("GET", path);

  // ---- environment ----------------------------------------------------------------
  if (path === "/environment/sample" && m === "POST") return phone("/environment/sample", { sample: body });
  if (path === "/environment/today") return phone("/environment/today");
  if (path === "/environment/history") return phone("/environment/history", { days: int(q.days) });

  // ---- usage, voice ------------------------------------------------------------------
  if (path === "/usage/status") return plain("GET", "/usage");
  if (path === "/v1/usage/today") return plain("GET", "/usage/today");
  if (path === "/usage/tts" && m === "POST") return plain("POST", "/usage/tts", body);
  if (path === "/usage/trial-claim" && m === "POST") return plain("POST", "/usage/trial-claim", body);
  if ((r = path.match(/^\/usage\/voice\/(start|beat|end)$/)) && m === "POST") {
    return plain("POST", "/usage/voice", { action: r[1], ...body });
  }
  if (path === "/sovereign-ladder/status") return phone("/usage/ladder");
  if (path === "/sovereign-ladder/ping" && m === "POST") return phone("/usage/ladder/ping", { seconds: body.seconds ?? 0 });
  if (path === "/voice/synthesize" && m === "POST") return plain("POST", "/voice/speak", { text: body.text });

  // ---- report ---------------------------------------------------------------------------
  if (path === "/export/history-log.pdf") {
    return phone("/export/report.pdf", { sections: q.sections || undefined, days: int(q.days), start: q.start, end: q.end }, "full");
  }

  // ---- account, plans ---------------------------------------------------------------------
  if (path === "/backup/key" && m === "POST") return plain("POST", "/backup/key");
  if (path === "/auth/logout" && m === "POST") return plain("POST", "/auth/logout");
  if (path === "/account" && m === "DELETE") return plain("DELETE", "/me");
  if (path === "/billing/status") return plain("GET", "/billing/status");
  if (path === "/subscription/tiers") {
    return { ...plain("GET", "/billing/status"), unwrap: (d) => ({ tiers: d?.plans ?? [] }) };
  }
  if (path === "/iap/status") {
    return {
      ...plain("GET", "/billing/status"),
      unwrap: (d) => ({
        subscription: d?.subscription ? { ...d.subscription, provider: "google_play" } : null,
      }),
    };
  }
  if (path === "/iap/config") {
    return {
      ...plain("GET", "/billing/status"),
      // Static on Android: Play via RevenueCat, Sovereign not sold.
      local: () => ({ products: IAP_PRODUCTS, apple_configured: false, google_configured: true, sovereign_locked: true }),
    };
  }

  return null;
}

/**
 * v2 errors are {"error": {code, message, detail?, ...}}. Screens match on the
 * old {"detail": ...} body (premium_required, daily_limit, upgrade_required),
 * so the text is rebuilt in that shape, keeping v2's code alongside.
 */
export function legacyErrorText(bodyText: string): string {
  let j: any;
  try {
    j = JSON.parse(bodyText);
  } catch {
    return bodyText;
  }
  const err = j && typeof j === "object" ? j.error : null;
  if (!err || typeof err !== "object") return bodyText;
  const { code, message, detail, ...extra } = err;
  if (detail !== undefined) return JSON.stringify({ detail, code });
  if (code === "upgrade_required" || Object.keys(extra).length) {
    return JSON.stringify({ detail: { code, message, ...extra }, code });
  }
  return JSON.stringify({ detail: message ?? code, code });
}

/** v2 code of an error body ("unauthorized", "rate_limited" ...), if any. */
export function errorCode(bodyText: string): string | null {
  try {
    const j = JSON.parse(bodyText);
    return j?.error?.code ? String(j.error.code) : null;
  } catch {
    return null;
  }
}

/** Keep only the collections an endpoint declared (unknown endpoint: all). */
export function pickCollections(
  ctx: { profile: unknown; collections: Record<string, unknown[]> },
  wanted: string[] | undefined,
): { profile: unknown; collections: Record<string, unknown[]> } {
  if (!wanted) return ctx;
  const collections: Record<string, unknown[]> = {};
  for (const c of wanted) if (ctx.collections[c]) collections[c] = ctx.collections[c];
  return { profile: ctx.profile, collections };
}
