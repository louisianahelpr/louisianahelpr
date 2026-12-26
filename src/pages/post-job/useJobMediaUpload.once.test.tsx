/**
 * JOB-075: the scope video uploads ONCE on the way to checkout (uploadAndAttachPhotos used to upload it, then
 * uploadAndAttachScopeVideo uploaded it again). JOB-056: uploadAndAttachPhotos says how many photos did not make it.
 *
 * @mutate src/pages/post-job/useJobMediaUpload.ts | let missing = imageFiles.length - photoUrls.length; | let missing = 0;
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

/** A real clip: one that cannot be read is refused when it is picked (SEC-03). */
const CLIP = new Uint8Array(readFileSync(resolve(__dirname, "../../test/fixtures/photoLocation/phone.mov")));

const uploads = vi.hoisted(() => ({ list: [] as Array<{ bucket: string; path: string }>, failPaths: 0 }));
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: vi.fn(), success: vi.fn() }) }));
vi.mock("@/lib/errorLogger", () => ({ report: vi.fn() }));
vi.mock("@/lib/scopeVideo", async (orig) => ({
  ...(await orig<typeof import("@/lib/scopeVideo")>()),
  readVideoDuration: async () => null,
}));
vi.mock("@/lib/imageCompression", () => ({ compressImage: async (f: File) => f }));
vi.mock("@/integrations/supabase/client", () => {
  const chain: Record<string, unknown> = {};
  chain.update = () => chain;
  chain.eq = () => chain;
  chain.select = () => Promise.resolve({ data: [{ id: "job-1" }], error: null });
  return {
    supabase: {
      from: () => chain,
      storage: {
        from: (bucket: string) => ({
          upload: async (path: string) => {
            uploads.list.push({ bucket, path });
            if (bucket === "job-photos" && !path.includes("scope-video") && uploads.failPaths > 0) {
              uploads.failPaths -= 1;
              return { error: { message: "storage refused" } };
            }
            return { error: null };
          },
          getPublicUrl: (path: string) => ({ data: { publicUrl: `https://x/${path}` } }),
        }),
      },
    },
  };
});

import { useJobMediaUpload } from "./useJobMediaUpload";

function pick(files: File[]) {
  const input = document.createElement("input");
  Object.defineProperty(input, "files", { value: files });
  return { target: input } as unknown as React.ChangeEvent<HTMLInputElement>;
}

beforeEach(() => {
  uploads.list = [];
  uploads.failPaths = 0;
  Object.defineProperty(URL, "createObjectURL", { value: () => "blob:x", configurable: true, writable: true });
});

describe("JOB-075: one scope-video upload", () => {
  it("photos then video, as useJobSubmit calls them, send the video once", async () => {
    const { result } = renderHook(() => useJobMediaUpload());
    await act(async () => {
      await result.current.handleVideoSelect(pick([new File([CLIP], "clip.mp4", { type: "video/mp4" })]));
    });
    expect(result.current.scopeVideoFile).not.toBeNull();
    await act(async () => {
      await result.current.uploadAndAttachPhotos("job-1");
      await result.current.uploadAndAttachScopeVideo("job-1");
    });
    expect(uploads.list.filter((u) => u.path.includes("scope-video"))).toHaveLength(1);
  });
});

describe("JOB-056: photos that did not upload are counted", () => {
  it("2 of 3 refused by storage -> 2", async () => {
    const { result } = renderHook(() => useJobMediaUpload());
    await act(async () => {
      await result.current.handleImageSelect(pick([1, 2, 3].map((i) => new File(["p"], `p${i}.jpg`, { type: "image/jpeg" }))));
    });
    expect(result.current.imageFiles).toHaveLength(3);
    uploads.failPaths = 2;
    let missing: number | void = undefined;
    await act(async () => { missing = await result.current.uploadAndAttachPhotos("job-1"); });
    expect(missing).toBe(2);
  });
});

describe("JOB-081: HEIC photos and picks over the 5-photo cap", () => {
  it("a HEIC is converted and kept", async () => {
    const heic = await import("@/lib/heicToJpeg");
    const spy = vi.spyOn(heic, "heicToJpeg").mockResolvedValue(new File(["j"], "IMG_1.jpg", { type: "image/jpeg" }));
    const { result } = renderHook(() => useJobMediaUpload());
    await act(async () => {
      await result.current.handleImageSelect(pick([new File(["h"], "IMG_1.HEIC", { type: "" })]));
    });
    expect(spy).toHaveBeenCalled();
    expect(result.current.imageFiles.map((f) => f.type)).toEqual(["image/jpeg"]);
    spy.mockRestore();
  });
  it("6 picked with room for 5 adds 5", async () => {
    const { result } = renderHook(() => useJobMediaUpload());
    await act(async () => {
      await result.current.handleImageSelect(pick([1, 2, 3, 4, 5, 6].map((i) => new File(["p"], `p${i}.jpg`, { type: "image/jpeg" }))));
    });
    expect(result.current.imageFiles).toHaveLength(5);
  });
});
