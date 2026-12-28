/**
 * Fix queue 12-03, packet Q4-29: FTU-1408. Recent work photos are re-encoded (EXIF and GPS dropped) before they go to
 * the public bucket, a photo the canvas cannot clean is never uploaded raw, and the card says anyone can see them.
 *
 * @mutate src/components/profile/profileEditForm/usePortfolio.ts |         const clean = file.type === "image/gif" ? file : await compressImage(file); |         const clean = file;
 * @mutate src/components/profile/profileEditForm/usePortfolio.ts |         if (clean === file && file.type !== "image/gif") throw new Error("not re-encoded"); |
 */
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, renderHook, act } from "@testing-library/react";
import type { ChangeEvent } from "react";

const st = vi.hoisted(() => ({ uploads: [] as Array<{ name: string; type: string }>, compress: "clean" as "clean" | "fallback" }));

vi.mock("@/lib/imageCompression", () => ({
  compressImage: vi.fn(async (f: File) =>
    st.compress === "clean" ? new File(["re-encoded"], f.name, { type: "image/jpeg" }) : f),
}));
vi.mock("@/lib/portfolioStorage", () => ({
  assertUploadablePortfolioImage: () => {},
  reconcilePortfolioObjects: async () => ({ removed: [], staleRemaining: [] }),
  uploadPortfolioImage: vi.fn(async (_c: unknown, _u: string, file: File, type: string) => {
    st.uploads.push({ name: file.name, type });
    return { path: "p", publicUrl: `https://cdn.test/${st.uploads.length}` };
  }),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { from: () => ({ update: () => ({ eq: async () => ({ error: null }) }) }) },
}));
vi.mock("sonner", async () => (await import("@/test/helpers/sonnerMock")).sonnerMock());

import { usePortfolio } from "@/components/profile/profileEditForm/usePortfolio";
import { RecentWorkSection } from "@/components/profile/profileEditForm/RecentWorkSection";
import type { Profile } from "@/components/profile/profileEditForm/types";

const pick = (files: File[]) => ({ target: { files, value: "x" } }) as unknown as ChangeEvent<HTMLInputElement>;

beforeEach(() => {
  st.uploads = [];
  st.compress = "clean";
});

describe("FTU-1408: Recent work photos", () => {
  it("FTU-1408: each photo is re-encoded through the canvas (EXIF and GPS dropped) before the public upload", async () => {
    const { result } = renderHook(() => usePortfolio({ profile: { user_id: "u1", portfolio_urls: [] } as unknown as Profile }));
    const raw = new File(["exif+gps"], "IMG_0001.png", { type: "image/png" });
    await act(async () => { await result.current.handlePortfolioPick(pick([raw])); });
    expect(st.uploads).toEqual([{ name: "IMG_0001.png", type: "image/jpeg" }]);
  });

  it("FTU-1408: a photo the canvas could not clean is skipped, never uploaded as picked", async () => {
    st.compress = "fallback";
    const { result } = renderHook(() => usePortfolio({ profile: { user_id: "u1", portfolio_urls: [] } as unknown as Profile }));
    await act(async () => { await result.current.handlePortfolioPick(pick([new File(["exif"], "a.jpg", { type: "image/jpeg" })])); });
    expect(st.uploads).toEqual([]);
  });

  it("FTU-1408: the card says anyone can see these photos and what to leave out", () => {
    render(
      <RecentWorkSection portfolioUrls={[]} portfolioUploading={false} portfolioInputRef={{ current: null }} handlePortfolioPick={() => {}} removePortfolioAt={() => {}} />,
    );
    expect(screen.getByText(/Anyone can see these\. Leave out house numbers, faces, street signs, license plates and paperwork\./)).toBeTruthy();
  });
});
