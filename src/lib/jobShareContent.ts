import type { ShareContent } from "@/lib/nativeShare";
import { isNativePlatform } from "@/lib/nativeInit";
import { helprFlatFeeCents, isFlatFeeJob } from "@/lib/helprFlatFee";
import { getCity } from "@/lib/locationUtils";
import { formatPriceExact } from "@/lib/format";

/** The fields of a job a share reads (ShareJobButton, the Posted card's "Share job"). */
export interface ShareableJob {
  id: string;
  title: string;
  budget?: number;
  category?: string;
  /** City string (no state suffix) shown in the share text. */
  city?: string;
  /** The job's address line; its town is used when no city is passed (FTU-0251: the Posted card passed none). */
  location?: string | null;
  /** A crew job's pay is split across its Helprs (JOB-150). */
  is_group_job?: boolean | null;
  helpers_needed?: number | null;
  urgent_fee?: number | null;
  /** The fee stamp: the giveaway shares the amount its page shows, not its budget. */
  helper_fee_flat_cents?: number | string | null;
  helper_fee_percent?: number | string | null;
}

/** TIER_PERKS.free.platformFeePercent, the rate a guest is priced at (SHELL_GUEST_FEE_PERCENT; parity in q4-06.test.ts). */
const GUEST_FEE_PERCENT = 12;

/**
 * JOB-150 / FTU-0251 / FTU-0364 (12-03): the pay a stranger opening the link sees, the same dollars and cents as the link
 * preview under the text (shellTakeHomeDollars in browseShellCards.mjs, which jobShareDescription prints). Mirrored
 * here so the share button does not pull the 47 KB shell module; src/test/fixQueue1203/q4-06.test.ts holds them equal.
 * Null with no budget.
 */
export function shareTakeHomeDollars(job: ShareableJob): number | null {
  const budget = Number(job.budget);
  if (!(Number.isFinite(budget) && budget > 0)) return null;
  const helpers = job.is_group_job && job.helpers_needed && job.helpers_needed > 0 ? job.helpers_needed : 1;
  const perHelper = budget / helpers;
  const urgentCents = Math.round((Number(job.urgent_fee) || 0) * 100);
  const urgent = urgentCents > 0 ? urgentCents / 100 : 0;
  const commission = isFlatFeeJob(job)
    ? helprFlatFeeCents(Math.round(perHelper * 100) + Math.round((urgent / helpers) * 100), job) / 100
    : perHelper * (GUEST_FEE_PERCENT / 100);
  const net = perHelper - commission + urgent / helpers;
  if (!(net > 0)) return null;
  return Math.round(net * 100) / 100;
}

/**
 * What a job share sends: one source for ShareJobButton and the Posted card face's "Share job" (F265, audit 11-10),
 * so the two never word a job differently. The URL is the public /jobs/:id preview with ?ref=share for attribution.
 */
export function jobShareContent(job: ShareableJob): ShareContent & { clipboardText: string } {
  const town = job.city || (job.location ? getCity(job.location) : "");
  // The poster shares from their own full address: with no town in it, what is left is the street.
  const location = !town || /\d/.test(town) ? "Louisiana" : town;
  const url = `https://www.louisianahelpr.com/jobs/${job.id}?ref=share`;
  const title = `${job.title} — Need help in ${location}`;
  // JOB-150: the take-home the link preview and the job page show, never the poster's budget; no price when none.
  const price = shareTakeHomeDollars(job);
  const parts = [job.title, price != null ? `$${formatPriceExact(price)}` : null, location];
  const text = `${parts.filter(Boolean).join(" · ")}\n\nApply on Louisiana Helpr:`;
  return { title, text, url, dialogTitle: "Share this job", clipboardText: `${text}\n${url}` };
}

/**
 * Will this device open a share sheet, or only copy? Desktop Safari and Chrome on macOS have no navigator.share, so a
 * control there says "Copy link" rather than promise a sheet (owner: "why it says copied when it's clicked"). Native is
 * always a sheet (the Capacitor bridge), whatever the WebView advertises.
 */
export function deviceOpensShareSheet(): boolean {
  return isNativePlatform || (typeof navigator !== "undefined" && typeof navigator.share === "function");
}
