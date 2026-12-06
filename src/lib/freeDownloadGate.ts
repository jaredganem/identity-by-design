/**
 * Free Download Gate
 * ──────────────────
 * Free users get ONE full session (record + mix + download).
 * After their first download, further recording/saving/downloading
 * requires upgrading to Pro (tier1).
 *
 * This is a usage marker on the device, not a tier: it can only restrict, never
 * grant access, and it only applies when the server flag enforce_tiers is on.
 */

import { isTierEnforced } from "@/lib/entitlements";

const STORAGE_KEY = "smfm_free_download_used";

/** Check whether the free user has already used their one-time download. */
export function hasUsedFreeDownload(): boolean {
  if (!isTierEnforced()) return false; // enforce_tiers off: all downloads free
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Mark the free download as used. Call this after the first successful download. */
export function markFreeDownloadUsed(): void {
  try {
    localStorage.setItem(STORAGE_KEY, "1");
  } catch {
    // localStorage unavailable — silently ignore
  }
}
