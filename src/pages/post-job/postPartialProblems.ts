import { safeStorage } from "@/lib/safeStorage";
import { wordInLang } from "@/lib/i18n/inLang";

/**
 * JOB-056 (Jobs deep audit 12-03): what did not make it onto a job after its row was created (the access and parking
 * notes, the pet details, some or all photos). Posting goes straight on to Stripe, so a toast there is gone before it
 * can be read; the list is kept per job on this device and told on /payment-success, which stays on screen.
 */
export type PostPartialKind = "access" | "pets" | "photos";

const KEY_PREFIX = "helpr_post_partial_";
const KINDS: readonly PostPartialKind[] = ["access", "pets", "photos"];

/** Words for each problem, with where to fix it. JOB-055: pets have no Edit field, so the fix is a message. */
export const POST_PARTIAL_COPY: Record<PostPartialKind, string> = {
  access: "Your access and parking notes didn't save. Open the job and add them from Edit.",
  pets: "Your pet details didn't attach. Send your Helpr your pet's care details in Messages once you hire someone.",
  photos: "Some of your photos didn't upload. Add them again from the job page.",
};

/** The words for one problem, in the member's language. */
export function postPartialWords(kind: PostPartialKind): string {
  return wordInLang(`pjs.partial.${kind}`, POST_PARTIAL_COPY[kind]);
}

export function rememberPostPartial(jobId: string, kind: PostPartialKind): void {
  const kinds = new Set(readKinds(jobId));
  kinds.add(kind);
  safeStorage.setItem(KEY_PREFIX + jobId, JSON.stringify([...kinds]));
}

function readKinds(jobId: string): PostPartialKind[] {
  try {
    const raw = safeStorage.getItem(KEY_PREFIX + jobId);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? KINDS.filter((k) => parsed.includes(k)) : [];
  } catch {
    // A JSON.parse fallback: a damaged record has nothing to tell.
    return [];
  }
}

/** Read once: the list is removed as it is taken, so a reload does not tell it twice. */
export function takePostPartial(jobId: string | null | undefined): PostPartialKind[] {
  if (!jobId) return [];
  const kinds = readKinds(jobId);
  safeStorage.removeItem(KEY_PREFIX + jobId);
  return kinds;
}
