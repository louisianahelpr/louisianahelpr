import type { Page } from "@playwright/test";

/**
 * Type into the JOB FEED's search, at any width (Q2205, 2026-10-19).
 *
 * The feed is Jobs > Browse (/jobs). On a phone its search is the top bar's
 * always-open "Search jobs" field (SectionSearchBar, the Vinted header, owner
 * 11-08); on the desktop website it is the feed strip's expanding field behind
 * a "Search jobs" magnifier (BrowseSearchBar). This presses the magnifier when
 * the width has one.
 */
export async function searchFeed(page: Page, text: string, opts: { timeout?: number } = {}) {
  // OPS-4 (2026-11-23): the phone Jobs magnifier is a title-bar button OUTSIDE [data-feed-strip], so the strip-scoped
  // locator never saw it and the prod core-loop canary timed out. Match the labelled trigger anywhere, visible only.
  // Q1816 (11-29): that phone magnifier is SectionSearchBar's SearchIconButton (data-search-icon); data-search-trigger is
  // only the desktop cluster's, so the canary still timed out at "browse" from 11-28. Match either marker.
  const trigger = page.locator(':is([data-search-trigger], [data-search-icon])[aria-label="Search jobs"]').filter({ visible: true }).first();
  const field0 = page.locator('input[aria-label="Search jobs"]').filter({ visible: true }).first();
  // The feed can paint after this is called (lead 11-01: the prod canary checked both triggers before Browse had
  // drawn, pressed neither, then waited 60 s for a field nobody opened). Wait for either first.
  await trigger.or(field0).first().waitFor({ state: "visible", timeout: opts.timeout ?? 60_000 });
  if (await trigger.isVisible().catch(() => false)) await trigger.click(opts);
  const field = page.locator('input[aria-label="Search jobs"]').filter({ visible: true }).first();
  await field.waitFor({ state: "visible", timeout: opts.timeout ?? 60_000 });
  await field.fill(text);
}
