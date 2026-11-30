/**
 * The weekly storage orphan sweep deletes files. These pin the three rules
 * that stand between "orphan" and "delete" (owner, 2026-09-14):
 *   - the owning row must be absent on TWO reads at least 10 min apart;
 *   - nothing younger than 7 days is touched;
 *   - over 50 orphans, or a bucket's orphans over 5 files AND over 5% of it,
 *     deletes nothing.
 * Plus the identity-document rule and the path schemes from
 * docs/archive/storage-audit-2026-09-14.md, including the real prod shapes.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { blankComments } from "./helpers/blankNonCode";
import {
  checkCaps,
  emptyListingError,
  identityDocumentDeletable,
  orphanReason,
  owningJobId,
  seedJobDeleted,
  selectOrphans,
  uncacheableAvatars,
} from "../../scripts/lib/storageOrphans.mjs";

const U_LIVE = "76b07824-9b41-4741-a4c4-4f8de362f682";
const U_GONE = "b0f6ebec-ab03-40fe-a33c-3cc69ed05f7e";
const J_LIVE = "fde2605b-1111-4111-8111-111111111111";
const J_GONE = "a5eed000-0000-4000-8000-000000000001";
const DAY = 24 * 60 * 60_000;
const NOW = Date.parse("2026-09-14T12:00:00Z");
const OLD = new Date(NOW - 30 * DAY).toISOString();

type World = {
  readAt: number;
  profileUserIds: Set<string>;
  authUserIds: Set<string>;
  jobIds: Set<string>;
  attachmentRefs: string[];
  deletedSeedJobs?: Map<string, { from: number | null; until: number }>;
  declutterItemIds?: Set<string>;
};
function world(over: Partial<World> = {}): World {
  return {
    readAt: NOW - 11 * 60_000,
    profileUserIds: new Set([U_LIVE]),
    authUserIds: new Set([U_LIVE]),
    jobIds: new Set([J_LIVE]),
    attachmentRefs: [],
    ...over,
  };
}
const obj = (bucket: string, name: string, createdAt = OLD, size = 100) => ({ bucket, name, size, createdAt });

describe("orphanReason — path schemes", () => {
  const w = world({ attachmentRefs: [`${J_LIVE}/${U_LIVE}/ref.png`] });
  it.each([
    ["avatars", `${U_GONE}/avatar.png`, "user gone"],
    ["avatars", `${U_LIVE}/avatar.png`, null],
    ["user-documents", `${U_GONE}/credentials/license-1.png`, "user gone"],
    ["user-documents", `${U_LIVE}/credentials/license-1.png`, null],
    ["application-attachments", `${U_LIVE}/${J_GONE}/1-a.png`, "job gone"],
    ["application-attachments", `${U_LIVE}/${J_LIVE}/1-a.png`, null],
    ["proof-photos", `${J_GONE}/after-1.png`, "job gone"],
    ["proof-photos", `${J_LIVE}/after-1.png`, null],
    // A live user's folder in a job-keyed bucket: owner exists, never deleted.
    ["proof-photos", `${U_LIVE}/e2e-proof-test.jpg`, null],
    ["proof-photos", `${U_LIVE}/disputes/${J_GONE}/x.png`, "job gone"],
    // Evidence that outlives its uploader is never swept for "user gone".
    ["job-photos", `${U_GONE}/reviews/x.png`, null],
    ["proof-photos", `${U_GONE}/disputes/${J_LIVE}/x.png`, null],
    ["message-attachments", `${J_GONE}/${U_LIVE}/x-upload.png`, "job gone"],
    ["message-attachments", `${J_LIVE}/${U_LIVE}/ref.png`, null],
    ["message-attachments", `${J_LIVE}/${U_LIVE}/unref.png`, "unreferenced"],
    ["message-attachments", `voice-notes/${J_GONE}/${U_LIVE}/v.webm`, "job gone"],
    ["social-posts", "anything.png", null],
    ["avatars", "not-a-uuid/avatar.png", null],
  ])("%s %s -> %s", (bucket, name, expected) => {
    expect(orphanReason(bucket, name, w)).toBe(expected);
  });

  it("matches an attachment stored as a full signed URL", () => {
    const path = `${J_LIVE}/${U_LIVE}/signed.png`;
    const w2 = world({ attachmentRefs: [`https://x.supabase.co/storage/v1/object/sign/message-attachments/${path}?token=abc`] });
    expect(orphanReason("message-attachments", path, w2)).toBeNull();
  });
});

// LEAD-DRAFT-PHOTO-SWEEP: a new listing's photos upload before the listing exists; one never posted leaves
// <uid>/declutter/<itemId>/ with no declutter_items row. Swept only with a read of declutter_items, under the
// same 7-day and two-read rules.
// @mutate scripts/lib/storageOrphans.mjs |       return world.declutterItemIds.has(seg[2]) ? null : "listing gone"; |       return null;
// @mutate scripts/lib/storageOrphans.mjs | seg.length < 4 \|\| !(world.declutterItemIds instanceof Set)) return null; | seg.length < 4) return "listing gone";
// @mutate scripts/storage-orphan-sweep.mjs |     declutterItemIds,\n    deletedSeedJobs: new Map( |     deletedSeedJobs: new Map(
describe("Declutter listing photos (LEAD-DRAFT-PHOTO-SWEEP)", () => {
  const I_LIVE = "c0ffee00-1111-4111-8111-111111111111";
  const I_GONE = "c0ffee00-2222-4222-8222-222222222222";
  const items = new Set([I_LIVE]);
  it.each([
    [`${U_LIVE}/declutter/${I_GONE}/p1.jpg`, items, "listing gone"],
    [`${U_GONE}/declutter/${I_GONE}/p1.jpg`, items, "listing gone"],
    [`${U_LIVE}/declutter/${I_LIVE}/p1.jpg`, items, null],
    // A seller's account gone, the listing kept (a sale outlives its party): its photos stay.
    [`${U_GONE}/declutter/${I_LIVE}/p1.jpg`, items, null],
    // No read of declutter_items: never an orphan.
    [`${U_LIVE}/declutter/${I_GONE}/p1.jpg`, undefined, null],
    // Not a listing-photo shape.
    [`${U_LIVE}/declutter/not-an-id/p1.jpg`, items, null],
    [`${U_LIVE}/declutter/${I_GONE}`, items, null],
  ])("job-photos %s -> %s", (name, declutterItemIds, expected) => {
    expect(orphanReason("job-photos", name, world({ declutterItemIds }))).toBe(expected);
  });

  it("two reads, 7 days: an old photo of a listing never posted goes; a new one waits", () => {
    const objects = [obj("job-photos", `${U_LIVE}/declutter/${I_GONE}/old.jpg`), obj("job-photos", `${U_LIVE}/declutter/${I_GONE}/new.jpg`, new Date(NOW - 2 * DAY).toISOString())];
    const r = selectOrphans({ objects, first: world({ declutterItemIds: items }), second: world({ readAt: NOW, declutterItemIds: items }), now: NOW });
    expect(r.orphans.map((o: { name: string }) => o.name)).toEqual([`${U_LIVE}/declutter/${I_GONE}/old.jpg`]);
  });

  it("the sweep reads declutter_items for its world and re-reads the one listing before a delete", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../scripts/storage-orphan-sweep.mjs"), "utf8"));
    expect(src).toContain('await restAll("declutter_items", "id")');
    expect(src).toContain("/rest/v1/declutter_items?select=id&id=in.${inList}");
    expect(src.match(/declutterItemIds,/g)?.length).toBeGreaterThan(1);
  });
});

describe("two-read rule", () => {
  const objects = [obj("avatars", `${U_GONE}/avatar.png`)];

  it("an owner that reappears on the second read is NOT deleted", () => {
    const first = world();
    const second = world({ readAt: NOW, profileUserIds: new Set([U_LIVE, U_GONE]) });
    const r = selectOrphans({ objects, first, second, now: NOW });
    expect(r.orphans).toHaveLength(0);
    expect(r.skippedSecondRead).toHaveLength(1);
  });

  it("absent on both reads 10+ min apart IS an orphan", () => {
    const r = selectOrphans({ objects, first: world(), second: world({ readAt: NOW }), now: NOW });
    expect(r.error).toBeNull();
    expect(r.orphans.map((o) => o.name)).toEqual([`${U_GONE}/avatar.png`]);
  });

  it("reads under 10 minutes apart select nothing", () => {
    const r = selectOrphans({ objects, first: world({ readAt: NOW - 60_000 }), second: world({ readAt: NOW }), now: NOW });
    expect(r.orphans).toHaveLength(0);
    expect(r.error).toMatch(/10 min/);
  });
});

describe("age floor", () => {
  it("never touches an object younger than 7 days", () => {
    const objects = [
      obj("avatars", `${U_GONE}/avatar.png`, new Date(NOW - 6 * DAY).toISOString()),
      obj("proof-photos", `${J_GONE}/after-1.png`, new Date(NOW - 8 * DAY).toISOString()),
    ];
    const r = selectOrphans({ objects, first: world(), second: world({ readAt: NOW }), now: NOW });
    expect(r.orphans.map((o) => o.bucket)).toEqual(["proof-photos"]);
    expect(r.skippedYoung.map((o) => o.bucket)).toEqual(["avatars"]);
  });

  it("an unreadable created_at counts as young", () => {
    const r = selectOrphans({ objects: [obj("avatars", `${U_GONE}/a.png`, "garbage")], first: world(), second: world({ readAt: NOW }), now: NOW });
    expect(r.orphans).toHaveLength(0);
  });
});

describe("identity documents", () => {
  it("are kept while the owner is in auth.users even without a profile", () => {
    const w = world({ profileUserIds: new Set(), authUserIds: new Set([U_GONE]) });
    expect(identityDocumentDeletable("user-documents", `${U_GONE}/credentials/l-1.png`, w)).toBe(false);
    expect(orphanReason("user-documents", `${U_GONE}/credentials/l.png`, w)).toBeNull();
  });
  it("are kept while the owner has a profile even without an auth row", () => {
    const w = world({ profileUserIds: new Set([U_GONE]), authUserIds: new Set() });
    expect(identityDocumentDeletable("user-documents", `${U_GONE}/credentials/l.png`, w)).toBe(false);
  });
});

describe("caps", () => {
  const many = (bucket: string, n: number) => Array.from({ length: n }, (_, i) => obj(bucket, `${J_GONE}/${i}.png`));

  it("over 50 orphans trips the cap", () => {
    const objects = many("proof-photos", 2000);
    const r = checkCaps({ orphans: objects.slice(0, 51), objects });
    expect(r.tripped).toBe(true);
    expect(r.reasons.join()).toMatch(/50-file cap/);
  });

  it("50 orphans at under 5% of the bucket does not", () => {
    const objects = many("proof-photos", 2000);
    expect(checkCaps({ orphans: objects.slice(0, 50), objects }).tripped).toBe(false);
  });

  // Owner, 2026-09-14: the per-bucket cap trips only when a bucket's orphans are
  // BOTH more than 5 files AND more than 5% of the bucket, so a tiny bucket with
  // a few leaked files is cleaned instead of alerting CRITICAL.
  it("a tiny bucket with 1 orphan (over 5%) is cleaned, not capped", () => {
    const objects = many("avatars", 4);
    expect(checkCaps({ orphans: objects.slice(0, 1), objects }).tripped).toBe(false);
  });

  it("5 orphans in a tiny bucket (100%) are cleaned, not capped", () => {
    const objects = many("user-documents", 5);
    expect(checkCaps({ orphans: objects, objects }).tripped).toBe(false);
  });

  it("6 orphans that are also over 5% of the bucket trip the cap", () => {
    const objects = many("avatars", 18);
    const r = checkCaps({ orphans: objects.slice(0, 6), objects });
    expect(r.tripped).toBe(true);
    expect(r.reasons.join()).toMatch(/avatars: 6 of 18/);
  });

  // Q2854: the 2026-11-28 shape. One seller's 48 never-posted Sell a bunch photos (48 listing folders) plus 4 from a
  // second seller: two units, not 52 files. 52 sellers' abandoned drafts still trip it.
  // @mutate scripts/lib/storageOrphans.mjs | const key = o.reason === "listing gone" && seg[1] === "declutter" ? | const key = false ?
  // @mutate scripts/lib/storageOrphans.mjs |     const key = o.reason === "listing gone" && seg[1] === "declutter" ? `${o.bucket}/${seg[0]}/declutter/` : `${o.bucket}/${o.name}`; |     const key = `${o.bucket}/declutter/`;
  it("one seller's abandoned Sell a bunch photos count once toward the caps (Q2854)", () => {
    const sellerA = "9c94837a-0000-4000-8000-000000000001";
    const sellerB = "f612c22e-0000-4000-8000-000000000002";
    const item = (i: number) => `${String(i).padStart(8, "0")}-1111-4111-8111-111111111111`;
    const drafts = [
      ...Array.from({ length: 48 }, (_, i) => ({ ...obj("job-photos", `${sellerA}/declutter/${item(i)}/p.jpg`), reason: "listing gone" })),
      ...Array.from({ length: 4 }, (_, i) => ({ ...obj("job-photos", `${sellerB}/declutter/${item(100)}/${i}.jpg`), reason: "listing gone" })),
    ];
    const objects = [...drafts, ...many("job-photos", 514)];
    expect(objects.length).toBeGreaterThan(500);
    expect(checkCaps({ orphans: drafts, objects }).tripped).toBe(false);
    const manySellers = Array.from({ length: 51 }, (_, i) => ({
      ...obj("job-photos", `${item(i).replace(/^.{8}/, String(90000000 + i))}/declutter/${item(i)}/p.jpg`), reason: "listing gone",
    }));
    const r = checkCaps({ orphans: manySellers, objects: [...objects, ...manySellers] });
    expect(r.tripped).toBe(true);
    expect(r.reasons.join()).toMatch(/51 orphans is over the 50-file cap/);
    // A job-gone orphan is still one unit per file.
    const jobGone = Array.from({ length: 51 }, (_, i) => ({ ...obj("job-photos", `${J_GONE}/${i}.jpg`), reason: "job gone" }));
    expect(checkCaps({ orphans: jobGone, objects: [...objects, ...jobGone] }).tripped).toBe(true);
  });

  it("6 orphans at exactly 5% of the bucket do not", () => {
    const objects = many("avatars", 120);
    expect(checkCaps({ orphans: objects.slice(0, 6), objects }).tripped).toBe(false);
  });
});

/**
 * "Reports success having measured nothing" is a proven failure shape in this
 * repo — another sweeper printed `OK — all stranded rows unwound.` for five
 * days over five real stuck rows. The orphan sweep had the same hole: a
 * `listObjects()` that came back empty produced
 * `storage orphan sweep: 0 files, 0.0 MB removed (0 objects, 0.0 MB total)`
 * and exit 0. These pin BOTH halves: the rule, and the fact that the script
 * actually applies it before it can report anything.
 */
