/**
 * FTU-0308: a scope video that fails to upload tells the poster, like photos do.
 * FTU-0309: picking more photos than fit keeps the ones that fit and says so.
 *
 * FTU-0309 rides the Jobs train's JOB-081 cap (add what fits, one toast).
 *
 * @mutate src/pages/post-job/useJobMediaUpload.ts |       toast.error(VIDEO_DIDNT_ATTACH);\n      return; |       return;
 * @mutate src/pages/post-job/useJobMediaUpload.ts | const safeFiles = allowed.slice(0, room); | const safeFiles = allowed.slice(0, 0);
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

/** A real clip: one that cannot be read is refused when it is picked (SEC-03). */
const CLIP = new Uint8Array(readFileSync(resolve(__dirname, "../../test/fixtures/photoLocation/phone.mov")));

const toastError = vi.fn();
const toastPlain = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign((...a: unknown[]) => toastPlain(...a), { error: (...a: unknown[]) => toastError(...a), success: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/imageCompression", () => ({ compressImage: async (f: File) => f }));
vi.mock("@/lib/scopeVideo", async (orig) => ({
  ...(await orig<typeof import("@/lib/scopeVideo")>()),
  readVideoDuration: async () => null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    storage: { from: () => ({ upload: async () => ({ error: { message: "network" } }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
  },
}));

import { useJobMediaUpload, VIDEO_DIDNT_ATTACH } from "./useJobMediaUpload";

function pick(files: File[]) {
  const input = document.createElement("input");
  Object.defineProperty(input, "files", { value: files });
  return { target: input } as unknown as React.ChangeEvent<HTMLInputElement>;
}
const png = (n: number) => new File(["x"], `p${n}.png`, { type: "image/png" });

describe("post-a-job media (FTU-0308, FTU-0309)", () => {
  beforeEach(() => {
    toastError.mockReset();
    toastPlain.mockReset();
    Object.defineProperty(URL, "createObjectURL", { value: () => "blob:x", configurable: true, writable: true });
  });

  it("a failed scope video upload shows a toast instead of failing silently", async () => {
    const { result } = renderHook(() => useJobMediaUpload());
    const clip = new File([CLIP], "clip.mp4", { type: "video/mp4" });
    await act(async () => { await result.current.handleVideoSelect(pick([clip])); });
    expect(result.current.scopeVideoFile).toMatchObject({ name: "clip.mp4", size: clip.size });
    await act(async () => { await result.current.uploadAndAttachScopeVideo("job-1"); });
    expect(toastError).toHaveBeenCalledWith(VIDEO_DIDNT_ATTACH);
  });

  it("3 photos + 3 more keeps 5 and says how many were added", async () => {
    const { result } = renderHook(() => useJobMediaUpload());
    await act(async () => { await result.current.handleImageSelect(pick([png(1), png(2), png(3)])); });
    await act(async () => { await result.current.handleImageSelect(pick([png(4), png(5), png(6)])); });
    expect(result.current.imageFiles).toHaveLength(5);
    expect(toastError).toHaveBeenCalledWith("Added 2. A job can have up to 5 photos.");
  });
});
