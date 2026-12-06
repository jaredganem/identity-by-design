/**
 * Client-side check before a recording is uploaded.
 * Mirrors the limits set on the recordings storage bucket (20 MB, audio only).
 */
export const MAX_RECORDING_BYTES = 20 * 1024 * 1024; // 20971520

export const ALLOWED_RECORDING_TYPES = [
  "audio/webm",
  "audio/mp4",
  "audio/mpeg",
  "audio/wav",
  "audio/x-wav",
  "audio/ogg",
  "audio/aac",
  "audio/x-m4a",
] as const;

export type UploadCheck =
  | { ok: true; contentType: string }
  | { ok: false; reason: "not_audio" | "too_large" };

/** "audio/webm;codecs=opus" -> "audio/webm" */
export function baseMimeType(type: string | null | undefined): string {
  return (type ?? "").split(";")[0].trim().toLowerCase();
}

export function checkRecordingUpload(file: { size: number; type: string }): UploadCheck {
  const contentType = baseMimeType(file.type);
  if (!(ALLOWED_RECORDING_TYPES as readonly string[]).includes(contentType)) {
    return { ok: false, reason: "not_audio" };
  }
  if (file.size > MAX_RECORDING_BYTES) return { ok: false, reason: "too_large" };
  return { ok: true, contentType };
}

export const UPLOAD_REJECT_TEXT: Record<"not_audio" | "too_large", string> = {
  not_audio: "File type not supported",
  too_large: "File is too large (max 20 MB)",
};