describe("an empty listing is a broken read, never a clean sweep", () => {
  it("refuses a zero-object listing", () => {
    expect(emptyListingError([], [{ id: "avatars" }])).toMatch(/must never report clean/);
  });

  it("refuses a listing that is not an array at all", () => {
    expect(emptyListingError(undefined, undefined)).toMatch(/must never report clean/);
  });

  it("passes a real listing", () => {
    expect(emptyListingError([obj("avatars", `${U_GONE}/a.png`)], [{ id: "avatars" }])).toBeNull();
  });

  it("the sweep script calls it, and THROWS on it, before it can print a summary", () => {
    // MOUNT-WIRING: the rule above is worth nothing if nobody applies it, and
    // a guard on the pure function alone cannot see that. Comments blanked so
    // a `// emptyListingError(...)` cannot stand in for the call.
      // Blanking was already right; the REGEX was not. A regex cannot tell it is
      // inside a string, so a `/`+`*` in a URL or regex literal opens a comment that
      // blanks real code up to the next `*`+`/`. blankComments scans left-to-right,
      // string-aware, and blanks in place exactly as this did. (2026-09-21)
      const src = blankComments(
      readFileSync(resolve(__dirname, "..", "..", "scripts", "storage-orphan-sweep.mjs"), "utf8"),
    );
    const call = /const\s+(\w+)\s*=\s*emptyListingError\(\s*objects\s*,\s*buckets\s*\)/.exec(src);
    expect(call, "storage-orphan-sweep.mjs must call emptyListingError(objects, buckets)").not.toBeNull();
    expect(src, "and it must ABORT on it, not log it").toMatch(
      new RegExp(`if\\s*\\(${call![1]}\\)\\s*throw new Error\\(${call![1]}\\)`),
    );
    // …and before the first summary is composed.
    expect(src.indexOf("emptyListingError")).toBeLessThan(src.indexOf("storage orphan sweep"));
  });
});

