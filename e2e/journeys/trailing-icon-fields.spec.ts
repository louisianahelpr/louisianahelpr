import type { Page } from "@playwright/test";
import { test, expect, assertHealthy, newUserContext, optionalSession } from "./fixtures";
import { COMPLETE_PROFILE_FORM, expectGateSendsToCompleteProfile } from "./incompleteAccount";
import { filteredOut, rotationFor, scenarioTitle } from "./scenarios";

/**
 * Journey — a field with a trailing icon still shows its value.
 *
 * Complete Profile grew a valid ✓ inside ZIP and the name fields (48b0d9b23)
 * with `pr-10`: 12px more than the 16px icon at right-3 needs. At ≤430 the
 * ZIP column was a third of the row (85px), so the padding left 29px for
 * five digits and the value read "705"; a long last name simply ran off with
 * no ellipsis (coordinator, prod, 2026-09-12). (Sign-up's step 2 carried the
 * identical fields until owner 11-23 made sign-up one screen.)
 *
 * The CLASS, checked over the screen's OWN inventory — every <input> with an
 * absolutely-positioned sibling on its trailing side:
 *   1. the value never runs under the icon (padding ≥ the icon's coverage);
 *   2. the padding is not padded past the icon (≤ coverage + 8px), which is
 *      what starves a narrow field;
 *   3. a short fixed-length field (maxLength ≤ 10) fits its longest value;
 *   4. a value that does overflow ellipsizes instead of being cut mid-glyph.
 * Measured with the field's own font, so a type-scale change moves the number.
 */

const rotation = rotationFor(4);

type Row = { id: string; coverage: number; padR: number; contentW: number; maxW: number | null; overflows: boolean; ellipsis: boolean; width: number };

