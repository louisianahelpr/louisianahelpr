/**
 * The signed proof-photo URLs this run holds, and the batches in flight (#1582), apart from the signer
 * (proofPhotoStorage.ts). Sign-out clears them (Q724: they are bearer links to another person's photos), and
 * authSignOut.ts rides every signed-in first screen; importing the signer for its reset put the signer and its
 * storage calls on /home's critical path (Q178, CI critical-path /home 295 KB gz, allowed 294). This module
 * imports nothing, so the reset stays synchronous and the signer loads only with the screens that show photos.
 * Guard: src/test/moduleCachesClearedOnSignOut.test.ts.
 */
type SignedEntry = { url: string; expiresAt: number };
export const signed = new Map<string, SignedEntry>();
export const inFlight = new Map<string, Promise<void>>();
export const pending = new Map<number, { paths: Set<string>; flush: Promise<void> }>();
// Bumped on every reset, so a batch that was already in flight when the
// previous account signed out cannot write its signed URLs back afterwards.
let generation = 0;

/** Which account's run the signer is in: a batch started under another one is dropped (proofPhotoStorage.ts). */
export function signGeneration(): number {
  return generation;
}

/** Forget every signed URL and pending batch: sign-out (authSignOut.ts) and tests. */
export function resetProofPhotoSignCache(): void {
  generation += 1;
  signed.clear();
  inFlight.clear();
  pending.clear();
}
