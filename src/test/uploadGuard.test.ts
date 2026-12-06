import { describe, it, expect } from "vitest";
import { checkRecordingUpload, MAX_RECORDING_BYTES } from "@/lib/uploadGuard";

describe("recording upload guard", () => {
  it("accepts audio up to 20 MB and strips codec parameters", () => {
    expect(checkRecordingUpload({ size: 1024, type: "audio/webm;codecs=opus" })).toEqual({ ok: true, contentType: "audio/webm" });
    expect(checkRecordingUpload({ size: MAX_RECORDING_BYTES, type: "audio/wav" })).toEqual({ ok: true, contentType: "audio/wav" });
  });

  it("20 MB is exactly 20971520 bytes", () => {
    expect(MAX_RECORDING_BYTES).toBe(20971520);
  });

  it("rejects a file over 20 MB", () => {
    expect(checkRecordingUpload({ size: MAX_RECORDING_BYTES + 1, type: "audio/mp4" })).toEqual({ ok: false, reason: "too_large" });
  });

  it("rejects non-audio files", () => {
    expect(checkRecordingUpload({ size: 10, type: "video/mp4" })).toEqual({ ok: false, reason: "not_audio" });
    expect(checkRecordingUpload({ size: 10, type: "image/png" })).toEqual({ ok: false, reason: "not_audio" });
    expect(checkRecordingUpload({ size: 10, type: "text/html" })).toEqual({ ok: false, reason: "not_audio" });
    expect(checkRecordingUpload({ size: 10, type: "" })).toEqual({ ok: false, reason: "not_audio" });
  });
});