// PROVEN RED 2026-09-21: dropping the 7-day age floor fails "never touches an
// object younger than 7 days"; ignoring the second read fails "an owner that
// reappears on the second read is NOT deleted"; downgrading the empty-listing
// abort to a log fails the mount-wiring test added the same day.
// @mutate scripts/lib/storageOrphans.mjs | if (!seed && (!Number.isFinite(created) \|\| now - created < floorMs)) { | if (!seed && (!Number.isFinite(created))) {
// @mutate scripts/lib/storageOrphans.mjs | if (!r2 \|\| !identityDocumentDeletable(o.bucket, o.name, first) | if (false \|\| !identityDocumentDeletable(o.bucket, o.name, first)
// @mutate scripts/storage-orphan-sweep.mjs | if (listingError) throw new Error(listingError); | if (listingError) log(listingError);

describe("uncacheableAvatars (nightly-red #1719: a no-cache avatar made 527 GETs)", () => {
  const o = (bucket: string, cacheControl?: string) => ({ bucket, name: `${U_LIVE}/avatar.jpg`, cacheControl });
  it("flags the prod shape that blew the budget, and every other uncacheable form", () => {
    expect(uncacheableAvatars([o("avatars", "no-cache")])).toHaveLength(1);
    expect(uncacheableAvatars([o("avatars", "max-age=3600, no-store")])).toHaveLength(1);
    expect(uncacheableAvatars([o("avatars", "max-age=0")])).toHaveLength(1);
    expect(uncacheableAvatars([o("avatars")])).toHaveLength(1);
  });
  it("passes the supabase-js default and ignores other buckets", () => {
    expect(uncacheableAvatars([o("avatars", "max-age=3600"), o("job-photos", "no-cache")])).toEqual([]);
  });
  it("the sweep reads cacheControl from the listing and fails the run on a hit", () => {
    const src = readFileSync(resolve(__dirname, "../../scripts/storage-orphan-sweep.mjs"), "utf8");
    expect(src).toMatch(/cacheControl: r\.metadata\?\.cacheControl/);
    expect(src).toMatch(/process\.exit\(code \|\| \(cacheFailures \? 1 : 0\)\)/);
  });
});

