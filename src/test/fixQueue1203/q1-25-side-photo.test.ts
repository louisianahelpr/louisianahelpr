/**
 * Fix queue 1203 Q1-25, SHO-255 review: the shop's side photo never stays behind with no row pointing to it.
 *   - a side the server refuses (contact details, problem_not_open, a note too long) removes its own upload, as
 *     reportNotReceived does for the buyer's problem photo;
 *   - a side sent again replaces the earlier photo (or drops it), so the earlier upload in the order's side folder is
 *     removed, never the one just sent.
 * The DELETE policy allows exactly these (shop_problem_photo_unattached, 20261209091011; text pinned in q1-25.test.tsx).
 *
 * @mutate src/lib/shops/handover.ts |     if (photoPath) {\n      const removed = await supabase.storage.from(SHOP_HANDOVER_BUCKET).remove([photoPath]);\n      if (removed.error) console.warn("[shops] unsent side photo | if (false) {\n      const removed = await supabase.storage.from(SHOP_HANDOVER_BUCKET).remove([photoPath]);\n      if (removed.error) console.warn("[shops] unsent side photo
 * @mutate src/lib/shops/handover.ts |   await removeReplacedSidePhotos(photo?.userId ?? null, orderId, photoPath); |
 * @mutate src/lib/shops/handover.ts | .filter((path) => path !== keep); | ;
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const sb = vi.hoisted(() => ({
  rpcError: null as null | { message: string; code?: string },
  uploads: [] as string[],
  removed: [] as string[][],
  listed: [] as string[],
  folder: [] as string[],
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: vi.fn(async () => ({ data: sb.rpcError ? null : { result: "added" }, error: sb.rpcError })),
    auth: { getSession: async () => ({ data: { session: { user: { id: "u2" } } } }) },
    storage: {
      from: () => ({
        upload: async (path: string) => { sb.uploads.push(path); sb.folder.push(path.split("/").pop() ?? ""); return { error: null }; },
        remove: async (paths: string[]) => { sb.removed.push(paths); return { error: null }; },
        list: async (folder: string) => { sb.listed.push(folder); return { data: sb.folder.map((name) => ({ name })), error: null }; },
      }),
    },
  },
}));
vi.mock("@/lib/declutter/photos", async (orig) => ({ ...(await orig<object>()), cleanListingPhoto: async (f: File) => f }));

import { addProblemSide } from "@/lib/shops/handover";

const photo = () => ({ userId: "u2", file: new File(["x"], "side.jpg", { type: "image/jpeg" }) });

beforeEach(() => {
  sb.rpcError = null;
  sb.uploads = [];
  sb.removed = [];
  sb.listed = [];
  sb.folder = [];
});

describe("SHO-255 review: the shop's side photo is never left behind", () => {
  it("SHO-255 a refused side removes the photo it just uploaded", async () => {
    sb.rpcError = { message: "A phone number in the note.", code: "23514" };
    await expect(addProblemSide("o1", "Call me at 2255551234", photo())).rejects.toBeTruthy();
    expect(sb.uploads).toHaveLength(1);
    expect(sb.uploads[0]).toMatch(/^u2\/shops\/side\/o1\/.+\.jpg$/);
    expect(sb.removed).toEqual([[sb.uploads[0]]]);
  });

  it("SHO-255 a side sent again removes the earlier photo and keeps the new one", async () => {
    sb.folder = ["old.jpg"];
    await addProblemSide("o1", "Here is a better photo", photo());
    const sent = sb.uploads[0];
    expect(sb.listed).toEqual(["u2/shops/side/o1"]);
    expect(sb.removed).toEqual([["u2/shops/side/o1/old.jpg"]]);
    expect(sb.removed.flat()).not.toContain(sent);
  });

  it("SHO-255 a side sent again with no photo removes the earlier photo too (the row no longer holds it)", async () => {
    sb.folder = ["old.jpg"];
    await addProblemSide("o1", "Just words this time", null);
    expect(sb.uploads).toHaveLength(0);
    expect(sb.removed).toEqual([["u2/shops/side/o1/old.jpg"]]);
  });

  it("SHO-255 a first side with its photo removes nothing", async () => {
    await addProblemSide("o1", "I left it on the porch at 3.", photo());
    expect(sb.uploads).toHaveLength(1);
    expect(sb.removed).toEqual([]);
  });
});
