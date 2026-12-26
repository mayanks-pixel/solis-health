/**
 * Label scanner: photo of a supplement / medicine / prescription label.
 * The photo is sent once, read in server memory and discarded -- nothing is
 * stored. Solis then asks whether the item is hers before any text note is
 * saved.
 */
import React, { useState } from "react";
import { ActivityIndicator, Alert, Image, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import * as ImagePicker from "expo-image-picker";
import { useRouter } from "expo-router";

import { discardPickedImage, uploadErrorMessage, uploadForm } from "@/src/utils/upload";
import { req } from "@/src/lib/api";
import { colors, radius } from "@/src/theme";

interface ScanResult {
  item_name: string;
  kind: string;
  brand?: string | null;
  dose?: string | null;
  summary: string;
}

export default function ScanScreen() {
  const router = useRouter();
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ScanResult | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<"mine" | "curious" | null>(null);

  const pick = async (source: "camera" | "library") => {
    const perm =
      source === "camera"
        ? await ImagePicker.getCameraPermissionsAsync()
        : await ImagePicker.getMediaLibraryPermissionsAsync();
    let granted = perm.granted;
    if (!granted && perm.canAskAgain) {
      granted = (
        source === "camera"
          ? await ImagePicker.requestCameraPermissionsAsync()
          : await ImagePicker.requestMediaLibraryPermissionsAsync()
      ).granted;
    }
    if (!granted) {
      Alert.alert(
        source === "camera" ? "Camera needed" : "Photos needed",
        "Allow access to scan a label. The photo is never stored.",
        [{ text: "Not now", style: "cancel" }, { text: "Open Settings", onPress: () => Linking.openSettings() }],
      );
      return;
    }
    const res =
      source === "camera"
        ? await ImagePicker.launchCameraAsync({ quality: 0.6 })
        : await ImagePicker.launchImageLibraryAsync({ quality: 0.6, mediaTypes: ["images"] });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setPreview(a.uri);
    setResult(null);
    setAnswer(null);
    setBusy(true);
    try {
      const r = await uploadForm<{ result: ScanResult; ownership_question: string }>("/v1/vision/scan", {
        uri: a.uri,
        name: "label.jpg",
        type: a.mimeType || "image/jpeg",
      });
      setResult(r.result);
      setQuestion(r.ownership_question);
    } catch (e) {
      Alert.alert("Scan failed", uploadErrorMessage(e));
    } finally {
      setBusy(false);
      // Drop the local preview reference and the temporary file once read.
      setPreview(null);
      discardPickedImage(a.uri);
    }
  };

  const confirm = async (ownership: "mine" | "curious") => {
    if (!result) return;
    setBusy(true);
    try {
      await req("/v1/vision/confirm", { method: "POST", body: JSON.stringify({ ownership, ...result }) });
      setAnswer(ownership);
    } catch (e) {
      Alert.alert("Couldn't save", e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const askSolis = () => {
    if (!result) return;
    router.push({
      pathname: "/(tabs)/solis",
      params: {
        prefill: `[Scan] I scanned a ${result.kind} label: ${result.item_name}${result.dose ? ` (${result.dose})` : ""}. ${
          result.summary
        } ${answer === "mine" ? "I'm taking this myself." : "I'm just curious about it."} What should I know?`,
      },
    });
  };

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      <View style={styles.header}>
        <TouchableOpacity testID="scan-close" onPress={() => router.back()} style={styles.close}>
          <Text style={styles.link}>Close</Text>
        </TouchableOpacity>
        <Text style={styles.title}>Scan a label</Text>
        <View style={styles.close} />
      </View>
      <ScrollView contentContainerStyle={styles.body}>
        <Text style={styles.muted}>
          Photos are read once and deleted straight away — nothing is stored. Solis never recommends brands and
          always defers to your prescriber on medicines.
        </Text>
        <View style={styles.row}>
          <TouchableOpacity testID="scan-camera" style={styles.btn} onPress={() => pick("camera")} disabled={busy}>
            <Text style={styles.btnText}>Take photo</Text>
          </TouchableOpacity>
          <TouchableOpacity testID="scan-library" style={styles.btn} onPress={() => pick("library")} disabled={busy}>
            <Text style={styles.btnText}>Choose photo</Text>
          </TouchableOpacity>
        </View>
        {preview ? <Image source={{ uri: preview }} style={styles.preview} /> : null}
        {busy ? <ActivityIndicator color={colors.primary} /> : null}
        {result ? (
          <View style={styles.card} testID="scan-result">
            <Text style={styles.item}>{result.item_name}</Text>
            <Text style={styles.muted}>
              {[result.kind, result.dose].filter(Boolean).join(" · ")}
            </Text>
            <Text style={styles.summary}>{result.summary}</Text>
            {answer === null ? (
              <>
                <Text style={styles.question} testID="scan-question">Solis: {question}</Text>
                <View style={styles.row}>
                  <TouchableOpacity testID="scan-mine" style={styles.btn} onPress={() => confirm("mine")} disabled={busy}>
                    <Text style={styles.btnText}>I&apos;m taking it</Text>
                  </TouchableOpacity>
                  <TouchableOpacity testID="scan-curious" style={styles.btn} onPress={() => confirm("curious")} disabled={busy}>
                    <Text style={styles.btnText}>Just curious</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <>
                <Text style={styles.muted} testID="scan-saved-state">
                  {answer === "mine" ? "Saved as a text note on your account (no photo kept)." : "Nothing saved."}
                </Text>
                <TouchableOpacity testID="scan-ask-solis" style={styles.btn} onPress={askSolis}>
                  <Text style={styles.btnText}>Ask Solis about this</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, minHeight: 52 },
  close: { minWidth: 60, minHeight: 44, justifyContent: "center" },
  link: { color: colors.primaryDeep, fontWeight: "600" },
  title: { color: colors.textPrimary, fontSize: 17, fontWeight: "700" },
  body: { padding: 16, gap: 16 },
  muted: { color: colors.textMuted, fontSize: 13, lineHeight: 18 },
  row: { flexDirection: "row", gap: 10 },
  btn: {
    flex: 1,
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  btnText: { color: colors.primaryDeep, fontWeight: "700" },
  preview: { width: "100%", height: 200, borderRadius: 12 },
  card: { backgroundColor: colors.surface, borderRadius: 14, padding: 16, gap: 10, borderWidth: 1, borderColor: colors.border },
  item: { color: colors.textPrimary, fontSize: 17, fontWeight: "700" },
  summary: { color: colors.textPrimary, fontSize: 14, lineHeight: 20 },
  question: { color: colors.primaryDeep, fontSize: 14, fontWeight: "600" },
});
