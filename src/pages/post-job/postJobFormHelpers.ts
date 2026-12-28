/**
 * Pure, side-effect-free helpers for the Post-a-Task form.
 *
 * Everything here is React-free and independently testable — the
 * orchestration and anything that needs hook closures stays in
 * usePostJobForm.ts and its sub-hooks.
 */
import { composeJobAddress } from "@/lib/geocode";

/**
 * THE one way the post form turns its address fields into the `location`
 * string ("street, city, ST zip"): the draft autosave, the job row, the quote
 * request and the map preview all call it. Empty parts are left out, so an
 * address with no street yet is "Delcambre, LA", never ", Delcambre, LA "
 * (lead, 2026-10-25: the owner's saved draft held exactly that). The ZIP is
 * normalised to its first five digits ("LA 7050170501" was once on every card).
 * parseLocationIntoFields reads every shape this writes back into the fields.
 */
export function composeLocationString(f: { streetAddress: string; city: string; addrState: string; zipCode: string }): string {
  return composeJobAddress({
    streetAddress: f.streetAddress,
    city: f.city,
    state: f.addrState,
    zipCode: f.zipCode.replace(/\D/g, "").slice(0, 5),
  });
}

/**
 * Parses a stored `location` string ("street, city, ST zip") back into the
 * discrete address fields. Used by both the one-tap rebook loader and the
 * draft restore path, which historically had identical inline parsing.
 *
 * A 2-part "City, ST" (or "City, ST 70501") is recognised explicitly, because
 * plenty of stored locations have no street — guest posts, older rows, and
 * anything created before the address fields were split apart.
 *
 * Those used to fall through to the catch-all below and land the WHOLE string
 * in `streetAddress`. Because the fallback also leaves city/state/zip alone,
 * they kept whatever was already in the form (the poster's profile defaults),
 * so reposting a "Baton Rouge, LA" job produced a street of "Baton Rouge, LA"
 * next to an unrelated city — and since the submit path recomposes
 * `"{street}, {city}, {state} {zip}"` verbatim, that nonsense was WRITTEN BACK
 * to the job row as "Baton Rouge, LA, Delcambre, LA, 70501". Observed on the
 * checkout Location row while verifying the repost flow.
 *
 * Mapping it to city/state instead leaves `streetAddress` empty, which the
 * submit gate already blocks on with "Add a street address" — the poster is
 * asked for the one field we genuinely don't know, instead of silently
 * shipping a corrupted address.
 *
 * When the string still can't be split confidently the whole value is returned
 * as the street address and the other fields are left untouched (the caller
 * decides how to apply them, keyed off whether `city` came back defined).
 */
export interface ParsedLocationFields {
  streetAddress: string;
  city?: string;
  addrState?: string;
  zipCode?: string;
}

/** "LA 70808", "LA", "Louisiana 70808-1234": the end of a stored address. */
const STATE_ZIP = /^([A-Za-z]{2}|louisiana)(?:\s+(\d{5}(?:-\d{4})?))?$/i;
/** A part that belongs to the street, never a town: "12 Main St", "Apt 12", "Unit B", "#4", "Bldg 2". */
const STREET_PART = /^(?:\d|#|(?:apt|apartment|unit|suite|ste|lot|bldg|building|floor|fl|room|rm|trailer|spc|space)\b)/i;

/**
 * JPO-03: read from the RIGHT. It used to take parts 1, 2 and 3, so "955 Lee Dr, Apt 12, Baton Rouge, LA 70808" came
 * back as the city "Apt 12", the state "Baton" and the ZIP "Rouge", and the job could post with the apartment gone.
 * The last part is the state and ZIP, the one before it the town, and everything left is the street.
 */
export function parseLocationIntoFields(location: string | null | undefined): ParsedLocationFields {
  const whole = { streetAddress: location || "" };
  const parts = (location || "").split(",").map((p) => p.trim()).filter(Boolean);
  if (/^(?:usa|united states)$/i.test(parts[parts.length - 1] ?? "")) parts.pop();
  // "..., LA, 70501": the ZIP on its own.
  const zipAlone = parts.length >= 2 && /^\d{5}(?:-\d{4})?$/.test(parts[parts.length - 1]) ? parts.pop() : undefined;
  const end = parts.length >= 2 ? STATE_ZIP.exec(parts[parts.length - 1]) : null;
  if (!end) return whole;
  const state = end[1].toLowerCase() === "louisiana" ? "LA" : end[1].toUpperCase();
  const before = parts.slice(0, -1);
  // "12 Main St, LA 70501" or "12 Main St, Apt 4, LA 70501" (a draft with no town yet): no part of it is a town.
  const hasTown = !STREET_PART.test(before[before.length - 1]);
  return {
    streetAddress: (hasTown ? before.slice(0, -1) : before).join(", "),
    city: hasTown ? before[before.length - 1] : "",
    addrState: state,
    // Deliberately "" rather than leaving the previous value: we are loading ONE specific job's address, so a zip left
    // over from a different address is worse than an empty required field.
    zipCode: end[2] ?? zipAlone ?? "",
  };
}

/**
 * The "Materials I'll provide" note as it is posted (Q1461): the trimmed note
 * when the poster switched the toggle on and wrote something, else null. It is
 * stored on its own public column, jobs.materials_note. It used to be glued
 * into special_requirements ahead of the Access & Parking notes behind a
 * "Materials I'll provide: " prefix, where no Helpr ever saw either.
 */
export function materialsNoteForPost(opts: { includeMaterials: boolean; materialsNote: string }): string | null {
  const note = opts.materialsNote.trim();
  return opts.includeMaterials && note ? note : null;
}


/**
 * Scroll the first invalid field into view so the user can see it even on a
 * small screen (SE: 375×667, ~550px usable). Uses the element's native `id`
 * attribute — every form field already has one. Focuses after scrolling when
 * the element is focusable (inputs / textareas); non-focusable targets (divs
 * used as scroll anchors) get scroll-only. `block: "center"` keeps the label
 * visible above the field.
 */
export function scrollToField(id: string, tries = 0) {
  const el = document.getElementById(id);
  if (!el) return;
  // Post a Job is four screens (FormStep); a refused field may sit on a
  // screen that is not showing. Its screen listens for this and opens first,
  // so the poster lands ON the field the toast names, never on a hidden one.
  const page = el.closest<HTMLElement>("[data-form-page]");
  if (page?.hidden && tries < 5) {
    page.dispatchEvent(new CustomEvent("lh:show-form-page", { bubbles: true }));
    setTimeout(() => scrollToField(id, tries + 1), 50);
    return;
  }
  // JOB-062: the field may sit in a closed "More options" fold (OptionalExtras): it opens first, the way a hidden
  // page does, so a repost's empty repeat days can be found.
  const fold = el.closest<HTMLElement>("[data-flat-group]");
  if (fold && !fold.hasAttribute("data-open") && tries < 5) {
    fold.dispatchEvent(new CustomEvent("lh:open-fold"));
    setTimeout(() => scrollToField(id, tries + 1), 50);
    return;
  }
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  if (typeof (el as HTMLInputElement).focus === "function" && el.tagName !== "DIV") {
    setTimeout(() => (el as HTMLInputElement).focus(), 350);
  }
}