// docs/OPEN.md Q1149 (2026-10-03): 228 "job gone" test-fixture files tripped the
// caps and paged critical with nothing wrong in the matching. A job the
// database logged deleting as a SEED job (deleted_jobs_log) explains the files
// created within its lifetime.
// @mutate scripts/lib/storageOrphans.mjs | orphans = orphans.filter((o) => !o.seedDeleted); | orphans = orphans.filter(() => true);
// @mutate scripts/lib/storageOrphans.mjs | if (life.from == null \|\| createdAtMs < life.from) return false; | if (false) return false;
// @mutate scripts/lib/storageOrphans.mjs | return createdAtMs <= life.until; | return true;
// @mutate scripts/lib/storageOrphans.mjs | orphanReason(o.bucket, o.name, second) === "job gone" && | true &&
// @mutate scripts/lib/storageOrphans.mjs | if (seg[1] === "disputes") return isId(seg[2]) ? seg[2] : null; | if (seg[1] === "disputes") return isId(seg[0]) ? seg[0] : null;
// @mutate scripts/storage-orphan-sweep.mjs | if (o.seedDeleted && reason !== "job gone") { | if (false) {
describe("a deleted seed job's files (Q1149)", () => {
  const J_SEED = "5eed0de1-0000-4000-8000-00000000c0de";
  const YOUNG = new Date(NOW - 2 * DAY).toISOString();
  const life = (fromDaysAgo: number | null, untilDaysAgo: number) =>
    new Map([[J_SEED, { from: fromDaysAgo == null ? null : NOW - fromDaysAgo * DAY, until: NOW - untilDaysAgo * DAY }]]);

  it("owningJobId reads the same path schemes as orphanReason", () => {
    expect(owningJobId("job-photos", `${J_SEED}/1790520121993-x.png`)).toBe(J_SEED);
    expect(owningJobId("proof-photos", `${J_SEED}/after-1.png`)).toBe(J_SEED);
    expect(owningJobId("proof-photos", `${U_LIVE}/disputes/${J_SEED}/a.png`)).toBe(J_SEED);
    expect(owningJobId("job-photos", `${U_LIVE}/reviews/r.png`)).toBeNull();
    expect(owningJobId("message-attachments", `${J_SEED}/${U_LIVE}/m.png`)).toBe(J_SEED);
    expect(owningJobId("message-attachments", `voice-notes/${J_SEED}/${U_LIVE}/v.m4a`)).toBe(J_SEED);
    expect(owningJobId("application-attachments", `${U_LIVE}/${J_SEED}/a.pdf`)).toBe(J_SEED);
    expect(owningJobId("avatars", `${U_LIVE}/avatar.png`)).toBeNull();
  });

  it("is swept even when young, and marked, when BOTH reads log it as a deleted seed job", () => {
    const objects = [obj("proof-photos", `${J_SEED}/after-1.png`, YOUNG, 70), obj("proof-photos", `${J_GONE}/after-1.png`, YOUNG, 70)];
    const logged = life(3, 1);
    const r = selectOrphans({ objects, first: world({ deletedSeedJobs: logged }), second: world({ readAt: NOW, deletedSeedJobs: logged }), now: NOW });
    expect(r.orphans.map((o) => [o.name, o.reason, o.seedDeleted])).toEqual([[`${J_SEED}/after-1.png`, "seed job deleted", true]]);
    expect(r.skippedYoung.map((o) => o.name)).toEqual([`${J_GONE}/after-1.png`]);
  });

  it("needs BOTH reads: a log entry seen once is not enough to skip the age wait", () => {
    const objects = [obj("proof-photos", `${J_SEED}/after-1.png`, YOUNG, 70)];
    const r = selectOrphans({ objects, first: world({ deletedSeedJobs: life(3, 1) }), second: world({ readAt: NOW }), now: NOW });
    expect(r.orphans).toEqual([]);
    expect(r.skippedYoung).toHaveLength(1);
  });

  it("needs the job gone on the SECOND read too: an id that came back is not a seed deletion", () => {
    const objects = [obj("proof-photos", `${J_SEED}/after-1.png`, YOUNG, 70)];
    const logged = life(3, 1);
    const r = selectOrphans({ objects, first: world({ deletedSeedJobs: logged }), second: world({ readAt: NOW, deletedSeedJobs: logged, jobIds: new Set([J_LIVE, J_SEED]) }), now: NOW });
    expect(r.orphans).toEqual([]);
  });

  it("only files created WITHIN the logged job's lifetime qualify (an id reused later vouches for nothing older)", () => {
    const w = world({ deletedSeedJobs: life(3, 1) });
    const at = (daysAgo: number) => NOW - daysAgo * DAY;
    expect(seedJobDeleted("proof-photos", `${J_SEED}/a.png`, w, at(2))).toBe(true);
    expect(seedJobDeleted("proof-photos", `${J_SEED}/a.png`, w, at(5))).toBe(false); // before the job existed
    expect(seedJobDeleted("proof-photos", `${J_SEED}/a.png`, w, at(0.5))).toBe(false); // after it was deleted
    expect(seedJobDeleted("proof-photos", `${J_SEED}/a.png`, w, NaN)).toBe(false);
    // A window with no start fails closed (review LOW-4, 2026-10-03): the log
    // column is NOT NULL, and a missing start is no exemption.
    expect(seedJobDeleted("proof-photos", `${J_SEED}/a.png`, world({ deletedSeedJobs: life(null, 1) }), at(30))).toBe(false);
  });

  it("never exempts a user-keyed file", () => {
    const w = world({ deletedSeedJobs: new Map([[U_GONE, { from: null, until: NOW }]]) });
    expect(seedJobDeleted("avatars", `${U_GONE}/avatar.png`, w, NOW - DAY)).toBe(false);
  });

  it("does not count against the caps; the orphans nothing explains still do", () => {
    const seedFiles = Array.from({ length: 228 }, (_, i) => ({ ...obj("proof-photos", `${J_SEED}/${i}.png`), seedDeleted: true }));
    const objects = [...seedFiles, ...Array.from({ length: 23 }, (_, i) => obj("proof-photos", `${J_LIVE}/${i}.png`))];
    expect(checkCaps({ orphans: seedFiles, objects }).tripped).toBe(false);
    const unexplained = Array.from({ length: 51 }, (_, i) => obj("proof-photos", `${J_GONE}/${i}.png`));
    expect(checkCaps({ orphans: [...seedFiles, ...unexplained], objects: [...objects, ...unexplained] }).tripped).toBe(true);
  });

  it("the sweep reads the log (seed rows, with lifetimes), prunes it on every real run, and rechecks the reason before deleting", () => {
    const src = blankComments(readFileSync(resolve(__dirname, "../../scripts/storage-orphan-sweep.mjs"), "utf8"));
    expect(src).toMatch(/restAll\("deleted_jobs_log", "job_id,job_created_at,deleted_at", "&is_seed=is\.true"\)/);
    expect(src).toMatch(/deletedSeedJobs: new Map\(/);
    expect(src.indexOf("deleted_jobs_log?deleted_at=lt.")).toBeLessThan(src.indexOf("const caps = checkCaps("));
    expect(src).toMatch(/if \(o\.seedDeleted && reason !== "job gone"\) \{/);
  });
});
