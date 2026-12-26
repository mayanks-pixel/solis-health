import React, { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "@/src/lib/i18n";
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Platform,
  Alert,
  Linking,
} from "react-native";
import * as ImagePicker from "expo-image-picker";
import { discardPickedImage, uploadErrorMessage, uploadForm } from "@/src/utils/upload";
import { promptResonanceUpgrade, useResonanceAccess } from "@/src/lib/entitlements";
import {
  KeyboardAvoidingView,
  KeyboardEvents,
} from "react-native-keyboard-controller";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import {
  AudioModule,
  RecordingPresets,
  useAudioRecorder,
  useAudioRecorderState,
} from "expo-audio";
import * as Haptics from "expo-haptics";
import { useFocusEffect, useLocalSearchParams, useRouter } from "expo-router";

import { colors, radius, softShadow } from "@/src/theme";
import { api, ChatMessageT, ArticleStub, req } from "@/src/lib/api";
import { playSolisVoiceMetered } from "@/src/lib/tts-metering";
import { subscriptionApi } from "@/src/lib/subscription";
import CitationChips from "@/src/components/CitationChips";
import VaultAuthorityCards from "@/src/components/VaultAuthorityCards";
import MedicalContextChips from "@/src/components/MedicalContextChips";
import SpeakerButton from "@/src/components/SpeakerButton";
import { SolisHubOrb } from "@/src/components/SolisBrandMark";
import MedicalDisclaimerFooter from "@/src/components/MedicalDisclaimerFooter";
import { correctSolisDictation } from "@/src/lib/voice-correction";
import { parseSuggestions } from "@/src/lib/suggestion-parser";
import SuggestionChips from "@/src/components/SuggestionChips";
import {
  AudioRouteControls,
  getAudioRoute,
  isMutedForRoute,
  reapplyAudioRoute,
  setRecordingActive,
} from "@/src/components/AudioRouteControls";
import { SovereignLadderProvider, SovereignLadderFrame, useLadder } from "@/src/components/SovereignLadder";

const SUGGESTIONS = [
  "How should I train today?",
  "Explain my luteal symptoms",
  "What does my HRV trend mean?",
];

export default function SolisChat() {
  return (
    <SovereignLadderProvider>
      <SolisChatInner />
    </SovereignLadderProvider>
  );
}

