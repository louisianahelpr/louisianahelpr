/**
 * W-DRAFT (walk 12-29): "Trim my two oak trees" was a saved draft; one tap on a category, or on a template, and two
 * seconds later the autosave had written the new, still empty form over it (on the device and the account). The entry
 * screen still said "Pick up your draft", with nothing in it.
 *
 * A form that is not the saved draft leaves that draft alone until the poster has put words of their own in it: a title,
 * details or a price, not an address filled from their profile and not a template's text.
 */
export interface DraftGuard {
  /** This form IS the saved draft: it was opened from it, a link filled it, or it has been saved this visit. */
  holdsIt: boolean;
  /** What a template put in the form, or null. */
  template: { title: string; description: string } | null;
}

export function keepsOlderDraft(
  guard: DraftGuard,
  form: { title?: string; description?: string; budget?: string },
  /** A draft is saved, or it is not known yet whether one is. */
  mayHaveOne: boolean,
): boolean {
  if (guard.holdsIt || !mayHaveOne) return false;
  const own = (now: string | undefined, given: string | undefined) => !!now?.trim() && now !== given;
  return !own(form.title, guard.template?.title) && !own(form.description, guard.template?.description) && !form.budget?.trim();
}
