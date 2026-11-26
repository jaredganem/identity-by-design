import { invokeAI, isAIAccessError, toastAIAccessError } from "@/lib/aiInvoke";
/**
 * Fire-and-forget helper: persists a freshly recorded clip into the user's
 * Recordings Library with the best name / category we can infer, then refines
 * those fields with AI in the background.
 *
 * Designed to never block the UI — all errors are swallowed with a console log.
 */

import {
  saveAffirmationSync,
  deleteAffirmationSync,
  updateAffirmationNameSync,
  moveAffirmationToCategorySync,
} from "@/lib/cloudStorage";
import { supabase } from "@/integrations/supabase/client";

function formattedDateName(): string {
  const d = new Date();
  return `Clip — ${d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })}`;
}

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = reader.result as string;
      resolve(result.split(",")[1] || "");
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export interface AutoSaveOptions {
  blob: Blob;
  /** Best-effort transcript from the Web Speech API (already abbreviated). */
  autoName?: string;
  /** Known category, if any (guided flow knows this). Leave undefined for freestyle. */
  category?: string;
  /** When true, call the transcribe-clip edge function to refine name/category. */
  refineWithAI?: boolean;
  /** Notified once the initial save completes (always fires, even without AI). */
  onSaved?: (id: string) => void;
  /** Notified once AI-derived name/category lands. Only fires when refineWithAI=true. */
  onRefined?: (data: { name?: string; category?: string }) => void;
}


export interface AutoSaveResult {
  id: string;
}

/**
 * Persists a clip immediately, then refines name/category via AI if requested.
 * Returns a stable id you can use to offer an Undo affordance.
 */
export function autoSaveClipToLibrary(opts: AutoSaveOptions): AutoSaveResult {
  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `clip-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const initialName = (opts.autoName && opts.autoName.trim()) || formattedDateName();
  const initialCategory = opts.category && opts.category.trim() ? opts.category : "Custom";
  const now = Date.now();

  // Immediate local + cloud save — don't await; caller stays snappy.
  void (async () => {
    try {
      await saveAffirmationSync({
        id,
        name: initialName,
        text: opts.autoName || "",
        category: initialCategory,
        blob: opts.blob,
        createdAt: now,
        updatedAt: now,
      });
      opts.onSaved?.(id);
    } catch (e) {
      console.log("[autoSaveClipToLibrary] initial save failed", e);
      return;
    }

    if (!opts.refineWithAI) return;

    // Background refine — only updates fields the user hasn't customised away.
    try {
      const base64 = await blobToBase64(opts.blob);
      const data = await invokeAI<{ name?: string; category?: string }>("transcribe-clip", {
        audioBase64: base64, mimeType: opts.blob.type,
      });

      const aiName: string | undefined = data?.name;
      const aiCategory: string | undefined = data?.category;
      console.log("[autoSaveClipToLibrary] AI refined", { aiName, aiCategory });

      if (aiName && aiName.trim() && aiName !== initialName) {
        try { await updateAffirmationNameSync(id, aiName.trim()); } catch (e) {
          console.log("[autoSaveClipToLibrary] AI rename failed", e);
        }
      }
      if (aiCategory && aiCategory.trim() && aiCategory !== initialCategory) {
        try { await moveAffirmationToCategorySync(id, aiCategory.trim()); } catch (e) {
          console.log("[autoSaveClipToLibrary] AI recategorize failed", e);
        }
      }
      opts.onRefined?.({ name: aiName, category: aiCategory });
    } catch (e) {
      console.log("[autoSaveClipToLibrary] AI refine failed (silent)", e);
    }
  })();


  return { id };
}

/** Undo helper for the toast action. */
export async function undoAutoSavedClip(id: string): Promise<void> {
  try {
    await deleteAffirmationSync(id);
  } catch (e) {
    console.log("[undoAutoSavedClip] failed", e);
  }
}