function SolisChatInner() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const params = useLocalSearchParams<{ prefill?: string; focus?: string }>();
  const inputRef = useRef<TextInput>(null);
  const { gates, refresh: refreshLadder } = useLadder();
  const t = useT();
  const silentVault = gates.silentVault;
  const [messages, setMessages] = useState<ChatMessageT[]>([]);
  // Chat camera (Resonance): photo read once on the server, never stored.
  const resonanceAccess = useResonanceAccess();
  const [imageBusy, setImageBusy] = useState(false);
  const sendImage = async (source: "camera" | "library") => {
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
      Alert.alert("Access needed", "Allow access to share a photo. Photos are never stored.", [
        { text: "Not now", style: "cancel" },
        { text: "Open Settings", onPress: () => Linking.openSettings() },
      ]);
      return;
    }
    const res =
      source === "camera"
        ? await ImagePicker.launchCameraAsync({ quality: 0.6 })
        : await ImagePicker.launchImageLibraryAsync({ quality: 0.6, mediaTypes: ["images"] });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setImageBusy(true);
    try {
      const r = await uploadForm<{ user_message: ChatMessageT; assistant_message: ChatMessageT }>(
        "/v1/chat/image",
        { uri: a.uri, name: "photo.jpg", type: a.mimeType || "image/jpeg" },
        { text: input.trim() },
      );
      setInput("");
      setMessages((prev) => [...prev, r.user_message, r.assistant_message]);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (msg.includes("402")) promptResonanceUpgrade("Chat Camera Uploads");
      else Alert.alert("Couldn't share photo", uploadErrorMessage(e));
    } finally {
      setImageBusy(false);
      // Zero retention: remove the temporary photo copy from the phone.
      discardPickedImage(a.uri);
      loadPhotoUsage();
    }
  };
  const onPressCamera = () => {
    if (resonanceAccess === null) return; // plan still loading
    if (resonanceAccess === false) {
      promptResonanceUpgrade("Chat Camera Uploads");
      return;
    }
    if (photoUsage && photoUsage.used >= photoUsage.limit) {
      const when = new Date(photoUsage.resetsAt).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
      Alert.alert(
        "Today's chat photos are used",
        `You've shared ${photoUsage.limit} photos with Solis today. Chat photos come back ${when}. Until then, use "Scan a label" in Today's Log, which stays available and saves the details to your timeline.`,
        [
          { text: "OK", style: "cancel" },
          { text: "Open Today's Log", onPress: () => router.push("/log") },
        ],
      );
      return;
    }
    Alert.alert("Share a photo", "Medical letters, lab sheets or symptom photos. Photos are never stored.", [
      { text: "Take photo", onPress: () => void sendImage("camera") },
      { text: "Choose photo", onPress: () => void sendImage("library") },
      { text: "Cancel", style: "cancel" },
    ]);
  };
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [loading, setLoading] = useState(true);
  const [parsing, setParsing] = useState(false);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  // Phase 14d-Final Frontend Activation — zero-latency mic UX.
  // This flips synchronously on tap (before any await), so the button
  // visually transitions to "armed" the exact microsecond the user
  // touches it.  Once expo-audio reports `isRecording: true`, the two
  // flags are coherent — until then `micArmed` carries the visual.
  const [micArmed, setMicArmed] = useState(false);
  // Phase 14d-Final Frontend Activation — always auto-speak Solis replies
  // through the device's native Speech Synthesis (Premium Siri on iOS).
  // Toggleable header button so the user can mute the voice instantly.
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const scrollRef = useRef<ScrollView>(null);
  const currentLocaleRef = useRef<string | null>(null);

  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const recorderState = useAudioRecorderState(recorder);
  // Phase 9 — voice-to-voice: when the most recent user input came from the
  // mic, auto-speak Solis' reply so premium users get a turn-based voice loop.
  const lastInputWasVoiceRef = useRef(false);

  // Phase 12 — track keyboard visibility so the input bar collapses its
  // tab-bar clearance padding when the keyboard is open (otherwise the input
  // sits ~80px above the keyboard with an awkward dead zone).
  useEffect(() => {
    const showSub = KeyboardEvents.addListener("keyboardWillShow", () => {
      setKeyboardOpen(true);
    });
    const hideSub = KeyboardEvents.addListener("keyboardWillHide", () => {
      setKeyboardOpen(false);
    });
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  const load = useCallback(async () => {
    const [m, p] = await Promise.all([api.listMessages(), api.getProfile().catch(() => null)]);
    // Phase 2C — chat auto-reset on new calendar day. If no messages were
    // sent today, the "landing" pristine state should show, not stale
    // conversation from previous days. We soft-hide the timeline in the
    // UI (keeping server history intact so /somatic-notes / PDF export
    // continue to work).
    // Local-date helper (mirrors onboarding.tsx / ProfileDateField.tsx) —
    // avoids UTC drift when the device is in a negative offset past midnight
    // (would otherwise flip the "today" comparison a few hours early/late).
    const _nowD = new Date();
    const todayIso = `${_nowD.getFullYear()}-${String(_nowD.getMonth() + 1).padStart(2, "0")}-${String(_nowD.getDate()).padStart(2, "0")}`;
    const hasToday = (m || []).some((msg) => {
      const at = (msg.created_at || "").slice(0, 10);
      return at === todayIso;
    });
    setMessages(hasToday ? m : []);
    currentLocaleRef.current = p?.locale || null;
  }, []);

  // Phase 2C — manual "New Reflection" reset. Wipes the local view AND
  // clears the persisted thread so the landing state is truly pristine.
  const startNewReflection = useCallback(() => {
    Alert.alert(
      t("solis.newReflectionQ"),
      t("solis.newReflectionBody"),
      [
        { text: "Cancel", style: "cancel" },
        {
          text: t("solis.newReflection"),
          onPress: async () => {
            try {
              await api.clearChat();
            } catch { /* swallow */ }
            setMessages([]);
            setInput("");
          },
        },
      ],
    );
  }, []);

  useEffect(() => {
    (async () => {
      try {
        await load();
      } finally {
        setLoading(false);
      }
    })();
  }, [load]);

  useEffect(() => {
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 50);
  }, [messages.length]);

  // Sprint F — accept a `prefill` deep-link param coming from the Vault
  // "Consult Solis" CTA.  We prime the input box (and focus it) so the
  // user lands inside the chat with the conversation hook already typed,
  // ready to send or extend.
  // Chat camera allowance (Resonance: 2 photos per UTC day).
  const [photoUsage, setPhotoUsage] = useState<{ used: number; limit: number; resetsAt: string } | null>(null);
  const loadPhotoUsage = useCallback(() => {
    req<{ used: { photo: number }; limits: { photo: number }; resets_at: string }>("/v1/usage/today")
      .then((u) => setPhotoUsage({ used: u.used.photo, limit: u.limits.photo, resetsAt: u.resets_at }))
      .catch(() => {});
  }, []);
  useFocusEffect(loadPhotoUsage);

  useFocusEffect(
    useCallback(() => {
      const seed = typeof params.prefill === "string" ? params.prefill.trim() : "";
      if (seed) {
        setInput(seed);
        // Clear the param so leaving + returning to chat doesn't re-fire.
        router.setParams({ prefill: "", focus: "" });
        // Focus on the next tick so the keyboard rises smoothly.
        setTimeout(() => {
          try { inputRef.current?.focus(); } catch { /* ignore */ }
        }, 250);
      }
    }, [params.prefill, router]),
  );


  const send = useCallback(
    async (text: string) => {
      // Sprint 9 — apply the dictation correction filter to text typed or
      // dictated through the native keyboard, BEFORE we serialise it into
      // the message timeline. The function is a no-op for prose that
      // doesn't contain a misheard "Solis" candidate.
      const t = correctSolisDictation(text).trim();
      if (!t || sending) return;
      setInput("");
      // optimistic user bubble
      const tempUser: ChatMessageT = {
        id: `tmp-${Date.now()}`,
        user_id: "me",
        role: "user",
        text: t,
        created_at: new Date().toISOString(),
      };
      setMessages((prev) => [...prev, tempUser]);
      setSending(true);
      try {
        const res = await api.sendChat(t);
        // Sprint C.5 — mirror the user's text turn into today's LogEntry
        // transcript.  Fire-and-forget so chat UX never waits on it.
        void subscriptionApi.appendTranscript({ role: "user", text: t });
        // Stitch the citations onto the persisted assistant message so they
        // survive re-renders and history reloads.
        const assistantWithCitations: ChatMessageT = {
          ...res.assistant_message,
          related_articles: res.related_articles || [],
          vault_cards: res.vault_cards || [],
        };
        // Answers to questions banked while Solis was in Silent Vault, oldest
        // first. They land ABOVE this turn's answer because that is the order
        // they were asked in.
        const catchUp = res.catch_up_messages || [];
        setMessages((prev) => [
          ...prev.filter((m) => m.id !== tempUser.id),
          ...catchUp,
          res.user_message,
          assistantWithCitations,
        ]);
        if (catchUp.length > 0) {
          void refreshLadder();
        }
        // Sprint C.5 — mirror Solis' reply too (without duration_ms yet; the
        // TTS metering layer will record actual playback ms separately).
        if (assistantWithCitations.text) {
          void subscriptionApi.appendTranscript({
            role: "solis",
            text: assistantWithCitations.text,
          });
        }
        // Phase 2C · Batch 3 · Item #1 — Audio route + mute gate. Skip TTS
        // entirely when the user has toggled the "Mute" state in the audio
        // controls; keeps the transcription visible but silences playback.
        // Phase 2C · Batch 6 — Sovereign Ladder also fully suppresses TTS
        // once the user enters Silent Vault (Phase 3).
        const audioRoute = await getAudioRoute();
        // `speak === false` marks a text-only message (catch-up answers). They
        // must never reach TTS: speaking them would bill the user's fresh
        // monthly minutes for questions they asked last month.
        const shouldSuppressTts =
          isMutedForRoute(audioRoute) ||
          !gates.voiceOutputEnabled ||
          assistantWithCitations.speak === false;

        // Phase 13 — voice-to-voice loop.  Sprint C.5 — now uses the metered
        // wrapper which records duration_ms to /api/usage/tts and triggers
        // the soft-paywall sheet when the backend flags it.
        // Phase 2b · Item #8 — strip suggestion markers before TTS so the
        // synthesizer never reads "[[add:supplement:vitex|Chasteberry]]"
        // out loud.  parseSuggestions() returns the cleaned prose.
        const spokenText = assistantWithCitations.text
          ? parseSuggestions(assistantWithCitations.text).clean
          : "";
        // These used to be two branches calling the identical function with
        // the identical arguments, differing only in their condition: the
        // first checked `lastInputWasVoiceRef` and the second `voiceEnabled`.
        // Written as if/else that made `voiceEnabled` an OR rather than an
        // AND -- so whenever the user had spoken, the first branch fired and
        // the mute toggle was never consulted at all. Muting only worked for
        // typed messages, which is not when anyone reaches for it.
        //
        // One condition now. `voiceEnabled` gates every reply; whether the
        // turn began as voice only decides if we speak an unprompted answer.
        if (!shouldSuppressTts && voiceEnabled && spokenText) {
          void playSolisVoiceMetered(
            spokenText,
            currentLocaleRef.current,
          );
        }
        lastInputWasVoiceRef.current = false;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        const isPremium = msg.includes("402") || msg.toLowerCase().includes("premium_required");
        // Never put the raw error in the bubble. It used to be interpolated
        // directly, and when the origin was unreachable the api layer handed
        // over Cloudflare's entire HTML error page -- so the user got screens
        // of markup presented as something Solis had said. api.ts no longer
        // carries a document in an error message, and this no longer prints
        // whatever it is handed either: one belt, one braces.
        //
        // The status is worth distinguishing, because the advice differs. A
        // 5xx is ours and retrying is genuinely the right move; a failed fetch
        // is usually the phone's connection.
        const isServer = /\bAPI 5\d\d\b/.test(msg);
        const isOffline =
          !isServer && /network request failed|failed to fetch|timeout|timed out/i.test(msg);
        setMessages((prev) => [
          ...prev,
          {
            id: `err-${Date.now()}`,
            user_id: "me",
            role: "assistant",
            text: isPremium
              ? "Solis is taking a moment. Your monthly conversation allowance may have been reached — give it a beat, or open Profile to see your Sanctuary status."
              : isOffline
                ? "I could not reach you just now — the connection dropped. Nothing you wrote is lost; try again when you have signal."
                : isServer
                  ? "I could not answer that one — my end was briefly unreachable. Your data is safe, and everything you have logged is untouched. Please try again in a moment."
                  : "Something interrupted me there. Your data is safe — please try again.",
            created_at: new Date().toISOString(),
          },
        ]);
        // The technical detail belongs in the log, not in the conversation.
        console.warn("[solis] chat turn failed:", msg);
      } finally {
        setSending(false);
      }
    },
    [sending, gates.voiceOutputEnabled, refreshLadder]
  );

  const onPressMic = useCallback(async () => {
    // Phase 14d-Final Frontend Activation — INSTANT visual feedback.
    // Flip the micArmed flag SYNCHRONOUSLY so the button transitions
    // before the permission / prepare / record awaits resolve.  This
    // eliminates the 3-5s "is it listening yet?" dead zone.
    const wasRecording = recorderState.isRecording;
    if (!wasRecording) {
      setMicArmed(true);
      lastInputWasVoiceRef.current = true;
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    } else {
      setMicArmed(false);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    }
    try {
      if (wasRecording) {
        // stop and transcribe
        await recorder.stop();
        // Recording left the session in record mode (iOS: earpiece). Restore
        // the user's chosen route before Solis replies.
        setRecordingActive(false);
        await reapplyAudioRoute();
        const uri = recorder.uri;
        if (!uri) return;
        setParsing(true);
        try {
          const { text } = await api.transcribe(uri, "audio/m4a");
          if (text && text.trim().length > 0) {
            // Sprint 9 — context-aware dictation correction. Native speech
            // engines mishear "Solis" as "Solace / solids / so less / ...";
            // we surgically restore the proper noun without breaking prose.
            setInput(correctSolisDictation(text.trim()));
          }
        } catch (e) {
          const msg = e instanceof Error ? e.message : String(e);
          Alert.alert(t("solis.transcribeFailed"), msg);
        } finally {
          setParsing(false);
        }
        return;
      }
      // request permission
      const perm = await AudioModule.requestRecordingPermissionsAsync();
      if (!perm.granted) {
        setMicArmed(false);
        Alert.alert(
          t("solis.micTitle"),
          perm.canAskAgain
            ? t("solis.micBody")
            : t("solis.micSettings")
        );
        return;
      }
      setRecordingActive(true);
      await AudioModule.setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
    } catch (e) {
      setRecordingActive(false);
      setMicArmed(false);
      const msg = e instanceof Error ? e.message : String(e);
      Alert.alert(t("solis.voiceUnavailable"), msg);
    }
  }, [recorder, recorderState.isRecording]);

  // Keep micArmed in sync once expo-audio confirms recording state.
  useEffect(() => {
    if (!recorderState.isRecording && micArmed) {
      // recorder finished naturally
      setMicArmed(false);
    }
  }, [recorderState.isRecording, micArmed]);

  const parseAndLog = useCallback(async () => {
    if (!input.trim()) return;
    setParsing(true);
    try {
      const res = await api.parseLog(input.trim(), true);
      Alert.alert(
        t("solis.loggedToday"),
        `Flow: ${res.flow} · Mood ${res.mood}/5 · Energy ${res.energy}/5 · Pain ${res.pain}/5${
          res.symptoms.length ? `\nSymptoms: ${res.symptoms.join(", ")}` : ""
        }`,
        [{ text: "OK" }]
      );
      setInput("");
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      Alert.alert(t("solis.parseFailed"), msg);
    } finally {
      setParsing(false);
    }
  }, [input]);

  const clearConvo = () => {
    Alert.alert(t("solis.clearQ"), t("solis.clearBody"), [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear",
        style: "destructive",
        onPress: async () => {
          await api.clearChat();
          setMessages([]);
        },
      },
    ]);
  };

  // Combined visual state for the mic button. `micArmed` flips on tap
  // (zero latency); `recorderState.isRecording` is the authoritative
  // recorder state.  Either being true shows the "active waveform" look.
  const recordingVisible = micArmed || recorderState.isRecording;
  // Solis can be speaking through either engine, so stopping has to cover
  // both. Speech.stop() only silences expo-speech -- with the ElevenLabs
  // voice a premium user would tap mute and keep hearing the clip out.
  const stopVoice = () => {
    try { void import("@/src/lib/solis-voice").then(m => m.stopSolisVoice()); } catch {}
    try { void import("@/src/lib/elevenlabs-voice").then(m => m.stopElevenLabsVoice()); } catch {}
  };

  if (loading) {
    return (
      <SafeAreaView style={styles.safe} edges={["top"]}>
        <View style={styles.center}>
          <ActivityIndicator color={colors.primary} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.safe} edges={["top"]}>
      <SovereignLadderFrame>
      <KeyboardAvoidingView
        behavior={Platform.OS === "android" ? "height" : "translate-with-padding"}
        keyboardVerticalOffset={0}
        style={{ flex: 1 }}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.orb} />
            <View>
              <Text style={styles.title}>Solis</Text>
              <Text style={styles.subtitle}>{t("solis.subtitle")}</Text>
            </View>
          </View>
          {messages.length > 0 ? (
            <View style={{ flexDirection: "row", gap: 4 }}>
              <TouchableOpacity
                testID="solis-new-reflection"
                onPress={startNewReflection}
                style={styles.clearBtn}
                accessibilityRole="button"
                accessibilityLabel={t("solis.newReflection")}
              >
                <Ionicons name="add-circle-outline" size={20} color={colors.primary} />
              </TouchableOpacity>
              <TouchableOpacity
                testID="solis-voice-toggle"
                onPress={() => {
                  if (voiceEnabled) stopVoice();
                  setVoiceEnabled((v) => !v);
                }}
                style={styles.clearBtn}
                accessibilityRole="button"
                accessibilityLabel={voiceEnabled ? t("solis.muteVoice") : t("solis.enableVoice")}
              >
                <Ionicons
                  name={voiceEnabled ? "volume-medium-outline" : "volume-mute-outline"}
                  size={18}
                  color={voiceEnabled ? colors.primary : colors.textMuted}
                />
              </TouchableOpacity>
              <TouchableOpacity testID="solis-clear" onPress={clearConvo} style={styles.clearBtn}>
                <Ionicons name="trash-outline" size={16} color={colors.textMuted} />
              </TouchableOpacity>
            </View>
          ) : null}
        </View>

        {/* Sprint E — Medical context chip row (only when active). */}
        <MedicalContextChips compact />

        {/* Phase 2C · Batch 3 · Item #1 — Elegant audio route matrix so users
            can steer Solis's voice to earpiece (default), loudspeaker, or mute.
            The choice holds for the chat session and resets on leaving.
            Compact variant lives beneath the header and next to any medical
            context chips so it's always one tap away without clutter. */}
        <View style={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 8 }}>
          <AudioRouteControls compact />
        </View>

        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.chatScroll}
          showsVerticalScrollIndicator={false}
        >
          {messages.length === 0 ? (
            <View style={styles.emptyState} testID="solis-empty">
              <TouchableOpacity
                testID="solis-orb-mic"
                onPress={onPressMic}
                activeOpacity={0.7}
                accessibilityLabel={t("solis.orbHint")}
              >
                <SolisHubOrb size={148} pulsing={recordingVisible} />
              </TouchableOpacity>
              <View style={styles.tapHintRow}>
                <Ionicons
                  name={recordingVisible ? "radio-outline" : "mic-outline"}
                  size={14}
                  color={colors.primaryDeep}
                />
                <Text style={styles.tapHint}>
                  {recordingVisible ? t("solis.listeningTapStop") : t("solis.tapToSpeak")}
                </Text>
              </View>
              <Text style={styles.emptyTitle}>{t("solis.imHere")}</Text>
              <Text style={styles.emptyText}>{t("solis.intro")}</Text>
              <View style={styles.suggestionRow}>
                {SUGGESTIONS.map((s) => (
                  <TouchableOpacity
                    key={s}
                    testID={`suggest-${s.slice(0, 8)}`}
                    onPress={() => send(s)}
                    style={styles.suggestion}
                    activeOpacity={0.7}
                  >
                    <Text style={styles.suggestionText}>{s}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : (
            messages.map((m) => {
              // Phase 2b · Item #8 — parse Solis's inline suggestion markers
              // out of the visible bubble text. Chips render below the bubble
              // and the TTS layer reads the cleaned prose so the marker is
              // never spoken aloud.
              const parsed = m.role === "assistant"
                ? parseSuggestions(m.text || "")
                : { clean: m.text || "", suggestions: [] };
              return (
                <View key={m.id} testID={`msg-${m.role}`}>
                  <View
                    style={[styles.bubble, m.role === "user" ? styles.bubbleUser : styles.bubbleAssistant]}
                  >
                    <Text style={m.role === "user" ? styles.bubbleUserText : styles.bubbleAssistantText}>{parsed.clean}</Text>
                  </View>
                  {m.role === "assistant" ? (
                    <>
                      {parsed.suggestions.length > 0 ? (
                        <SuggestionChips suggestions={parsed.suggestions} testID={`chips-${m.id}`} />
                      ) : null}
                      <View style={{ alignSelf: "flex-start", maxWidth: "92%", marginBottom: 8, flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <SpeakerButton testID={`tts-${m.id}`} text={parsed.clean} />
                        {m.related_articles && m.related_articles.length > 0 ? (
                          <View style={{ flex: 1 }}>
                            <CitationChips articles={m.related_articles as ArticleStub[]} variant="compact" />
                          </View>
                        ) : null}
                      </View>
                      {m.vault_cards && m.vault_cards.length > 0 ? (
                        <View style={{ alignSelf: "flex-start", maxWidth: "92%", width: "92%", marginBottom: 8 }}>
                          <VaultAuthorityCards cards={m.vault_cards} testID={`vault-cards-${m.id}`} />
                        </View>
                      ) : null}
                    </>
                  ) : null}
                </View>
              );
            })
          )}
          {sending ? (
          <View style={styles.thinkingRow} testID="solis-thinking">
            <View style={[styles.bubble, styles.bubbleAssistant, styles.thinkingBubble]}>
              <View style={styles.dots}>
                <View style={[styles.dot, styles.dotPulse1]} />
                <View style={[styles.dot, styles.dotPulse2]} />
                <View style={[styles.dot, styles.dotPulse3]} />
              </View>
              <Text style={styles.thinkingLabel}>{t("solis.reasoning")}</Text>
            </View>
          </View>
        ) : null}
        </ScrollView>

        {recordingVisible ? (
          <View style={styles.recordingBar} testID="recording-bar">
            <View style={[styles.recordingDot, { opacity: 1 }]} />
            <View style={[styles.recordingDot, { opacity: 0.7, marginLeft: -2 }]} />
            <View style={[styles.recordingDot, { opacity: 0.4, marginLeft: -2 }]} />
            <Text style={styles.recordingText}>{t("solis.listeningTapSend")}</Text>
          </View>
        ) : null}

        {silentVault ? (
          <View style={styles.queuedBanner} testID="solis-queued-banner">
            <Ionicons name="bookmark-outline" size={14} color={colors.textFaint} />
            <Text style={styles.queuedBannerText}>
              {gates.queuedQueries > 0
                ? `Solis is quiet until your allowance resets — ${gates.queuedQueries} question${
                    gates.queuedQueries === 1 ? "" : "s"
                  } saved, and she'll answer ${
                    gates.queuedQueries === 1 ? "it" : "them"
                  } as soon as she's back.`
                : "Solis is quiet until your allowance resets — keep asking, she'll answer every question when she's back."}
            </Text>
          </View>
        ) : null}

        <View
          style={[
            styles.inputBar,
            {
              // The MedicalDisclaimerFooter below now carries the tab-bar
              // clearance (paddingBottom: 80 + insets.bottom).  When the
              // keyboard is open the footer + tab bar slide off-screen, so
              // we only need a thin gap; when closed we still keep ~8px so
              // the input doesn't sit flush against the footer's top border.
              paddingBottom: keyboardOpen ? Math.max(insets.bottom, 8) + 8 : 10,
            },
          ]}
        >
          <TextInput
            ref={inputRef}
            testID="solis-input"
            placeholder={
              silentVault
                ? t("solis.inputPlaceholderQueued")
                : t("solis.inputPlaceholder")
            }
            placeholderTextColor={colors.textFaint}
            value={input}
            onChangeText={setInput}
            style={styles.input}
            multiline
            editable={!parsing}
          />
          <TouchableOpacity
            testID="solis-camera"
            onPress={onPressCamera}
            disabled={parsing || sending || imageBusy}
            style={[styles.iconBtn, photoUsage && photoUsage.used >= photoUsage.limit ? { opacity: 0.4 } : null]}
            accessibilityRole="button"
            accessibilityLabel="Share a photo with Solis"
          >
            {imageBusy ? (
              <ActivityIndicator color={colors.primary} size="small" />
            ) : (
              <Ionicons name="camera-outline" size={20} color={colors.primary} />
            )}
          </TouchableOpacity>
          <TouchableOpacity
            testID="solis-mic"
            onPress={onPressMic}
            disabled={parsing}
            style={[styles.iconBtn, recordingVisible && styles.iconBtnActive]}
            accessibilityRole="button"
            accessibilityLabel={recordingVisible ? t("solis.stopRecording") : t("solis.startVoice")}
            accessibilityState={{ selected: recordingVisible }}
          >
            {parsing ? (
              <ActivityIndicator color={colors.primary} size="small" />
            ) : (
              <Ionicons
                name={recordingVisible ? "radio" : "mic-outline"}
                size={20}
                color={recordingVisible ? colors.bg : colors.primary}
              />
            )}
          </TouchableOpacity>
          {input.trim().length > 0 ? (
            <TouchableOpacity
              testID="solis-parse-log"
              onPress={parseAndLog}
              disabled={parsing || sending}
              style={styles.iconBtn}
            >
              <Ionicons name="bookmark-outline" size={18} color={colors.primary} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            testID="solis-send"
            onPress={() => send(input)}
            disabled={!input.trim() || sending}
            style={[styles.sendBtn, (!input.trim() || sending) && { opacity: 0.4 }]}
          >
            <Ionicons name="arrow-up" size={20} color={colors.bg} />
          </TouchableOpacity>
        </View>
        <MedicalDisclaimerFooter inset={Math.max(insets.bottom, 8) + 80} testID="solis-disclaimer-footer" />
      </KeyboardAvoidingView>
      </SovereignLadderFrame>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  headerLeft: { flexDirection: "row", alignItems: "center", gap: 10 },
  orb: {
    width: 18,
    height: 18,
    borderRadius: 999,
    backgroundColor: colors.primary,
    marginRight: 10,
    ...softShadow({ color: colors.primary, opacity: 0.7, radius: 8, offsetY: 0, elevation: 3 }),
  },
  title: { color: colors.textPrimary, fontSize: 16, fontWeight: "500" },
  subtitle: { color: colors.textMuted, fontSize: 11, letterSpacing: 1 },
  clearBtn: { padding: 8 },
  chatScroll: { padding: 18, gap: 10 },
  bubble: {
    maxWidth: "85%",
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderRadius: 18,
    marginBottom: 8,
  },
  bubbleUser: {
    alignSelf: "flex-end",
    backgroundColor: colors.primary,
    borderBottomRightRadius: 4,
  },
  bubbleAssistant: {
    alignSelf: "flex-start",
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.border,
    borderBottomLeftRadius: 4,
  },
  bubbleUserText: { color: colors.bg, fontSize: 14, lineHeight: 20, fontWeight: "500" },
  bubbleAssistantText: { color: colors.textPrimary, fontSize: 14, lineHeight: 22, fontWeight: "400" },
  emptyState: { alignItems: "center", paddingTop: 24, paddingHorizontal: 12 },
  tapHintRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 14,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.borderStrong,
    backgroundColor: "rgba(212,175,55,0.08)",
  },
  tapHint: {
    color: colors.primaryDeep,
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    fontWeight: "600",
  },
  bigOrb: {
    width: 72,
    height: 72,
    borderRadius: 999,
    backgroundColor: colors.primary,
    ...softShadow({ color: colors.primary, opacity: 0.55, radius: 26, offsetY: 0, elevation: 10 }),
    marginBottom: 24,
  },
  emptyTitle: { color: colors.textPrimary, fontSize: 26, fontWeight: "300", marginBottom: 10, letterSpacing: -0.4 },
  emptyText: { color: colors.textMuted, fontSize: 14, lineHeight: 21, textAlign: "center", maxWidth: 320 },
  suggestionRow: { marginTop: 24, gap: 8, alignSelf: "stretch" },
  suggestion: {
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  suggestionText: { color: colors.textPrimary, fontSize: 13 },
  dots: { flexDirection: "row", gap: 4, paddingVertical: 4 },
  dot: { width: 6, height: 6, borderRadius: 999, backgroundColor: colors.primary },
  dotPulse1: { opacity: 1 },
  dotPulse2: { opacity: 0.65 },
  dotPulse3: { opacity: 0.35 },
  thinkingRow: { alignSelf: "flex-start" },
  thinkingBubble: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 9,
    paddingHorizontal: 14,
  },
  thinkingLabel: {
    color: colors.textMuted,
    fontSize: 12.5,
    letterSpacing: 0.2,
    fontStyle: "italic",
  },
  recordingBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 18,
    paddingVertical: 8,
    backgroundColor: "rgba(212,175,55,0.08)",
    borderTopWidth: 1,
    borderTopColor: colors.borderStrong,
  },
  recordingDot: { width: 8, height: 8, borderRadius: 999, backgroundColor: colors.terracotta },
  recordingText: { color: colors.textMuted, fontSize: 12, marginLeft: 6 },
  inputBar: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 8,
    paddingHorizontal: 14,
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: colors.border,
    backgroundColor: colors.bg,
  },
  input: {
    flex: 1,
    backgroundColor: colors.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    color: colors.textPrimary,
    maxHeight: 120,
    fontSize: 14,
  },
  queuedBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingBottom: 6,
  },
  queuedBannerText: {
    flex: 1,
    color: colors.textFaint,
    fontSize: 12,
    lineHeight: 16,
  },
  inputBlurred: {
    // Phase 2C · Batch 6 — Silent Vault visual state. The field is disabled
    // and rendered with a soft frosted look to signal "voice + logging only".
    opacity: 0.55,
    backgroundColor: colors.surfaceAlt,
    color: colors.textFaint,
  },
  iconBtn: {
    width: 44,
    height: 44,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface,
  },
  iconBtnActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  sendBtn: {
    width: 44,
    height: 44,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.primary,
  },
});
