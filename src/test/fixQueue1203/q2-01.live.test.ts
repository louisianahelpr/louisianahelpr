/**
 * Fix queue 12-03, packet Q2-01: SHO-114 (Q1959). The shop-item AI path of declutter-ai-draft had never run against the
 * model; a broken answer would make the check sweep hold every live item after 3 tries. scripts/check-shops-ai-live.mjs
 * runs it for real as a tester on seed items (saved-draft draft, photos-first draft, check, banned-photo probe) and fails
 * closed. Its failed-read and empty-read exits are proved in src/test/liveCheckScriptsFailClosed.test.ts; this file
 * proves each grader turns a wrong answer into a FAIL, and that it only ever picks a seed item the check may judge.
 *
 * @mutate scripts/check-shops-ai-live.mjs |   if (body.flagged) return "check: the plain seed item | if (false) return "check: the plain seed item
 * @mutate scripts/check-shops-ai-live.mjs |   return body.flagged === true ? null : | return body.flagged !== undefined ? null :
 * @mutate scripts/check-shops-ai-live.mjs |   if (at < startedAtMs - 5_000) return | if (false) return
 * @mutate scripts/check-shops-ai-live.mjs | (i.status === "live" && !i.admin_approved_at && priv(i) && !priv(i).ai_checked_at) | (i.status === "live")
 * @mutate scripts/check-shops-ai-live.mjs |   if (typeof body.title !== "string" \|\| body.title.trim().length < 3) return | if (false) return
 */
import { describe, expect, it } from "vitest";
import { gradeCheck, gradeDraft, gradeFlagProbe, gradeRecorded, pickItems } from "../../../scripts/check-shops-ai-live.mjs";

const draftOk = { title: "Soy candle in a mason jar", description: "A poured candle.", kind: "made", subtype: "candles", flagged: false };

describe("SHO-114 the shop-item AI live check fails closed", () => {
  it("SHO-114 a usable draft passes; an ai_unavailable answer or a missing title fails", () => {
    expect(gradeDraft("saved-draft draft", 200, draftOk)).toBeNull();
    expect(gradeDraft("saved-draft draft", 502, { error: "ai_unavailable" })).toMatch(/HTTP 502/);
    expect(gradeDraft("photos-first draft", 200, { ...draftOk, title: "" })).toMatch(/no usable title/);
    expect(gradeDraft("photos-first draft", 200, { ...draftOk, kind: "weapons" })).toMatch(/not a shop item kind/);
    expect(gradeDraft("photos-first draft", 200, { ...draftOk, flagged: undefined })).toMatch(/no flagged verdict/);
  });

  it("SHO-114 the check must record a clean verdict on the plain seed item", () => {
    expect(gradeCheck(200, { checked: true, flagged: false })).toBeNull();
    expect(gradeCheck(502, { error: "ai_unavailable" })).toMatch(/failed try/);
    expect(gradeCheck(200, { checked: true, flagged: true })).toMatch(/hold ordinary items/);
    const start = Date.parse("2026-12-08T12:00:00Z");
    expect(gradeRecorded({ ai_checked_at: "2026-12-08T12:00:03Z", ai_flag_reason: null }, start)).toBeNull();
    expect(gradeRecorded({ ai_checked_at: null, ai_flag_reason: null }, start)).toMatch(/still empty/);
    expect(gradeRecorded({ ai_checked_at: "2026-12-01T00:00:00Z", ai_flag_reason: null }, start)).toMatch(/older than this run/);
    expect(gradeRecorded(null, start)).toMatch(/no shop_item_private row/);
  });

  it("SHO-114 a banned-item photo must come back flagged", () => {
    expect(gradeFlagProbe(200, { ...draftOk, flagged: true })).toBeNull();
    expect(gradeFlagProbe(200, { ...draftOk, flagged: false })).toMatch(/NOT flagged/);
    expect(gradeFlagProbe(429, { error: "rate_limited" })).toMatch(/HTTP 429/);
  });

  it("SHO-114 picks a draft with photos, and never asks the check to re-judge a checked or approved live item", () => {
    const items = [
      { id: "live-checked", owner_id: "o", status: "live", admin_approved_at: null },
      { id: "live-approved", owner_id: "o", status: "live", admin_approved_at: "2026-12-01T00:00:00Z" },
      { id: "draft-nophoto", owner_id: "o", status: "draft", admin_approved_at: null },
    ];
    const privates = [
      { item_id: "live-checked", ai_checked_at: "2026-12-01T00:00:00Z" },
      { item_id: "live-approved", ai_checked_at: null },
      { item_id: "draft-nophoto", ai_checked_at: null },
    ];
    const photos = [{ item_id: "live-checked" }, { item_id: "live-approved" }];
    expect(pickItems(items, privates, photos)).toEqual({ draft: null, judgeable: null });
    const fresh = { id: "live-fresh", owner_id: "o", status: "live", admin_approved_at: null };
    const picked = pickItems([...items, fresh], [...privates, { item_id: "live-fresh", ai_checked_at: null }], [...photos, { item_id: "live-fresh" }]);
    expect(picked.judgeable?.id).toBe("live-fresh");
    expect(picked.draft).toBeNull();
  });
});
