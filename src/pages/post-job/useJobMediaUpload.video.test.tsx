import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";

const toastError = vi.fn();
vi.mock("sonner", () => ({ toast: Object.assign(vi.fn(), { error: (...a: unknown[]) => toastError(...a), success: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
// jsdom never loads video metadata; the length check itself is covered in src/lib/scopeVideo.test.ts.
const duration = vi.fn(async (): Promise<number | null> => null);
vi.mock("@/lib/scopeVideo", async (orig) => ({
  ...(await orig<typeof import("@/lib/scopeVideo")>()),
  readVideoDuration: () => duration(),
}));

import { useJobMediaUpload } from "./useJobMediaUpload";
import { cleanMedia } from "../../../supabase/functions/_shared/photoMetadata";

const FIXTURES = resolve(__dirname, "../../test/fixtures/photoLocation");
const bytesOf = (name: string) => new Uint8Array(readFileSync(resolve(FIXTURES, name)));

function pick(file: File) {
  const input = document.createElement("input");
  Object.defineProperty(input, "files", { value: [file] });
  return { target: input } as unknown as React.ChangeEvent<HTMLInputElement>;
}

function sized(name: string, type: string, bytes: number): File {
  const f = new File(["x"], name, { type });
  Object.defineProperty(f, "size", { value: bytes });
  return f;
}

// @mutate src/pages/post-job/useJobMediaUpload.ts | const clip = problem ? null : await withoutPlace(file); | const clip = problem ? null : file;
// @mutate src/lib/scopeVideo.ts | if (!blanker.end()) return null; | blanker.end();
// @mutate src/lib/scopeVideo.ts |     blanker.cut(bytes); |
describe("post-a-job scope video selection refuses what the bucket would refuse (archive L2889)", () => {
  beforeEach(() => {
    toastError.mockReset();
    duration.mockReset();
    duration.mockResolvedValue(null);
    Object.defineProperty(URL, "createObjectURL", { value: () => "blob:x", configurable: true, writable: true });
  });

  it("an oversized clip is refused with the reason and never becomes the scope video", async () => {
    const { result } = renderHook(() => useJobMediaUpload());
    await act(async () => {
      await result.current.handleVideoSelect(pick(sized("big.mp4", "video/mp4", 51 * 1024 * 1024)));
    });
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/too large/));
    expect(result.current.scopeVideoFile).toBeNull();
  });

  it("an unsupported format is refused with the reason", async () => {
    const { result } = renderHook(() => useJobMediaUpload());
    await act(async () => {
      await result.current.handleVideoSelect(pick(sized("clip.avi", "video/x-msvideo", 1024)));
    });
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/format isn’t supported/));
    expect(result.current.scopeVideoFile).toBeNull();
  });

  it("a clip longer than 30 s is refused with the reason", async () => {
    duration.mockResolvedValue(42);
    const { result } = renderHook(() => useJobMediaUpload());
    await act(async () => {
      await result.current.handleVideoSelect(pick(sized("long.mp4", "video/mp4", 4 * 1024 * 1024)));
    });
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/42s long/));
    expect(result.current.scopeVideoFile).toBeNull();
  });

  it("a clip within the limits is kept", async () => {
    const { result } = renderHook(() => useJobMediaUpload());
    const ok = new File([cleanMedia(bytesOf("phone.mov")).bytes! as BlobPart], "clip.mov", { type: "video/quicktime" });
    await act(async () => {
      await result.current.handleVideoSelect(pick(ok));
    });
    expect(toastError).not.toHaveBeenCalled();
    expect(result.current.scopeVideoFile).toBe(ok);
  });

  it.each([["phone.mov", "video/quicktime"], ["phone.webm", "video/webm"], ["drone.mp4", "video/mp4"], ["fragments.mov", "video/quicktime"]])("SEC-03: %s has lost the place it was filmed before it is kept", async (name, type) => {
    expect(bytesOf(name).length).toBeGreaterThan(1000);
    const { result } = renderHook(() => useJobMediaUpload());
    await act(async () => {
      await result.current.handleVideoSelect(pick(new File([bytesOf(name) as BlobPart], name, { type })));
    });
    const kept = result.current.scopeVideoFile!;
    expect(kept).toMatchObject({ name, type });
    expect(new Uint8Array(await kept.arrayBuffer())).toEqual(cleanMedia(bytesOf(name)).bytes);
    expect(Buffer.from(await kept.arrayBuffer()).includes("30.4511")).toBe(false);
  });

  it("SEC-03: a file that is not a readable video is refused, so the server is never left with one nobody can check", async () => {
    const { result } = renderHook(() => useJobMediaUpload());
    await act(async () => {
      await result.current.handleVideoSelect(pick(new File(["not a video"], "clip.mp4", { type: "video/mp4" })));
    });
    expect(toastError).toHaveBeenCalledWith(expect.stringMatching(/couldn’t read that video/));
    expect(result.current.scopeVideoFile).toBeNull();
  });
});
