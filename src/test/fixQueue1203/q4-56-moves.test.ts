/**
 * Fix queue 1203 Q4-56, DEC-306: a moving-sale draft threw away the id its photos were uploaded under, so every early
 * photo went up a second time at List, and a create whose answer was lost made a second moving-sale draft on Try again.
 * Now Sell a bunch passes the item's id into the moving-sale create (bunch.ts -> moves.ts createMoveDraft), the server
 * makes the draft with it or reuses the caller's own draft with it (20261209143258), and the seller's posted listing
 * with that id is "Already posted". PGlite proof: ~/.lh-shots/q4-56/pglite-dec306.txt.
 *
 * @mutate src/lib/declutter/bunch.ts |             ? await deps.createMoveDraft(choices.moveOutOn, place, fields, appId) |             ? await deps.createMoveDraft(choices.moveOutOn, place, fields)
 * @mutate src/lib/declutter/moves.ts |       ...(id ? { id } : {}), |       ...({}),
 * @mutate src/lib/declutter/moves.ts |     if (await readMyItem(withId)) throw new AlreadyPosted(withId); |     void readMyItem;
 * @mutate supabase/migrations/20261209143258_declutter_move_drafts_keep_item_id.sql |     ELSIF v_want IS NOT NULL THEN | ELSIF false THEN
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { blankItem, listBunch, type BunchChoices, type BunchItem, type ListDeps } from "@/lib/declutter/bunch";
import { BunchStager } from "@/lib/declutter/bunchStage";
import { effectiveDefs } from "@/test/helpers/effectiveFunctionDefs";
import { blankSqlComments } from "@/test/helpers/blankNonCode";

const h = vi.hoisted(() => ({
  rpcs: [] as { name: string; args: { p_items: { id?: string }[] } }[],
  answers: [] as { data: unknown; error: { message: string; code?: string } | null }[],
  mine: null as string | null,
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: (name: string, args: { p_items: { id?: string }[] }) => {
      h.rpcs.push({ name, args });
      return Promise.resolve(h.answers.shift() ?? { data: null, error: { message: "no answer queued" } });
    },
  },
}));
vi.mock("@/lib/declutter/api", async (orig) => ({
  ...(await orig<typeof import("@/lib/declutter/api")>()),
  readMyItem: async () => h.mine,
}));

const { createMoveDraft } = await import("@/lib/declutter/moves");
const { AlreadyPosted } = await import("@/lib/declutter/api");

const PLACE = { areaLabel: "Mid-City", pickupAddress: "1 Main St", pickupLat: 30.4, pickupLng: -91.1 };
const FIELDS = { title: "Oak chair", description: "", category: "furniture", conditionStars: 4, deliverySize: "large" as const, priceCents: 2000, floorPriceCents: 1000 };
const ID = "11111111-1111-4111-8111-111111111111";

beforeEach(() => {
  h.rpcs.length = 0;
  h.answers.length = 0;
  h.mine = null;
});

describe("Q4-56 DEC-306: moving-sale drafts keep the item's id", () => {
  it("DEC-306: createMoveDraft sends the item's id, and the server's answer is that id", async () => {
    h.answers.push({ data: [ID], error: null });
    expect(await createMoveDraft("2026-12-20", PLACE, FIELDS, ID)).toBe(ID);
    expect(h.rpcs).toHaveLength(1);
    expect(h.rpcs[0].name).toBe("declutter_create_move_drafts");
    expect(h.rpcs[0].args.p_items[0].id).toBe(ID);
  });

  it("DEC-306: the id is the seller's posted listing: Already posted, never a second copy", async () => {
    h.answers.push({ data: null, error: { message: "item_id_taken", code: "22023" } });
    h.mine = "live";
    const err = await createMoveDraft("2026-12-20", PLACE, FIELDS, ID).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AlreadyPosted);
    expect(h.rpcs).toHaveLength(1);
  });

  it("DEC-306: the id is someone else's row: asked again without it (a fresh id)", async () => {
    h.answers.push({ data: null, error: { message: "item_id_taken", code: "22023" } }, { data: ["fresh"], error: null });
    expect(await createMoveDraft("2026-12-20", PLACE, FIELDS, ID)).toBe("fresh");
    expect(h.rpcs.map((r) => r.args.p_items[0].id)).toEqual([ID, undefined]);
  });

  it("DEC-306: a moving run attaches the photos that went up early (no second upload), made with the early id", async () => {
    const choices: BunchChoices = { keepUp: true, drops: true, dropPct: 10, floorPct: 50, moveOutOn: "2026-12-20" };
    const it1: BunchItem = { ...blankItem(["a1", "a2"]), key: "a", title: "Oak chair", description: "Solid.", category: "furniture", price: "40", sizeUnknown: false };
    const photos = new Map(["a1", "a2"].map((k) => [k, new File([k], `${k}.jpg`, { type: "image/jpeg" })]));
    const stager = new BunchStager("seller", async (_s: string, id: string, f: File) => `seller/declutter/${id}/${f.name}`, async () => {}, () => "early-1");
    stager.sync([it1], photos);
    await Promise.all(it1.photoKeys.map((k) => stager.path(stager.idFor("a")!, k)));
    const createMoveDraftDep = vi.fn(async (_d: string, _p: unknown, _f: unknown, withId?: string) => withId ?? "fresh");
    const addPhoto = vi.fn(async (_s: string, _id: string, f: File) => `photo-${f.name}`);
    const deps = {
      createMoveDraft: createMoveDraftDep,
      createDraft: vi.fn(async () => "plain"),
      updateDraft: vi.fn(async (id: string) => id),
      removePhoto: vi.fn(async () => {}),
      itemStatuses: vi.fn(async (ids: string[]) => new Map(ids.map((id) => [id, "draft"]))),
      withdrawItem: vi.fn(async () => {}),
      addPhoto,
      setHandovers: vi.fn(async (_id: string, w: unknown) => w),
      setDropPct: vi.fn(async (_id: string, p: number) => p),
      setKeepUp: vi.fn(async (_id: string, on: boolean) => on),
      setAutoFreeDays: vi.fn(async (_id: string, d: number | null) => d),
      setOfferRules: vi.fn(async () => {}),
      publishMany: vi.fn(async (ids: string[]) => ids.map((id) => ({ id, status: "live" as const }))),
    } as unknown as ListDeps;
    await listBunch("seller", [it1], photos, PLACE, ["porch"], () => {}, deps, undefined, choices, undefined, stager);
    expect(createMoveDraftDep).toHaveBeenCalledTimes(1);
    expect(createMoveDraftDep.mock.calls[0][3]).toBe("early-1");
    expect(addPhoto).toHaveBeenCalledTimes(2);
    for (const c of addPhoto.mock.calls) {
      expect(c[1]).toBe("early-1");
      expect((c as unknown[])[3]).toEqual(expect.objectContaining({ uploadedPath: expect.stringContaining("seller/declutter/early-1/") }));
    }
  });

  it("DEC-306: the newest declutter_create_move_drafts makes the draft with the given id, or reuses the caller's own draft", () => {
    const defs = effectiveDefs(join(process.cwd(), "supabase/migrations"));
    const def = defs.get("declutter_create_move_drafts");
    expect(def).toBeTruthy();
    const body = blankSqlComments(def!.stmt);
    expect(body).toMatch(/public\.declutter_create_item_with_id\(\s*v_want,/);
    expect(body).toMatch(/ELSIF v_want IS NOT NULL THEN/);
    expect(body).toMatch(/id = v_want AND seller_id = v_uid AND status = 'draft'\) THEN\s+PERFORM public\.declutter_update_draft\(\s*v_want,/);
    expect(body).toMatch(/AND id <> ALL \(v_given\)/);
    expect(body).toMatch(/REVOKE|\$fn\$/);
    const file = readFileSync(join(process.cwd(), "supabase/migrations", def!.file), "utf8");
    expect(file).toMatch(/REVOKE ALL ON FUNCTION public\.declutter_create_move_drafts\(date, text, text, numeric, numeric, jsonb\) FROM PUBLIC, anon;/);
  });
});
