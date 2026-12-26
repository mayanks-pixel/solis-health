/**
 * The one way to produce the 90-day Statistical History Log PDF, used by
 * Insights, Profile and Vault.
 *
 * The phone's history travels inside the download request itself
 * (`fetchLocal`). It used to be staged on the server first and fetched with
 * a one-time token; when the download reached a different server copy, or
 * the token had already been used, the server answered 410.
 */
import { Platform, Alert } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";

import { api, fetchLocal } from "@/src/lib/api";

export interface ExportHistoryPdfOptions {
  /** Optional section filter passed through to the backend. */
  sections?: string[];
  /** Optional report window (Insights range picker). */
  range?: { days?: number; start?: string; end?: string };
  /** Title shown on the native share sheet. */
  dialogTitle?: string;
  /** Called with a human-readable message when the export cannot complete. */
  onError?: (message: string) => void;
}

/** Downloads the PDF and hands it to the share sheet. True when it reached the user. */
export async function exportHistoryPdf(opts: ExportHistoryPdfOptions = {}): Promise<boolean> {
  const { sections, range, dialogTitle = "SOLIS · 90-day history", onError } = opts;
  const fail = (msg: string) => {
    if (onError) onError(msg);
    else Alert.alert("Export failed", msg);
    return false;
  };

  try {
    const res = await fetchLocal(api.historyLogPath(sections, range), {
      headers: { Accept: "application/pdf" },
    });
    if (!res.ok) return fail(`Server returned ${res.status}`);
    const type = res.headers.get("content-type") ?? "";
    if (!type.includes("application/pdf")) {
      return fail("The export came back without your data. Please reopen the app and try again.");
    }

    if (Platform.OS === "web") {
      const blobUrl = URL.createObjectURL(await res.blob());
      const w: any = globalThis;
      if (w.window?.open) w.window.open(blobUrl, "_blank");
      return true;
    }

    const dest = new File(Paths.cache, `solis-history-${Date.now()}.pdf`);
    dest.create();
    dest.write(new Uint8Array(await res.arrayBuffer()));

    if (await Sharing.isAvailableAsync()) {
      await Sharing.shareAsync(dest.uri, {
        mimeType: "application/pdf",
        dialogTitle,
        UTI: "com.adobe.pdf",
      });
    } else {
      Alert.alert("Downloaded", `PDF saved to:\n${dest.uri}`);
    }
    return true;
  } catch (e) {
    return fail(e instanceof Error ? e.message : "Could not download your history PDF. Try again.");
  }
}
