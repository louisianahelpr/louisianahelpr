/**
 * SPQ-24 / SPQ-25 (audit 2026-12-28): a small picture is a small download.
 *
 * - One Helpr's work photos were 12 MB of originals in 109 px squares (www, 6 photos, the largest 4,335 KB).
 * - The iPhone app asked for every profile picture at its original size (713 KB on average, 5 MB at worst), because
 *   buildImageUrl returned the stored file on the phone app.
 *
 * Both ask Storage for its own small copy now, and draw the original only when the copy does not load.
 *
 * @mutate src/components/profile/HelperWorkPhotos.tsx | src={squarePhotoUrl(url, WORK_TILE_PX) ?? url} | src={url}
 * @mutate src/components/profile/HelperWorkPhotos.tsx |   img.src = url; |
 * @mutate src/lib/imageUrl.ts |     return renderCopyUrl(src, { ...options | return src; renderCopyUrl(src, { ...options
 * @mutate src/components/ui/optimized-image.tsx |         setCopyFailedFor(src); |
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, renderHook, screen } from "@testing-library/react";

const native = vi.fn(() => false);
vi.mock("@capacitor/core", async (orig) => {
  const real = await orig<typeof import("@capacitor/core")>();
  return { ...real, Capacitor: { ...real.Capacitor, isNativePlatform: () => native() } };
});

import { HelperWorkPhotos } from "@/components/profile/HelperWorkPhotos";
import UserAvatar from "@/components/UserAvatar";
import { OptimizedImage } from "@/components/ui/optimized-image";
import { useWarmAvatar } from "@/components/mobileNav/useDockWarmups";
import { buildImageUrl } from "@/lib/imageUrl";

const PHOTO = "https://abc123.supabase.co/storage/v1/object/public/avatars/member/work-1.jpg";
const COPY = "/storage/v1/render/image/public/avatars/member/work-1.jpg";

beforeEach(() => {
  native.mockReturnValue(false);
  Object.defineProperty(globalThis, "devicePixelRatio", { value: 2, configurable: true });
});

describe("a Helpr's work photos", () => {
  it("a square asks for the small copy, never the original", () => {
    render(<HelperWorkPhotos urls={[PHOTO]} />);
    const url = new URL(screen.getByAltText("Work sample 1").getAttribute("src") ?? "");
    expect(url.pathname).toBe(COPY);
    expect(Number(url.searchParams.get("width"))).toBeLessThanOrEqual(400);
    expect(Number(url.searchParams.get("height"))).toBeLessThanOrEqual(400);
  });

  // A tablet draws four across, up to about 240 px at 2x: a 330 copy was soft there.
  // @mutate src/components/profile/HelperWorkPhotos.tsx |               srcSet={workTileSrcSet(url)}\n |
  it("a tablet's bigger square is offered a 480 copy, and a failed copy drops the whole list", () => {
    render(<HelperWorkPhotos urls={[PHOTO]} />);
    const img = screen.getByAltText("Work sample 1");
    const offered = (img.getAttribute("srcset") ?? "").split(", ").map((c) => c.split(" ")[1]);
    expect(offered).toEqual(["360w", "480w"]);
    expect(img.getAttribute("sizes")).toContain("(min-width: 640px) 25vw");
    fireEvent.error(img);
    expect(img.getAttribute("srcset")).toBeNull();
  });

  it("a copy that does not load is replaced by the original, once", () => {
    render(<HelperWorkPhotos urls={[PHOTO]} />);
    const img = screen.getByAltText("Work sample 1") as HTMLImageElement;
    fireEvent.error(img);
    expect(img.src).toBe(PHOTO);
    img.src = "https://example.test/kept";
    fireEvent.error(img);
    expect(img.src).toBe("https://example.test/kept");
  });

  it("an opened photo is a screen-size copy", () => {
    render(<HelperWorkPhotos urls={[PHOTO]} />);
    fireEvent.click(screen.getByRole("button", { name: "Open work photo 1 of 1" }));
    const opened = [...screen.getByRole("dialog").querySelectorAll("img")].map((i) => i.getAttribute("src") ?? "");
    expect(opened.length).toBeGreaterThan(0);
    for (const src of opened) expect(src).toContain(COPY);
  });
});

describe("the phone app's small pictures", () => {
  beforeEach(() => native.mockReturnValue(true));

  it("a sized photo is Storage's small copy, square when both sides are given", () => {
    const url = new URL(buildImageUrl(`${PHOTO}?t=5`, { width: 48, height: 48 }));
    expect(url.pathname).toBe(COPY);
    expect(url.searchParams.get("width")).toBe("96");
    expect(url.searchParams.get("height")).toBe("96");
    expect(url.searchParams.get("resize")).toBe("cover");
    expect(url.searchParams.get("t"), "a new upload still busts the cache").toBe("5");
  });

  it("with a width alone it keeps the photo's own shape", () => {
    expect(new URL(buildImageUrl(PHOTO, { width: 48 })).searchParams.get("resize")).toBe("contain");
  });

  it("a photo from elsewhere, a preview, or one with no size stays as it is", () => {
    for (const src of ["https://example.com/x.png", "blob:http://localhost/a", "data:image/png;base64,AA"]) expect(buildImageUrl(src, { width: 48 })).toBe(src);
    expect(buildImageUrl(PHOTO)).toBe(PHOTO);
  });

  it("an avatar draws the copy, and the original when the copy fails", () => {
    const { container } = render(<UserAvatar userId="u1" src={PHOTO} name="Ann B" pixelSize={48} />);
    const img = () => container.querySelector("img") as HTMLImageElement;
    expect(img().src).toContain(COPY);
    fireEvent.error(img());
    expect(img().src).toBe(PHOTO);
  });

  // 2026-12-29: a 3x iPhone got a 2x copy, so every face was soft. The top bar's warm-up asks for the same address.
  // @mutate src/components/UserAvatar.tsx | height: pixelSize, maxDpr: AVATAR_MAX_DPR } | height: pixelSize }
  // @mutate src/components/mobileNav/useDockWarmups.ts | height: 72, maxDpr: AVATAR_MAX_DPR } | height: 72 }
  // @mutate src/lib/imageUrl.ts | export const AVATAR_MAX_DPR = 3; | export const AVATAR_MAX_DPR = 4;
  it("a profile photo is as sharp as a 3x screen, and never more; a job photo stays at 2x", () => {
    const warmed: string[] = [];
    vi.stubGlobal("Image", class { set src(v: string) { warmed.push(v); } });
    try {
      for (const [screenRatio, times] of [[1, 1], [2, 2], [3, 3], [4, 3]]) {
        Object.defineProperty(globalThis, "devicePixelRatio", { value: screenRatio, configurable: true });
        const { container, unmount } = render(<UserAvatar userId="u1" src={PHOTO} name="Ann B" pixelSize={72} />);
        const src = container.querySelector("img")!.src;
        expect(new URL(src).searchParams.get("width"), `${screenRatio}x`).toBe(String(72 * times));
        expect(new URL(src).searchParams.get("height"), `${screenRatio}x`).toBe(String(72 * times));
        warmed.length = 0;
        renderHook(() => useWarmAvatar(PHOTO)).unmount();
        expect(warmed).toEqual([src]);
        unmount();
      }
      Object.defineProperty(globalThis, "devicePixelRatio", { value: 3, configurable: true });
      expect(new URL(buildImageUrl(PHOTO, { width: 100, height: 100 })).searchParams.get("width")).toBe("200");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("a job photo does the same", () => {
    render(<OptimizedImage src={PHOTO} alt="Yard" width={96} height={64} />);
    expect((screen.getByAltText("Yard") as HTMLImageElement).src).toContain(COPY);
    fireEvent.error(screen.getByAltText("Yard"));
    expect((screen.getByAltText("Yard") as HTMLImageElement).src).toBe(PHOTO);
  });
});
