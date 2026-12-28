// The App Store age rating: 18+, because members must be 18 or older (owner 2026-12-27; FTU-1571, IOS-08).
//
// Apple's questions alone work out to 4+ for this app (nothing in it is objectionable), and Apple says an app whose
// terms set a higher minimum age MUST override the rating to match it:
// https://developer.apple.com/help/app-store-connect/manage-app-information/set-an-app-age-rating/
// What this sets, and why each is true, is AGE_RATING in release-lib.mjs.
//
// NEEDS A VERSION IN PREPARATION. The rating is not one of the properties Apple lets you edit on a live app
// ("Required, localizable, and editable properties"), so run ios-metadata.yml first: it creates the version named in
// fastlane/ios_app_metadata.yml. The new rating shows on the App Store when that version is released.
//
// Dry run unless the workflow's `apply` box is ticked (ASC_APPLY=1). Prints the declaration before and after.
//
// Run: gh workflow run asc-iap.yml -f mode=release-age-rating [-f apply=true]

import { mintToken, asc } from "./asc-client.mjs";
import { APPLY, AGE_RATING, ageRatingGaps, ageRatingTarget, findApp } from "./release-lib.mjs";

const token = mintToken();
const app = await findApp(token);
const target = await ageRatingTarget(token, app.id);
if (!target) {
  console.error("No age rating declaration found");
  process.exit(1);
}
const show = (d, label) => {
  console.log(label);
  for (const [k, v] of Object.entries(d.attributes ?? {})) console.log(`  ${k} = ${JSON.stringify(v)}`);
};
const { decl, live, state } = target;
show(decl, `BEFORE (id=${decl.id}, app info state=${state})`);

const gaps = ageRatingGaps(decl.attributes);
if (!gaps.length) {
  console.log("\nAlready 18+ with every question answered. Nothing to do.");
  process.exit(0);
}
const changes = Object.fromEntries(gaps.map((k) => [k, AGE_RATING[k]]));
console.log(`\nCHANGE ${JSON.stringify(changes)}`);
if (live) {
  console.log("This is the LIVE listing: no version is in preparation, and Apple only takes a new rating with one.");
  console.log("Run ios-metadata.yml first (it creates the version), then this again.");
  if (APPLY) process.exit(1);
}
if (!APPLY) {
  console.log("DRY RUN: tick apply to write");
  process.exit(0);
}
await asc(`/v1/ageRatingDeclarations/${decl.id}`, {
  method: "PATCH",
  token,
  body: { data: { type: "ageRatingDeclarations", id: decl.id, attributes: changes } },
});
const after = await ageRatingTarget(token, app.id);
show(after.decl, "\nAFTER");
const still = ageRatingGaps(after.decl.attributes);
if (still.length) {
  console.error(`NOT APPLIED: ${still.join(", ")}`);
  process.exit(1);
}
