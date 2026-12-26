// Compliance & Policy hub: Privacy Policy, Terms of Service and User
// Agreement, Refund/Cancellation/Dispute Policy, plus Support Contacts.
//
// The wording below is the owner-approved legal text, reproduced verbatim
// (English is the governing version; England & Wales law). It is fixed here,
// not fetched, so it is always readable offline and can't change mid-flight.
//
// Operating legal entity: Matthew Davis, trading as Solis and Philosophy
// First, London and Kent, United Kingdom.
import React, { useState } from "react";
import { Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { useT } from "@/src/lib/i18n";
import { useVaultCount, withVaultCount } from "@/src/lib/vault-count";
import ScreenChrome from "@/src/components/ScreenChrome";
import { colors, radius } from "@/src/theme";

export const SUPPORT_EMAIL = "worldwidehealthmatters@live.co.uk";
export const SUPPORT_WEBSITE = "https://sites.google.com/view/solis-app-help/home";

type Panel = "privacy" | "terms" | "refund";
type Block = { label?: string; paras?: string[]; bullets?: string[] };

const PANEL_LABELS: Record<Panel, string> = { privacy: "Privacy", terms: "Terms", refund: "Refund" };

const INTRO = [
  `Welcome to Solis - Cycle Sanctuary Support. If you have any questions, need assistance, or require account support, please reach out to us at: ${SUPPORT_EMAIL} or visit our website at: ${SUPPORT_WEBSITE}. We aim to respond to all inquiries within 24–48 hours.`,
];

const LEGAL_COMPLIANCE = [
  "Solis and Philosophy First are trading names of Matthew Davis, operating in London and Kent, United Kingdom.",
];

const PRIVACY: { header: string; lede: string[]; blocks: Block[] } = {
  header: "PRIVACY POLICY",
  lede: [
    "Your privacy is the primary pillar of the Solis application architecture. We do not participate in commercial data brokering or commercialize your private lifestyle history.",
  ],
  blocks: [
    {
      label: "1. ZERO KNOWLEDGE LOCAL ARCHITECTURE",
      paras: [
        "Solis operates on a localized framework. Your biometrics, entries, lifestyle tracking logs, and personal chat history are stored directly on your personal mobile device. We do not transmit, analyze, or sell your intimate wellness data to third-party advertisers or centralized cloud mining.",
      ],
    },
    {
      label: "2. PAYMENT PROCESSING SECURITY & PLATFORM TERMS",
      paras: [
        "Financial transactions and premium subscription purchases are processed externally via secure, PCI-compliant payment gateways, including Apple StoreKit 2 and Google Play Billing. Solis does not store your credit card details or full banking numbers on local servers.",
        "Auto-renewing subscriptions processed via Apple In-App Purchase or Google Play In-App Billing are managed directly through your Apple ID Account Settings or Google Play Account Settings, respectively. Subscriptions are governed by Apple's Standard End User License Agreement (EULA) or Google Play Terms of Service as applicable to your operating system platform.",
      ],
    },
    {
      label: "3. CAMERA USAGE AND LABEL SCANNING",
      paras: [
        "Solis provides an optional label scanning and camera feature that allows users to capture photos of supplement packaging, food items, or document labels to extract product details such as supplement name, brand, and dosage. Photos taken with the in-app camera are processed transiently to extract details or process image inputs into logs. Image files are stored locally on your device or vaulted cloud storage under your explicit consent, and are never shared or sold to third parties. Under our Resonance Tier Fair Usage Policy, camera photo uploads and label scans share a combined cap of up to 2 photo uploads per day total.",
      ],
    },
    {
      label: "4. VOICE LOGGING AND AUDIO PROCESSING",
      paras: [
        "Solis offers a voice-logging feature to convert spoken notes into symptom and reflection summaries. Audio clips recorded via microphone permissions are processed securely to transcribe speech to text. Audio clips recorded for logging purposes are converted to text and immediately deleted or stored in your local encrypted vault. Audio recordings are not permanently saved on public servers, analyzed for biometric identification, or shared with third parties. Under our Resonance Tier Fair Usage Policy, voice note logging is capped at a maximum of 10 voice note logs per day, with each note limited to a maximum duration of 20 seconds.",
      ],
    },
    {
      label: "5. HEALTH AND BIOMETRIC FRAMEWORKS (APPLE HEALTHKIT & GOOGLE HEALTH CONNECT)",
      paras: [
        "Solis accesses and syncs with native health frameworks—including Apple Health (Apple HealthKit) on iOS and Google Health Connect on Android—only with your explicit permission. Health data including cycle tracking, symptoms, heart rate variability, and resting heart rate is used exclusively to provide in-app cycle sanctuary insights, calculate personal baseline averages, and render somatic trend charts. Solis does not share, sell, or use HealthKit, Google Health Connect, or related health metrics for advertising, marketing, or third-party tracking purposes.",
      ],
    },
    {
      label: "6. CUSTOMER SERVICE AND SUPPORT CONTACTS",
      paras: [
        "For any account inquiries, technical support, billing clarifications, or refund requests, please contact us through our official support channels:",
        `Email: ${SUPPORT_EMAIL}`,
        `Website: ${SUPPORT_WEBSITE}`,
      ],
    },
    {
      label: "7. ACADEMIC CITATIONS, PROFESSIONAL ATTRIBUTION, AND INTELLECTUAL PROPERTY NOTICE",
      paras: [
        "Solis references peer-reviewed medical research, clinical studies, board-certified specialist protocols, and published literature to provide context for its {activeVaultCount}-Specialist Vault Matrix and scientific summaries. All names, research titles, and study findings cited within the application are used strictly for referential, educational, and attribution purposes under applicable design and fair use principles. Mention of specific health professionals, researchers, or their parent institutions or published works does not imply endorsement, sponsorship, or direct partnership with Solis or its parent entity.",
        `Solis respects the intellectual property rights of third-party academic literature, peer-reviewed journals, and external medical research. If you are a copyright holder, author, or cited professional and have questions, feedback, or requests regarding the attribution or presentation of your work within Solis, please contact our support team at ${SUPPORT_EMAIL} for immediate review.`,
      ],
    },
  ],
};

const TERMS: { header: string; blocks: Block[] } = {
  header: "TERMS OF SERVICE AND USER AGREEMENT",
  blocks: [
    {
      label: "1. DESCRIPTION OF SERVICES AND MEDICAL DISCLAIMER",
      paras: [
        "Solis is a premium wellness and lifestyle digital application designed to provide structured data logging, cycle tracking metrics, baseline cycle estimations, and educational research content. Solis provides educational and lifestyle tracking utilities only. It does not provide medical advice, diagnosis, or treatment recommendations. The daily toggles (including HRT and Surgical Menopause modes), biological override toggles, and Specialist Vault Matrix research cards are for informational and self-tracking purposes only. Always consult a qualified medical professional regarding any health conditions, medical symptoms, or changes to medication and hormone replacement regimes.",
      ],
    },
    {
      label: "2. SUBSCRIPTIONS AND FAIR USAGE POLICY",
      bullets: [
        "Free Tier: Access to core tracking tools and baseline logging features without active billing obligations.",
        "Companion Tier (£4.99/month): Provides entry to elevated sanctuary features, enhanced health logging, extended tracking metrics, and core content updates. Billed monthly on an auto-renewing basis until canceled.",
        "Resonance Tier (£9.99/month): Provides full access to the complete {activeVaultCount}-Specialist Vault Matrix, advanced clinical research citations, Label Scanner, Chat Camera attachments, and interactive tools. Includes 120 minutes per month of Native Voice briefing time.",
      ],
    },
    {
      paras: ["Resonance Fair Usage Policy Caps:"],
      bullets: [
        "Voice Note Logging: Capped at a maximum of 10 voice note logs per day, with each note limited to a maximum duration of 20 seconds.",
        "Camera and Label Scans: Shared pool limit of up to 2 photo uploads per day total.",
        "Daily Reset: All daily usage allowances reset automatically every 24 hours at 00:00 UK Time (GMT/BST) and do not roll over.",
      ],
    },
    {
      paras: [
        "Subscriptions are billed on an auto-renewing monthly basis at the price point displayed within your local account marketplace (Apple App Store or Google Play Store) and are processed securely via our payment partners. You may cancel your subscription at any time via your Apple ID settings, Google Play Subscription settings, or payment account dashboard.",
      ],
    },
    {
      label: "3. ACCOUNT SECURITY AND LOCAL ARCHITECTURE",
      paras: [
        "Solis is built on a local-first, zero-knowledge security architecture. Users are responsible for maintaining the security of their physical devices, local application access codes, and any backup passphrases established in the application.",
      ],
    },
    {
      label: "4. PROMOTIONS AND OFFERS",
      paras: [
        "Any promotional offers, trial periods, or discounts provided by Solis are subject to the specific terms disclosed at the time of the offer. Solis reserves the right to modify, extend, or terminate promotional offers at any time without prior liability.",
      ],
    },
    {
      label: "5. GOVERNING LAW AND DISPUTES",
      paras: [
        "These terms are governed by and construed in accordance with the laws of England and Wales. Any disputes arising out of or in connection with these terms shall be subject to the exclusive jurisdiction of the courts of England and Wales.",
      ],
    },
  ],
};

const REFUND: { header: string; blocks: Block[] } = {
  header: "REFUND, CANCELLATION, AND DISPUTE POLICY",
  blocks: [
    {
      label: "1. CANCELLATION AND STATUTORY RIGHT OF WITHDRAWAL",
      bullets: [
        "UK / EU Statutory Cooling-Off Period: Consumers residing in the United Kingdom or European Union have the right to cancel a digital subscription within 14 days of initial purchase without giving any reason. If you exercise your statutory right to cancel during the 14-day window, you will receive a refund proportionate to the subscription period remaining.",
        "Immediate Delivery Waiver: Where you consent to immediately start downloading or consuming digital content/services upon subscription, you acknowledge that you may forfeit the 14-day statutory cancellation right once performance has fully begun, except where required by law.",
        "General Cancellations: Beyond the statutory period, you can cancel your subscription at any time. Upon cancellation, your subscription will remain active until the conclusion of your current paid billing cycle, after which your account will cleanly transition back to the Free Tier.",
      ],
    },
    {
      label: "2. REFUND PROCEDURES AND STORE PLATFORMS",
      paras: [
        "As a provider of immediate-access digital services, subscriptions are generally non-refundable once a billing cycle has commenced outside of statutory rights.",
        "For subscriptions purchased via Apple In-App Purchase or Google Play Billing, refund requests are governed by Apple's or Google's respective platform policies and must be submitted directly to Apple (via reportaproblem.apple.com) or Google (via play.google.com).",
        `For direct web payments or verified billing discrepancies, please contact our support team immediately at ${SUPPORT_EMAIL}. Refund requests arising from billing inaccuracies will be reviewed on a case-by-case basis. Before initiating a formal payment dispute or chargeback with your bank or payment card provider, we request that you contact customer support directly to resolve the issue amicably. Unfounded chargebacks may result in temporary or permanent suspension of your digital account.`,
      ],
    },
    {
      label: "3. EXPORT AND LEGAL RESTRICTIONS",
      paras: [
        "Solis is intended for distribution and use in jurisdictions where digital wellness tracking and educational applications are legally permitted. Users are responsible for ensuring compliance with local digital commerce regulations within their operating territory.",
      ],
    },
  ],
};

export default function LegalScreen() {
  const t = useT();
  const [panel, setPanel] = useState<Panel>("privacy");
  const doc = panel === "privacy" ? PRIVACY : panel === "terms" ? TERMS : REFUND;
  // The Vault size is the live count of verified cards, never a fixed number.
  const vaultCount = useVaultCount();
  const v = (s: string) => withVaultCount(s, vaultCount);

  return (
    <ScreenChrome title={t("legal.short")}>
      <ScrollView contentContainerStyle={styles.container} showsVerticalScrollIndicator={false}>
        <Text style={styles.title}>SOLIS - CYCLE SANCTUARY & PHILOSOPHY FIRST</Text>
        <Text style={styles.subtitle}>Terms of Service, Privacy Policy and User Agreement</Text>

        {INTRO.map((p) => <Text key={p} style={styles.paragraph}>{p}</Text>)}
        <Text style={styles.sectionLabel}>LEGAL AND COMPLIANCE</Text>
        {LEGAL_COMPLIANCE.map((p) => <Text key={p} style={styles.paragraph}>{p}</Text>)}

        <View style={styles.tabRow}>
          {(["privacy", "terms", "refund"] as Panel[]).map((p) => {
            const active = panel === p;
            return (
              <TouchableOpacity
                key={p}
                testID={`legal-tab-${p}`}
                onPress={() => setPanel(p)}
                style={[styles.tab, active && styles.tabActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>{PANEL_LABELS[p]}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <View style={styles.panel} testID={`legal-panel-${panel}`}>
          <Text style={styles.sectionHeader}>{doc.header}</Text>
          {"lede" in doc ? doc.lede.map((p) => <Text key={p} style={styles.paragraph}>{p}</Text>) : null}
          {doc.blocks.map((b, i) => (
            <View key={`${panel}-${i}`}>
              {b.label ? <Text style={styles.sectionLabel}>{b.label}</Text> : null}
              {b.paras?.map((p) => <Text key={p} style={styles.paragraph}>{v(p)}</Text>)}
              {b.bullets?.map((p) => (
                <View key={p} style={styles.bulletRow}>
                  <Text style={styles.bullet}>•</Text>
                  <Text style={[styles.paragraph, { flex: 1 }]}>{v(p)}</Text>
                </View>
              ))}
            </View>
          ))}
        </View>

        <View style={styles.contactCard} testID="legal-support-contact">
          <Text style={styles.contactTitle}>Support Contact:</Text>
          <TouchableOpacity
            testID="legal-contact-email"
            onPress={() => Linking.openURL(`mailto:${SUPPORT_EMAIL}`)}
            style={styles.contactRow}
            accessibilityRole="link"
          >
            <Ionicons name="mail-outline" size={16} color={colors.primary} />
            <Text style={styles.paragraph}>
              Email: <Text style={styles.emphasis}>{SUPPORT_EMAIL}</Text>
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            testID="legal-contact-website"
            onPress={() => Linking.openURL(SUPPORT_WEBSITE)}
            style={styles.contactRow}
            accessibilityRole="link"
          >
            <Ionicons name="globe-outline" size={16} color={colors.primary} />
            <Text style={[styles.paragraph, { flex: 1 }]}>
              Website: <Text style={styles.emphasis}>{SUPPORT_WEBSITE}</Text>
            </Text>
          </TouchableOpacity>
        </View>
      </ScrollView>
    </ScreenChrome>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: 20, paddingTop: 56, paddingBottom: 40 },
  title: { fontSize: 20, fontWeight: "600", color: colors.textPrimary },
  subtitle: {
    fontSize: 10,
    letterSpacing: 1.5,
    color: colors.textMuted,
    marginTop: 4,
    marginBottom: 14,
    textTransform: "uppercase",
    fontWeight: "600",
  },
  tabRow: {
    flexDirection: "row",
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    padding: 4,
    marginTop: 14,
    marginBottom: 18,
  },
  tab: { flex: 1, minHeight: 44, justifyContent: "center", borderRadius: radius.sm, alignItems: "center" },
  tabActive: { backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.primary },
  tabLabel: { color: colors.textMuted, fontSize: 13, fontWeight: "500" },
  tabLabelActive: { color: colors.primary, fontWeight: "700" },
  panel: {
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    padding: 18,
    borderWidth: 1,
    borderColor: colors.border,
  },
  sectionHeader: { fontSize: 16, fontWeight: "700", color: colors.textPrimary, marginBottom: 10 },
  sectionLabel: {
    fontSize: 12,
    letterSpacing: 1.2,
    color: colors.primary,
    marginTop: 14,
    marginBottom: 6,
    fontWeight: "700",
  },
  paragraph: { color: colors.textPrimary, fontSize: 13, lineHeight: 20, marginBottom: 6 },
  bulletRow: { flexDirection: "row", gap: 8 },
  bullet: { color: colors.primary, fontSize: 13, lineHeight: 20 },
  emphasis: { fontWeight: "700", color: colors.primary },
  contactCard: {
    gap: 4,
    marginTop: 16,
    padding: 12,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  contactTitle: { color: colors.textPrimary, fontSize: 13, fontWeight: "700" },
  contactRow: { flexDirection: "row", gap: 8, alignItems: "center", minHeight: 44 },
});
