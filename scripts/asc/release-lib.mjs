// Shared lookups for the release-* App Store Connect scripts.

import { asc, ascAll } from "./asc-client.mjs";

export const BUNDLE_ID = process.env.ASC_BUNDLE_ID || "com.Helpr";

/** Writes happen only when the workflow's `apply` box was ticked. */
export const APPLY = process.env.ASC_APPLY === "1";

export async function findApp(token) {
  const apps = await ascAll(`/v1/apps?filter[bundleId]=${encodeURIComponent(BUNDLE_ID)}&limit=200`, token);
  if (!apps.length) throw new Error(`No app found for bundleId ${BUNDLE_ID}`);
  return apps[0];
}

export async function iosVersions(token, appId) {
  return ascAll(`/v1/apps/${appId}/appStoreVersions?filter[platform]=IOS&limit=50`, token);
}

/**
 * The age rating answers this app must carry (attribute names and values: Apple's
 * AgeRatingDeclarationUpdateRequest, read 2026-12-27).
 *   ageRatingOverrideV2     18+. Terms, Eligibility: 18 or older. The old `ageRatingOverride` stops at 17+ and is deprecated.
 *   sharedLocation          yes: a hired Helpr who taps "I'm On My Way" shares their live position with the poster.
 *   datingAndRelationships  no.
 *                           Apple requires these two answers with every update since 2026-11-16.
 *   messagingAndChat, userGeneratedContent   yes: chat, listings, job posts, reviews.
 *   parentalControls, ageAssurance           no: the app has neither (App Review 2.3.6, April 2026). Sign-up asks
 *                           members to say they are 18 or older; nothing verifies it (the ID check switch is off).
 */
export const AGE_RATING = {
  ageRatingOverrideV2: "EIGHTEEN_PLUS",
  sharedLocation: true,
  datingAndRelationships: false,
  messagingAndChat: true,
  userGeneratedContent: true,
  parentalControls: false,
  ageAssurance: false,
};

/** The answers that are missing or different; empty when the declaration is right. */
export function ageRatingGaps(attributes) {
  return Object.keys(AGE_RATING).filter((k) => attributes?.[k] !== AGE_RATING[k]);
}

/** The declaration of the app info in preparation, or of the live one (`live: true`) when nothing is. */
export async function ageRatingTarget(token, appId) {
  const infos = await ascAll(`/v1/apps/${appId}/appInfos?limit=10`, token);
  const stateOf = (x) => x.attributes?.state ?? x.attributes?.appStoreState ?? "";
  const isLive = (x) => /READY_FOR_(SALE|DISTRIBUTION)/.test(stateOf(x));
  for (const info of [...infos].sort((a, b) => Number(isLive(a)) - Number(isLive(b)))) {
    const r = await asc(`/v1/appInfos/${info.id}/ageRatingDeclaration`, { token }).catch((e) => {
      console.warn(`  app info ${info.id}: ${e.message}`);
      return null;
    });
    if (r?.data) return { decl: r.data, live: isLive(info), state: stateOf(info) };
  }
  return null;
}

export async function ageRatingDeclaration(token, appId) {
  return (await ageRatingTarget(token, appId))?.decl ?? null;
}
