/**
 * Device capability tiers → processing budgets. Pure given a navigator-like input.
 * Budgets are provisional until measured on physical iOS Safari / Android Chrome devices.
 */

import type { DeviceTier } from "@/lib/motion-capture/types";

export interface DeviceSignals {
  hardwareConcurrency?: number;
  /** `navigator.deviceMemory` (GB, Chromium-only, coarse). */
  deviceMemoryGb?: number;
  userAgent?: string;
}

export interface ProcessingBudget {
  tier: DeviceTier;
  maxProcessedFrames: number;
  /** Longest side of the analysis canvas; normalized landmarks are resolution-independent. */
  maxAnalysisDimension: number;
  /** Extraction-loop time budget (ms); the engine stops sampling early and keeps partial evidence. */
  loopBudgetMs: number;
}

export const PROCESSING_BUDGETS: Record<DeviceTier, ProcessingBudget> = {
  low: { tier: "low", maxProcessedFrames: 180, maxAnalysisDimension: 640, loopBudgetMs: 35_000 },
  mid: { tier: "mid", maxProcessedFrames: 360, maxAnalysisDimension: 960, loopBudgetMs: 35_000 },
  high: { tier: "high", maxProcessedFrames: 720, maxAnalysisDimension: 1280, loopBudgetMs: 35_000 },
};

export function isMobileUserAgent(ua: string | undefined): boolean {
  if (!ua) return false;
  return /iPhone|iPad|iPod|Android|Mobile/i.test(ua);
}

export function classifyDeviceTier(signals: DeviceSignals): DeviceTier {
  const cores = signals.hardwareConcurrency ?? 4;
  const mem = signals.deviceMemoryGb;
  const mobile = isMobileUserAgent(signals.userAgent);
  if (mobile) {
    if (cores <= 4 || (mem != null && mem <= 3)) return "low";
    return "mid";
  }
  if (cores >= 8 && (mem == null || mem >= 8)) return "high";
  if (cores <= 2 || (mem != null && mem <= 2)) return "low";
  return "mid";
}

export function readDeviceSignals(): DeviceSignals {
  if (typeof navigator === "undefined") return {};
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemoryGb: nav.deviceMemory,
    userAgent: nav.userAgent,
  };
}

export function resolveProcessingBudget(
  signals: DeviceSignals = readDeviceSignals(),
  override?: Partial<ProcessingBudget>
): ProcessingBudget {
  const base = PROCESSING_BUDGETS[override?.tier ?? classifyDeviceTier(signals)];
  return { ...base, ...override };
}

/** Fit display dimensions inside the analysis cap, preserving aspect ratio. */
export function analysisDimensions(
  width: number,
  height: number,
  maxDimension: number
): { width: number; height: number } {
  if (width <= 0 || height <= 0) return { width: 0, height: 0 };
  const longest = Math.max(width, height);
  if (longest <= maxDimension) return { width, height };
  const scale = maxDimension / longest;
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}
