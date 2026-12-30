/**
 * What an iPhone bundle says about itself, and whether that is still enough for the live database (IOS-01, IOS-03).
 *
 * On 2026-12-24 the Terms became "Dec 2026" in the database while the live update iPhones run still knew only
 * "Oct 2026": every post, application and purchase from the app was refused and nothing said so. The iOS build now
 * writes build-info.json into the bundle (vite.config.ts), it is signed and published with the rest, and
 * scripts/check-live-update-current.mjs reads it back from the live site and compares it with the live database.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const BUILD_INFO_FILE = "build-info.json";
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAY_MS = 86_400_000;

/** "Oct 2026" -> 202610; null for anything else. The same ranking as src/lib/consent.ts and terms_version_rank(). */
export function termsRank(v) {
  const m = /^([A-Z][a-z]{2}) (\d{4})$/.exec(String(v ?? "").trim());
  const month = m ? MONTHS.indexOf(m[1]) : -1;
  return month < 0 ? null : Number(m[2]) * 100 + month + 1;
}

/** The two numbers from the app's own source. Throws when either is not where it was. */
export function readAppVersions(root) {
  const termsVersion = /^export const LATEST_TERMS_VERSION = "([^"]+)";/m.exec(readFileSync(join(root, "src/lib/consent.ts"), "utf8"))?.[1];
  const compatEpoch = Number(/^export const CLIENT_COMPAT_EPOCH = (\d+);/m.exec(readFileSync(join(root, "src/lib/clientCompat.ts"), "utf8"))?.[1]);
  if (termsRank(termsVersion) === null) throw new Error(`readAppVersions: LATEST_TERMS_VERSION in src/lib/consent.ts reads ${termsVersion}`);
  if (!Number.isInteger(compatEpoch) || compatEpoch <= 0) throw new Error(`readAppVersions: CLIENT_COMPAT_EPOCH in src/lib/clientCompat.ts reads ${compatEpoch}`);
  return { termsVersion, compatEpoch };
}

/**
 * The Terms version inside a bundle published before build-info.json existed: the one "Mon YYYY" in the compiled
 * TermsReconsentMount script, which compares the member's version with it and holds no other date.
 */
export function termsVersionInScript(code) {
  const found = [...new Set([...code.matchAll(/[`"']([A-Z][a-z]{2} \d{4})[`"']/g)].map((m) => m[1]).filter((v) => termsRank(v) !== null))];
  return found.length === 1 ? found[0] : null;
}

/** ota-20261223095045 / 20261223095045 -> Date (UTC). */
export function bundleDate(bundle) {
  const m = /^(\d{4})(\d\d)(\d\d)(\d\d)(\d\d)(\d\d)$/.exec(String(bundle));
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
}

/** Days a phone has to report the newest update, or the one before it, before the check goes red. */
export const PHONE_REPORT_DAYS = 3;
/** The line in src/lib/ota/otaUpdater.ts that reports a start. A bundle built without it cannot be asked for. */
export const REPORTS_STARTS = 'note("started"';

/**
 * Pure: is any iPhone running what we publish? `phones`: starts per bundle in the last PHONE_REPORT_DAYS days
 * ([{ bundle, starts }]). Between 2026-12-14 and 12-22 every phone refused the update and nothing said so.
 */
export function phoneProblems({ bundle, previous, phones }) {
  const wanted = [bundle, previous].filter(Boolean).map(String);
  if (phones.some((p) => wanted.includes(String(p.bundle)) && p.starts > 0)) return [];
  const seen = phones.map((p) => `${p.bundle} (${p.starts})`).join(", ") || "none at all";
  return [`no iPhone has started live update ${wanted.join(" or ")} in ${PHONE_REPORT_DAYS} days; starts reported: ${seen}. Updates may not be arriving`];
}

/**
 * Pure: what is wrong with the published bundle, in words; empty when nothing is.
 * `waiting`: ISO dates of the app changes on main made after the bundle was built.
 */
export function liveUpdateProblems({ bundle, info, db, waiting = [], now = Date.now(), maxDaysWaiting = 7 }) {
  const problems = [];
  const live = termsRank(db.terms);
  const inApp = termsRank(info.termsVersion);
  if (live === null) problems.push(`the database's Terms version reads "${db.terms}", not "Mon YYYY"`);
  else if (inApp === null) problems.push(`live update ${bundle} does not say which Terms version it knows`);
  else if (live > inApp) {
    problems.push(`the database asks for the "${db.terms}" Terms and live update ${bundle} knows only "${info.termsVersion}": iPhone members see the new Terms only after they are refused`);
  }
  // A bundle from before build-info.json states no epoch; its Terms are still checked.
  if (info.compatEpoch !== null && db.floor > info.compatEpoch) {
    problems.push(`the database serves apps from data version ${db.floor} up and live update ${bundle} is ${info.compatEpoch}: iPhone members can be stopped at "Update Louisiana Helpr to continue"`);
  }
  const oldest = waiting.map((d) => Date.parse(d)).filter(Number.isFinite).sort((a, b) => a - b)[0];
  if (oldest !== undefined && now - oldest > maxDaysWaiting * DAY_MS) {
    problems.push(`${waiting.length} app change(s) on main are not in live update ${bundle}; the oldest has waited ${Math.floor((now - oldest) / DAY_MS)} days (limit ${maxDaysWaiting})`);
  }
  return problems;
}
