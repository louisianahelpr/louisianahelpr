/**
 * FTU-1692 (review 12-03): the member told us where they are (a town or a ZIP on the profile). Until then Home's job
 * strips are not "near you" (their heading names the state) and Get started asks for a town. Its own module so the
 * tests that mock FirstJobHome keep Home drawing.
 */
export function profileHasTown(p: { location?: string | null; zip_code?: string | null } | null | undefined): boolean {
  return !!(p?.location ?? "").trim() || !!(p?.zip_code ?? "").trim();
}
