/**
 * Multipart upload that works on a real phone and on web.
 * Native: append the file as { uri, name, type } and send it with
 * XMLHttpRequest, React Native's own uploader, which streams the file from
 * disk. Never turn it into a Blob first: on iOS/Hermes,
 * `new Blob([ArrayBuffer])` throws "Creating blobs from 'ArrayBuffer' and
 * 'ArrayBufferView' are not supported".
 * Web: append the blob fetched from the object URL.
 * Content-Type is never set by hand, so the multipart boundary is filled in.
 */
import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";

import { V2, authHeaders, getUserId, uploadContext, applyResponseState } from "@/src/lib/api";
import { legacyErrorText } from "@/src/lib/v2-routes";

// The app's upload paths -> backend-v2.
const V2_UPLOAD: Record<string, string> = {
  "/v1/vision/scan": "/solis/scan",
  "/v1/chat/image": "/solis/chat-image",
  "/v1/voice-log": "/solis/voice-log",
};

type UploadFile = { uri: string; name: string; type: string };

export async function uploadForm<T>(
  path: string,
  file: UploadFile,
  fields: Record<string, string> = {},
): Promise<T> {
  const form = new FormData();
  if (Platform.OS === "web") {
    form.append(fileFieldName(path), await (await fetch(file.uri)).blob(), file.name);
  } else {
    // React Native's FormData accepts this file-part shape natively.
    form.append(fileFieldName(path), file as unknown as Blob);
  }
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  const v2Path = V2_UPLOAD[path] ?? path;
  const auth = await authHeaders();
  const uid = await getUserId();
  // The phone's data rides inside this upload as the `phone` form field, is
  // used once in memory, and what changed comes back to be saved here.
  form.append("phone", await uploadContext(uid, v2Path));
  const url = `${V2}${v2Path}`;
  const headers: Record<string, string> = { ...auth };

  const { status, text } =
    Platform.OS === "web" ? await sendWithFetch(url, headers, form) : await sendWithXhr(url, headers, form);
  if (status < 200 || status >= 300) {
    throw new Error(`API ${status}: ${legacyErrorText(text).slice(0, 500)}`);
  }
  return applyResponseState<T>(uid, JSON.parse(text));
}

async function sendWithFetch(url: string, headers: Record<string, string>, form: FormData) {
  const res = await fetch(url, { method: "POST", headers, body: form });
  return { status: res.status, text: await res.text().catch(() => "") };
}

function sendWithXhr(url: string, headers: Record<string, string>, form: FormData): Promise<{ status: number; text: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.onload = () => resolve({ status: xhr.status, text: xhr.responseText || "" });
    xhr.onerror = () => reject(new Error("Network request failed"));
    xhr.ontimeout = () => reject(new Error("Upload timed out"));
    xhr.timeout = 120000;
    xhr.send(form);
  });
}

/** Human message from an uploadForm error ("API 429: {detail...}"). */
export function uploadErrorMessage(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e);
  const m = msg.match(/^API \d+: (.*)$/s);
  if (m) {
    try {
      const detail = JSON.parse(m[1]).detail;
      if (detail && typeof detail === "object" && detail.message) return String(detail.message);
    } catch {
      /* not JSON (body may be truncated) */
    }
  }
  if (msg.includes("daily_limit")) return "You've used today's allowance. It resets at midnight UK time.";
  return msg;
}

function fileFieldName(path: string): string {
  return path.includes("vision") || path.includes("image") ? "image" : "audio";
}

/** Zero local retention: deletes the app's own temporary copy of a picked or
 * captured photo once it has been sent. Only files inside Solis's cache are
 * touched, never the original in her photo library. */
export function discardPickedImage(uri: string | undefined | null): void {
  if (!uri || Platform.OS === "web") return;
  try {
    if (!uri.startsWith(Paths.cache.uri)) return;
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    /* already gone */
  }
}
