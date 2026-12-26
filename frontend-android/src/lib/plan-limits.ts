// One source for the plan allowances shown in Settings and on the paywall,
// so the two screens can never disagree. Daily caps match the backend's
// Fair Usage Policy (backend/v1_features.py DAILY_LIMITS).
import { Platform } from "react-native";

export const VOICE_NOTE_MAX_SECONDS = 20;
export const DAILY_PHOTO_LIMIT = 2;
export const DAILY_VOICE_NOTE_LIMIT = 10;

export interface PlanAllowance {
  tierId: "sanctuary" | "companion" | "resonance";
  name: string;
  price: string;
  items: string[];
}

export const PLAN_ALLOWANCES: PlanAllowance[] = [
  {
    tierId: "sanctuary",
    name: "Sanctuary Taster",
    price: "Free",
    items: ["10 minutes / month of Native Voice", "Core Vault science summaries"],
  },
  {
    tierId: "companion",
    name: "Companion",
    price: "£4.99 / month",
    items: [
      "60 minutes / month of Native Voice",
      Platform.OS === "android"
        ? "5-year Health Connect history import"
        : "5-year Apple Health (HealthKit) history import",
      "Core Vault Science",
    ],
  },
  {
    tierId: "resonance",
    name: "Resonance",
    price: "£9.99 / month",
    items: [
      "120 minutes / month of Native Voice",
      `Chat Camera: up to ${DAILY_PHOTO_LIMIT} photo uploads per day`,
      "Label Scanner in Today's Log (not counted toward chat photos)",
      `Voice Note Logging: up to ${DAILY_VOICE_NOTE_LIMIT} notes per day, ${VOICE_NOTE_MAX_SECONDS} seconds max each`,
      "Full {activeVaultCount}-Specialist Vault Matrix",
    ],
  },
];

export const FAIR_USAGE_NOTE =
  "Daily allowances fall under our Fair Usage Policy and reset at midnight UK time (GMT/BST).";