async function trailingIconRows(page: Page): Promise<Row[]> {
  return page.evaluate(() => {
    const out: Row[] = [];
    for (const input of Array.from(document.querySelectorAll("input"))) {
      if (input.type === "file" || input.type === "checkbox" || input.type === "radio") continue;
      const ir = input.getBoundingClientRect();
      if (ir.width < 2) continue;
      // The icon is a sibling of the input, OR of the input's own wrapper when that wrapper holds this one input:
      // CityAutocomplete renders <div class="relative"><input/>…</div>, and SignupStep2 draws City's ✓ beside that
      // div (e2e-journeys 41585440777 chromium: the parent-only search found no ✓ on City, and on the "drops"
      // rotation the ZIP's network-gated ✓ was not drawn either, so the screen read as having no icons at all).
      const isIcon = (c: Element, holder: Element) => {
        if (c === holder) return false;
        const cs = getComputedStyle(c);
        if (cs.position !== "absolute" || cs.display === "none") return false;
        const r = c.getBoundingClientRect();
        return r.width > 0 && r.left > ir.left + ir.width / 2;
      };
      let icon: Element | undefined;
      let holder: Element = input;
      for (let up = 0; up < 2 && !icon; up++) {
        const wrap = holder.parentElement;
        if (!wrap) break;
        if (up > 0 && wrap.querySelectorAll("input").length !== 1) break;
        icon = Array.from(wrap.children).find((c) => isIcon(c, holder));
        holder = wrap;
      }
      if (!icon) continue;
      const cr = icon.getBoundingClientRect();
      const cs = getComputedStyle(input);
      const ctx = document.createElement("canvas").getContext("2d")!;
      ctx.font = `${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const padR = parseFloat(cs.paddingRight);
      const contentW = ir.width - parseFloat(cs.paddingLeft) - padR;
      const max = input.maxLength > 0 && input.maxLength <= 10 ? input.maxLength : null;
      out.push({
        id: input.id || input.name || input.placeholder || "?",
        coverage: Math.round(ir.right - cr.left),
        padR,
        contentW: Math.round(contentW),
        maxW: max ? Math.round(ctx.measureText("0".repeat(max)).width) : null,
        overflows: ctx.measureText(input.value).width > contentW,
        ellipsis: cs.textOverflow === "ellipsis",
        width: Math.round(ir.width),
      });
    }
    return out;
  });
}

function judge(rows: Row[], where: string): string[] {
  const bad: string[] = [];
  for (const r of rows) {
    const tag = `${where} #${r.id} (${r.width}px wide, icon covers ${r.coverage}px, padding-right ${r.padR}px)`;
    if (r.padR < r.coverage) bad.push(`${tag}: value runs under the icon`);
    if (r.padR > r.coverage + 8) bad.push(`${tag}: padded ${r.padR - r.coverage}px past the icon — starves the field`);
    if (r.maxW !== null && r.contentW < r.maxW) bad.push(`${tag}: ${r.contentW}px of room for a ${r.maxW}px value`);
    if (r.overflows && !r.ellipsis) bad.push(`${tag}: value overflows with no ellipsis`);
  }
  return bad;
}

// The guest leg that measured sign-up's step 2 (City, ZIP) retired with that screen (owner 11-23: sign-up is one
// screen and asks no City or ZIP; src/test/signupOneScreen.test.tsx). Complete Profile, below, carries those fields.

/* The incomplete-profile seed account comes through the SAME door as every
   other journey account: `optionalSession` (fixtures.ts) password-grants
   PLAYWRIGHT_INCOMPLETE_EMAIL/_PASSWORD — the secrets press-every-control,
   loading-states-refresh and a11y-prod already use — and falls back to the
   local .env mint off CI. This used to mint through the service role only, so
   CI (no .env) skipped the leg every night as UNJUSTIFIED (nightly-red #1719,
   run 36164148002) while the secret it needed sat unused. */

const incompleteTitle = scenarioTitle({ journey: "trailing-icon", persona: "new", state: "pending", rotation, outcome: "smooth" });
test(incompleteTitle, async ({ browser, request, journey }) => {
  test.skip(filteredOut(incompleteTitle), "SCENARIO pins another scenario");
  const session = await optionalSession(request, "incomplete");
  test.skip(!session, "PLAYWRIGHT_INCOMPLETE_EMAIL/_PASSWORD not set (or no local .env) — the incomplete-e2e account cannot be signed in");
  await expectGateSendsToCompleteProfile(request, session!);
  const ctx = await newUserContext(browser, session, { rotation });
  const page = journey.track("incomplete", await ctx.newPage());
  await test.step("/complete-profile: every ✓-bearing field shows its value", async () => {
    // Owner 11-14 (deferred profile, CompleteProfile.tsx alreadyComplete): a member who has ticked Terms + 18+ sees
    // the full form only on the way to a commitment route; a bare /complete-profile sends them to /home. e2e-journeys
    // 44101977703 (2026-11-17) waited 60 s for #zipCode on Home. So the leg arrives the way the app sends them:
    // headed to Post a job (src/lib/profileGateRoutes.ts isCommitmentPath).
    await page.goto(COMPLETE_PROFILE_FORM);
    // City, ZIP and About sit behind "Add more (optional)" (FTU-0114) while all three are empty, as they are on the
    // seed (prod-seed.mjs: location null). Open it the way a member does before the ZIP can be typed.
    const addMore = page.locator("[data-profile-add-more]");
    await expect(addMore.or(page.locator("#zipCode")).first()).toBeVisible({ timeout: 60_000 });
    await expect(addMore, "City, ZIP and About start behind Add more on the empty seed").toBeVisible();
    await addMore.click();
    await expect(page.locator("#zipCode")).toBeVisible({ timeout: 10_000 });
    // First/last name are asked only when a provider gave no full name (owner
    // 2026-10-26, CompleteProfile.tsx providerGaveName). The seed is an email
    // sign-up WITH a full name (prod-seed.mjs), so the names block is absent.
    await expect(page.getByTestId("complete-profile-names"), "the seed has a full name; Complete Profile must not ask it again").toHaveCount(0);
    await page.locator("#zipCode").fill("70528");
    await page.locator("#zipCode").blur();
    // The ZIP's ✓ draws only once the parish read answers, which on the "slow" rotation outlasted
    // the fixed 600 ms this used (e2e-journeys 42221289461 and 42074601478, both "slow": 0 icons found). Wait for it.
    await expect
      .poll(async () => (await trailingIconRows(page)).length, { message: "/complete-profile has ✓ icons on its fields; none were found", timeout: 20_000 })
      .toBeGreaterThan(0);
    const rows = await trailingIconRows(page);
    await page.locator("#zipCode").scrollIntoViewIfNeeded();
    await journey.milestone(page, "complete-profile-fields");
    expect(judge(rows, "/complete-profile")).toEqual([]);
    await assertHealthy(page, "/complete-profile");
  });
  await ctx.close();
});

// The whole class is the relationship between the field's trailing padding and
// what the ✓ actually covers (right-3 + w-4 = 28px). `pr-8` (32px) clears the
// icon by 4px; `pr-16` (64px) clears it by 36px, which is the "padded past the
// icon — starves the field" leg — the exact shape that left 29px for five ZIP
// digits at ≤430. The Complete Profile leg measures the ZIP it types (it targeted
// sign-up step 2's City until that screen retired, owner 11-23).
// @mutate src/pages/auth/CompleteProfile.tsx | ${zipValid ? "pr-8" : ""} | ${zipValid ? "pr-16" : ""}
