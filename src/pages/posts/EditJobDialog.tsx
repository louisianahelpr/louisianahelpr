import { useState, useEffect, useId, useMemo } from "react";
import { Switch } from "@/components/ui/switch";
import { TimePickerWheel } from "@/components/TimePickerWheel";
import { DatePickerField } from "@/components/DatePickerField";
import { supabase } from "@/integrations/supabase/client";
import { lifecycleErrorMessage } from "@/lib/lifecycleErrors";
import type { Database, TablesUpdate } from "@/integrations/supabase/types";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import {
  Dialog,
  DialogCallout,
  DialogContent,
  DialogFooter,
  DialogBody,
  DialogHero,
  DialogBody,
  DialogPrimaryAction,
  DialogSecondaryAction,
} from "@/components/ui/dialog";
// `Lock` is the lucide glyph, imported explicitly. Without this line the
// identifier still RESOLVES — to the DOM global `Lock` (the Web Locks API
// interface in lib.dom.d.ts) — so the file parses and only a full `tsc`
// catches it. Same trap for Range / Selection / Notification / Image / Text.
import { Lock } from "lucide-react";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enEditJob";
import { useLanguage } from "@/lib/i18n/language";
import { AddressBlock } from "@/components/postjob/AddressBlock";
import { composeLocationString, parseLocationIntoFields } from "../post-job/postJobFormHelpers";
import { zipBlocks, zipProblem, zipProblemWords } from "../post-job/zipCheck";
import { resolveParishByZip } from "@/lib/parishLookup";
import { toast } from "sonner";
import { hapticError, hapticSuccess } from "@/lib/haptics";
import { unwrapMutation, mutationErrorMessage } from "@/lib/mutationResult";
import { categories, type Job } from "../../components/job-card/activityConstants";
import { todayLocalISO } from "@/lib/dateUtils";
import { formatPriceExact } from "@/lib/format";
import { computeJobExpiresAt, isScheduleTooSoon } from "@/lib/jobExpiry";
import { scheduleTooSoonCopy } from "@/lib/jobScheduleCopy";
import { asksTaxKind, isLaborTaxable, taxKindFor } from "@/lib/salesTax";
import { useJobAccessNote } from "@/hooks/useJobAccessNote";
import { saveJobAccessNote } from "@/lib/jobAccessNotes";
import { geocodeAddress } from "@/lib/geocode";
import { hasDateWindow, jobDayLabel } from "@/lib/jobDateWindow";

interface EditJobDialogProps {
  job: Job | null;
  onClose: () => void;
  onSaved: () => void;
}

// Section heading — a Bodoni-italic chapter label with a trailing hairline
// rule, mirroring the Post-a-Task SectionCard header but light enough for a
// dialog.
function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <span
        className="font-display font-bold whitespace-nowrap text-ds-15"
        style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.012em" }}
      >
        {children}
      </span>
      <span className="flex-1 h-px" style={{ background: "hsl(var(--olivewood) / 0.14)" }} />
    </div>
  );
}

export const EDIT_JOB_TITLE_MAX = 32;
export const EDIT_JOB_DESCRIPTION_MAX = 1000;

/** What is wrong with the title or description, in words naming the field; null when both are fine. */
export function editJobTextProblem(title: string, description: string): string | null {
  const t = [...title.trim()].length;
  const d = [...description.trim()].length;
  if (t === 0) return wordInLang("ej.needTitle", "Add a job title.");
  if (t > EDIT_JOB_TITLE_MAX) return wordInLang("ej.longTitle", `Shorten the job title to ${EDIT_JOB_TITLE_MAX} characters or fewer.`, { n: EDIT_JOB_TITLE_MAX });
  if (d === 0) return wordInLang("ej.needDescription", "Add a description.");
  if (d > EDIT_JOB_DESCRIPTION_MAX) return wordInLang("ej.longDescription", `Shorten the description to ${EDIT_JOB_DESCRIPTION_MAX} characters or fewer.`, { n: EDIT_JOB_DESCRIPTION_MAX });
  return null;
}

/** The address as Post a job's four fields hold it. */
interface AddressFields { streetAddress: string; city: string; addrState: string; zipCode: string }
const addressFieldsOf = (location: string | null | undefined): AddressFields =>
  ({ city: "", addrState: "LA", zipCode: "", ...parseLocationIntoFields(location) });

/** JOB-069: the confirm's one line, how many people applied and that they hear about it. */
export function applicantsToldLine(n: number): string {
  return n === 1
    ? wordInLang("ej.toldOne", "1 person applied. We'll tell them what changed.")
    : wordInLang("ej.toldMany", `${n} people applied. We'll tell them what changed.`, { n });
}

/** JOB-228: the access note was saved, then the job's other changes were refused. */
export const NOTE_SAVED_REST_NOT = "Your access note was saved, but your other changes weren't.";

export function EditJobDialog({ job, onClose, onSaved }: EditJobDialogProps) {
  // JOB-059: the whole sheet in the member's language (enEditJob.ts / esEditJob.ts).
  useLanguage();
  // A0-L1: one id for "Date needed" and whichever date control is showing.
  const dateId = useId();
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<string>("other");
  // JOB-069: an open job's address is edited in Post a job's own address fields. `location` stays the saved string
  // until a field really changes, so a save that never touched it does not re-geocode the job.
  const [address, setAddress] = useState<AddressFields>(() => addressFieldsOf(job?.location));
  const setAddressField = (patch: Partial<AddressFields>) => setAddress((prev) => ({ ...prev, ...patch }));
  const savedAddress = useMemo(() => composeLocationString(addressFieldsOf(job?.location)), [job?.location]);
  const composedAddress = composeLocationString(address);
  const addressChanged = !!job && !job.helper_id && composedAddress !== savedAddress;
  const location = addressChanged ? composedAddress : (job?.location ?? "");
  // JOB-050's rule for a changed ZIP: one Louisiana doesn't have is said under the field and is not saved.
  const [zipNotFound, setZipNotFound] = useState<string | null>(null);
  const zipDigits = address.zipCode.replace(/\D/g, "");
  useEffect(() => {
    if (!addressChanged || zipDigits.length !== 5) { setZipNotFound(null); return; }
    let live = true;
    void resolveParishByZip(zipDigits).then((r) => { if (live) setZipNotFound(r.status === "unknown-zip" ? r.zip : null); });
    return () => { live = false; };
  }, [addressChanged, zipDigits]);
  const zipIssue = addressChanged ? zipProblem(address.zipCode, zipNotFound) : null;
  const [dateNeeded, setDateNeeded] = useState("");
  const [startTime, setStartTime] = useState("");
  const [isFlexible, setIsFlexible] = useState(false);
  const [, setBudget] = useState("");
  // Q1461: the two notes the post form collects, stored apart. Materials is
  // on the job row (public); Access & Parking is in job_access_notes (the
  // poster and the booked Helpr only), read here through RLS as the poster.
  const [materialsNote, setMaterialsNote] = useState("");
  const [accessNote, setAccessNote] = useState("");
  const [accessTouched, setAccessTouched] = useState(false);
  const savedAccess = useJobAccessNote(job?.id, !!job) ?? "";
  const [requirePhotoProof, setRequirePhotoProof] = useState(true);
  const [saving, setSaving] = useState(false);
  // Board 66/172 slice 4: once anyone has applied, the category stays (the server refuses the change,
  // category_locked_after_applications). Read here only to grey the picker and say why; a failed read leaves the
  // picker open and the server still holds the rule, so the error is deliberately not surfaced.
  const [hasApplicants, setHasApplicants] = useState(false);
  // JOB-069: the ones still waiting on an answer are the ones the database tells about an edit
  // (notify_applicants_of_open_job_edit), so they are the ones the save confirm counts.
  const [waitingApplicants, setWaitingApplicants] = useState(0);
  useEffect(() => {
    setHasApplicants(false);
    setWaitingApplicants(0);
    if (!job?.id || job.helper_id) return;
    let live = true;
    try {
      void Promise.resolve(
        supabase.from("applications").select("status").eq("job_id", job.id),
      ).then((res) => {
        if (!live || !res || res.error) return;
        const rows = res.data ?? [];
        setHasApplicants(rows.length > 0);
        setWaitingApplicants(rows.filter((row) => row.status === "pending").length);
      }).catch(() => {});
    } catch {
      // Best-effort read (see above): the server holds the rule either way.
    }
    return () => { live = false; };
  }, [job?.id, job?.helper_id]);
  const [showConfirm, setShowConfirm] = useState(false);
  const [showDiscard, setShowDiscard] = useState(false);

  // Reset all fields when job changes (prepopulate)
  useEffect(() => {
    if (job) {
      setTitle(job.title || "");
      setDescription(job.description || "");
      setCategory(job.category || "other");
      setAddress(addressFieldsOf(job.location));
      setDateNeeded(job.date_needed || "");
      setStartTime(job.start_time || "");
      setIsFlexible(job.is_flexible_schedule ?? false);
      setBudget(job.budget?.toString() || "");
      setMaterialsNote(job.materials_note || "");
      setAccessTouched(false);
      // `?? true` mirrors the column's own NOT NULL DEFAULT, so a row read by a
      // client older than the migration prepopulates as "required" rather than
      // silently saving the requirement away.
      setRequirePhotoProof((job as { require_photo_proof?: boolean | null }).require_photo_proof ?? true);
    }
  }, [job]);

  useEffect(() => {
    if (!accessTouched) setAccessNote(savedAccess);
  }, [savedAccess, accessTouched]);

  // JOB-053 (audit 12-03): a moved schedule follows the post form's rule, at least 2 hours out (isScheduleTooSoon,
  // the same check as Post a job's submit). Only when the date or time changed: a typo fix on a job whose day is
  // near must still save.
  const movedTooSoon = () => {
    if (!job || job.helper_id) return false;
    const moved = dateNeeded !== (job.date_needed || "") || startTime !== (job.start_time || "");
    if (!moved) return false;
    return isScheduleTooSoon(hasDateWindow(job) && dateNeeded === job.date_needed ? job.date_window_end! : dateNeeded, startTime);
  };

  // Everything that stops a save, in words, checked before the confirm so nobody confirms a refused edit.
  const saveProblem = (): string | null => {
    // Same rule as the post wizard and the jobs_start_time_required CHECK: a
    // job names a start time or is flexible. Said here instead of letting the
    // server refuse the row with a constraint error.
    if (!isFlexible && !startTime) return wordInLang("ej.needStart", "Pick a start time, or mark the schedule as flexible.");
    // Audit 11-20 night #16: the same checks as the post form (jobs_title_length / jobs_description_length:
    // 32 and 1000), said by field name instead of a refused save or a blank job card. Only while the fields
    // can be edited (they lock once a Helpr is booked).
    if (!hasHelper) {
      const problem = editJobTextProblem(title, description);
      if (problem) return problem;
    }
    // JOB-069: a changed address is a whole one, as on Post a job.
    if (addressChanged) {
      if (!address.streetAddress.trim()) return wordInLang("postJob.err.street", "Add a street address.");
      if (!address.city.trim()) return wordInLang("postJob.err.city", "Add a city.");
      if (!address.zipCode.trim()) return wordInLang("postJob.err.zip", "Add a zip code.");
      if (zipIssue && zipBlocks(zipIssue)) return zipProblemWords(zipIssue, address.zipCode);
    }
    if (movedTooSoon()) return scheduleTooSoonCopy();
    return null;
  };

  const save = async () => {
    if (!job) return;
    setSaving(true);
    const scheduleChanged =
      dateNeeded !== (job.date_needed || "") || startTime !== (job.start_time || "");
    const updateData: TablesUpdate<"jobs"> = {
      title: title.trim(), description: description.trim(),
      // The Select below offers only `categories` values (the job_category enum).
      category: category as Database["public"]["Enums"]["job_category"],
      location: location.trim(), date_needed: dateNeeded, start_time: startTime || null,
      // Editable after posting (2026-10-02). It was never written here, so a
      // poster who forgot the box at post time had to delete and repost.
      is_flexible_schedule: isFlexible,
      // Only when it changed: a key the database does not have yet would fail
      // the whole save in the minutes between the web deploy and db-deploy.
      ...(materialsNote.trim() !== (job.materials_note ?? "") ? { materials_note: materialsNote.trim() || null } : {}),
      require_photo_proof: requirePhotoProof,
      // Owner 2026-11-06: a category that does not ask the taxed-kind question has no answer, so moving a job there
      // clears it (else a Cleaning + carpet job edited to Yard work stayed taxed with no question to change it).
      // Audit 11-21 (S32): moving to a category that does not offer the answer clears it the same way. Only on a move
      // (lh-money-escrow review): a job answered before the per-category lists keeps its answer when its category
      // stays, or every save of a funded or booked job would be refused (enforce_funded_category_tax_class,
      // enforce_poster_jobs_money_lock) and an unfunded one would quietly lose its tax.
      ...(((job as { tax_kind?: string | null }).tax_kind ?? null) != null && (!asksTaxKind(category) || (category !== job.category && taxKindFor(category, (job as { tax_kind?: string | null }).tax_kind) == null)) ? { tax_kind: null } : {}),
      // Moving the schedule MUST move the listing expiry with it. It didn't:
      // a job pushed 08-31 -> 09-03 kept its 08-31 expires_at, which is what
      // the feed and the map filter on, so the poster's paid listing stayed
      // invisible with no in-app way to un-expire it short of re-posting and
      // paying again. Recomputed from the same rule the post wizard uses.
      //
      // Only written when the schedule actually moved — a poster fixing a typo
      // on a job whose date genuinely lapsed must not resurrect the listing.
      // trg_job_expiry_floor (20260831201631) enforces the same recompute
      // server-side, so this also holds for any other client.
      // Q2408: a week-window job keeps its window while its first day is unchanged, so its listing still runs to the
      // window's last day; a new first day makes it a one-day job (trg_job_date_window_clear clears the window).
      ...(scheduleChanged
        ? { expires_at: computeJobExpiresAt(hasDateWindow(job) && dateNeeded === job.date_needed ? job.date_window_end! : dateNeeded, startTime) }
        : {}),
    };
    // Once a Helpr is booked the place and details are locked server-side
    // (enforce_poster_jobs_money_lock, Q1204), so a booked job sends only the
    // one field the lock leaves open: photo proof, turned OFF. Everything else
    // is simply not sent (a re-trimmed location would read as a change).
    // Q1499: a changed address sends its own map point. Without one the
    // database clears the old pin (zzzzzz_jobs_location_clears_coords) and the
    // geocoder refills it later; best-effort, like the post wizard's.
    if (!job.helper_id && location.trim() !== (job.location ?? "").trim()) {
      const point = await geocodeAddress(location.trim());
      if (point) Object.assign(updateData, { latitude: point.latitude, longitude: point.longitude });
    }
    const payload: TablesUpdate<"jobs"> = job.helper_id ? { require_photo_proof: requirePhotoProof } : updateData;
    // JOB-228: once the note is saved (and the booked Helpr told), a refused jobs write is a HALF save; say so.
    let noteSaved = false;
    try {
      // The access note FIRST: it is the write most likely to be refused (the
      // contact scan), and refused first it leaves nothing half-saved. NOT
      // locked by a booking (owner answer 3, 2026-10-06): the poster may
      // change it until the job ends, and the database tells the booked
      // Helpr(s) (job_access_notes_changed).
      if (job.status !== "completed" && job.status !== "cancelled" && accessNote.trim() !== savedAccess.trim()) {
        await saveJobAccessNote(job.id, accessNote);
        noteSaved = true;
      }
      unwrapMutation(
        await supabase.from("jobs").update(payload).eq("id", job.id).select("id"),
        { action: "save these changes" },
      );
      hapticSuccess();
      onSaved();
      onClose();
    } catch (err) {
      hapticError();
      if (noteSaved) {
        toast.error(`${wordInLang("ej.noteSavedRestNot", NOTE_SAVED_REST_NOT)} ${lifecycleErrorMessage(err) ?? mutationErrorMessage(err, wordInLang("ej.tryThemAgain", "Please try them again."))}`);
        onSaved();
      } else {
        toast.error(lifecycleErrorMessage(err) ?? mutationErrorMessage(err, wordInLang("ej.couldNotSave", "We couldn't save your changes. Please try again.")));
      }
    } finally {
      setSaving(false);
    }
  };

  const handleSaveClick = () => {
    const problem = saveProblem();
    if (problem) {
      toast.error(problem);
      return;
    }
    // JOB-069: the confirm is for the people who applied. Nobody waiting, or only the private access note changed
    // (no applicant is told about that one): one tap saves.
    if (waitingApplicants > 0 && jobChanged) {
      setShowConfirm(true);
      return;
    }
    void save();
  };

  // Dirty check — did the user actually edit anything? Compares current
  // form state against the job's persisted values. Used to gate the
  // Discard-changes prompt on close so a user who opened the dialog and
  // typed nothing exits with one tap (no confirm), while a user with
  // unsaved edits sees "Discard changes?" instead of losing them silently.
  const jobChanged = !!job && (
    title !== (job.title || "") ||
    description !== (job.description || "") ||
    category !== (job.category || "other") ||
    location !== (job.location || "") ||
    dateNeeded !== (job.date_needed || "") ||
    startTime !== (job.start_time || "") ||
    isFlexible !== (job.is_flexible_schedule ?? false) ||
    materialsNote !== (job.materials_note || "") ||
    // FTU-0256 (audit 12-16): turning photo proof off (the one change a booked job takes) is an edit too.
    requirePhotoProof !== ((job as { require_photo_proof?: boolean | null }).require_photo_proof ?? true)
  );
  const isDirty = jobChanged || (!!job && accessNote.trim() !== savedAccess.trim());

  const handleClose = (nextOpen: boolean) => {
    if (nextOpen) return; // Radix passes true on programmatic open — no-op
    if (isDirty) {
      setShowDiscard(true);
      return;
    }
    onClose();
  };

  const confirmDiscard = () => {
    setShowDiscard(false);
    onClose();
  };

  if (!job) return null;

  const hasHelper = !!job.helper_id;
  const locked = hasHelper;
  // Owner answer 3: the access notes stay editable after booking, until the job ends.
  const jobEnded = job.status === "completed" || job.status === "cancelled";
  const accessChanged = accessNote.trim() !== savedAccess.trim();
  // The only edit a booked job still takes (Q1204): relaxing photo proof.
  // Turning it ON is refused by the server once booked, so a job that already
  // has it off offers no switch, and Save needs that one change to be made.
  const savedPhotoProof = (job as { require_photo_proof?: boolean | null }).require_photo_proof ?? true;
  const bookedNothingToSave = hasHelper && requirePhotoProof === savedPhotoProof && !accessChanged;
  // ME-010: sales tax was charged at checkout from the category, so a paid job
  // cannot cross between taxed and untaxed categories (the server refuses it:
  // trg_funded_category_tax_class). Same funded test as the money lock.
  const funded = (job.payment_status ?? "unpaid") !== "unpaid" || !!job.stripe_session_id;
  // The poster's taxed-kind answer counts too (Q2083, owner Option 1). When
  // this read carries no tax_kind it reads as none: that can only block an edit
  // the server would allow, never allow one it refuses.
  const jobTaxKind = (job as { tax_kind?: string | null }).tax_kind ?? null;
  // The answer the job WOULD carry in that category: none where the question is not asked (save clears it).
  // The job's own category keeps its answer (see the save above), so it is never greyed.
  const crossesTaxClass = (value: string) =>
    funded && value !== job.category && isLaborTaxable(value, taxKindFor(value, jobTaxKind)) !== isLaborTaxable(job.category, jobTaxKind);

  return (
    <>
    <Dialog open={!!job} onOpenChange={handleClose}>
      {/* NOT `role="alertdialog"` — that is the shared Dialog kit's signal
          that every DialogPrimaryAction/DialogSecondaryAction inside auto-
          wraps in DialogPrimitive.Close (see MaybeClose in ui/dialog.tsx).
          This is a real editable FORM, not a confirm: Save changes must only
          open the "Save These Changes?" confirm below, and let THAT dialog's
          own action decide. With the role on, one click did both — opened
          the confirm dialog AND self-closed via Close, which fired
          handleClose(false), saw isDirty, and opened "Discard Your
          Changes?" on top of it in the same click — so the save button
          silently never saved anything the confirm dialog didn't first
          survive. */}
      {/* Design audit r3 #19: the title is "Edit job" (was the job name in straight quotes, and it changed as you
          typed); the saved job name is a muted line under it; keepClose gives the sheet its X like Report, Trade,
          Wanted and Edit listing. r3 #5: field labels are 14 px sentence case like every other form (were 11 px
          uppercase eyebrows). Guard: src/test/auditR3Mediums.test.tsx. */}
      <DialogContent keepClose>
        <DialogHero title={wordInLang("ej.title", "Edit job")} />
        {job.title ? <p className="-mt-2 truncate text-ds-14 text-muted-foreground" data-edit-job-name="">{job.title}</p> : null}
        <div className="space-y-5">
          {locked && (
            <DialogCallout icon={Lock}>
              {wordInLang("ej.locked", "The place and details are locked once a Helpr is booked. You can still update the access and parking notes here; your Helpr is told.")}
            </DialogCallout>
          )}
          {/* Board 172 (owner 2026-10-21): the price is locked after posting, said here rather than left to guess. */}
          <div className="flex items-start justify-between gap-3 rounded-ds-md border border-border px-3.5 py-3" data-edit-price-locked="">
            <div className="min-w-0">
              <p className="text-ds-14 font-semibold text-foreground">{wordInLang("ej.price", "Price")}{typeof job.budget === "number" && job.budget > 0 ? <> · <span className="tabular-nums text-[hsl(var(--sienna-ink))]">${formatPriceExact(job.budget)}</span></> : null}</p>
              {/* FTU-0238: a card-held job has not been charged; a paid one is told the cancel screen shows what comes back. */}
              <p className="text-ds-12 text-muted-foreground">{job.payment_status === "held" ? wordInLang("ej.priceHeld", "Set when you posted. Your card isn't charged until a Helpr accepts.") : wordInLang("ej.pricePaid", "Set when you paid. To change it, cancel and post again. The cancel screen shows what comes back to you before you confirm.")}</p>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 text-ds-12 font-semibold text-muted-foreground"><Lock className="h-3.5 w-3.5" aria-hidden />{wordInLang("ej.lockedTag", "Locked")}</span>
          </div>

          {/* ── The task — what it is ─────────────────────────────────── */}
          <section className="space-y-4">
            <SectionHeading>{wordInLang("ej.theJob", "The job")}</SectionHeading>
            <div className="space-y-1.5">
              <Label className="text-ds-14 font-sans font-semibold text-foreground">{wordInLang("ej.titleLabel", "Title")}</Label>
              <Input aria-label={wordInLang("ej.titleAria", "Job title")} value={title} onChange={(e) => setTitle(e.target.value)} maxLength={EDIT_JOB_TITLE_MAX} disabled={hasHelper} autoCapitalize="sentences" enterKeyHint="next" />
            </div>
            <div className="space-y-1.5">
              <Label className="text-ds-14 font-sans font-semibold text-foreground">{wordInLang("ej.description", "Description")}</Label>
              <Textarea aria-label={wordInLang("ej.description", "Description")} value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={EDIT_JOB_DESCRIPTION_MAX} disabled={hasHelper} autoCapitalize="sentences" />
              <p className="text-ds-13 text-muted-foreground" data-street-hint="">{wordInLang("jp.streetHint", "Leave your street address out. Helprs get it after they accept.")}</p>
            </div>
            <div className="space-y-1.5">
              <Label className="text-ds-14 font-sans font-semibold text-foreground">{wordInLang("ej.category", "Category")}</Label>
              <Select value={category} onValueChange={setCategory} disabled={hasHelper || hasApplicants}>
                <SelectTrigger aria-label={wordInLang("ej.category", "Category")}><SelectValue /></SelectTrigger>
                <SelectContent>
                  {categories.map((c) => <SelectItem key={c.value} value={c.value} disabled={crossesTaxClass(c.value)}>{wordInLang(`jc.${c.value}`, c.label)}</SelectItem>)}
                </SelectContent>
              </Select>
              {hasApplicants && !hasHelper && (
                <p className="text-ds-12 text-muted-foreground" data-testid="category-applicants-lock-hint">
                  {wordInLang("ej.categoryApplied", "People have applied to this kind of work, so the category stays. Applicants are told when you change the date, time, place or details.")}
                </p>
              )}
              {funded && !hasHelper && !hasApplicants && (
                <p className="text-ds-12 text-muted-foreground" data-testid="category-tax-lock-hint">
                  {wordInLang("ej.categoryTax", "Sales tax was set by this category when you paid, so some categories are unavailable.")}
                </p>
              )}
            </div>
          </section>

          {/* ── When & where — the logistics ──────────────────────────── */}
          <section className="space-y-4">
            <SectionHeading>{wordInLang("ej.whenWhere", "When & where")}</SectionHeading>
            {hasHelper ? (
              <div className="space-y-1.5">
                <Label className="text-ds-14 font-sans font-semibold text-foreground">{wordInLang("ej.location", "Location")}</Label>
                <Input aria-label={wordInLang("ej.location", "Location")} className="text-ellipsis" value={location} readOnly disabled={hasHelper} />
              </div>
            ) : (
              // JOB-069: Post a job's address fields (search, city list, ZIP check), not one free-text line that could
              // save an address with no ZIP. Its own "Location" label heads it.
              <AddressBlock
                key={job.id}
                streetAddress={address.streetAddress}
                setStreetAddress={(v) => setAddressField({ streetAddress: v })}
                city={address.city}
                setCity={(v) => setAddressField({ city: v })}
                addrState={address.addrState}
                setAddrState={(v) => setAddressField({ addrState: v })}
                zipCode={address.zipCode}
                setZipCode={(v) => setAddressField({ zipCode: v })}
                zipWarning={zipIssue ? zipProblemWords(zipIssue, address.zipCode) : null}
                privacyLine={false}
              />
            )}
            <div className="space-y-1.5">
              <Label htmlFor={dateId} className="text-ds-14 font-sans font-semibold text-foreground">{wordInLang("ej.dateNeeded", "Date needed")}</Label>
              {hasHelper ? (
                // When a helpr is locked in, the field is read-only. Show a
                // disabled Input mirroring the locked state of the other
                // fields in this dialog rather than a non-interactive
                // DatePickerField (which has no `disabled` styling).
                <Input id={dateId} type="date" value={dateNeeded} disabled readOnly />
              ) : (
                <DatePickerField
                  id={dateId}
                  value={dateNeeded}
                  onChange={setDateNeeded}
                  min={todayLocalISO()}
                />
              )}
              {hasDateWindow(job) && (
                <p className="text-ds-12 text-muted-foreground" data-testid="edit-week-window">
                  {jobDayLabel(job)}. {wordInLang("ej.weekWindow", "Changing the day makes it a one-day job.")}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label className="text-ds-14 font-sans font-semibold text-foreground">{wordInLang("ej.startTime", "Start time")}</Label>
              <TimePickerWheel value={startTime} onChange={setStartTime} disabled={hasHelper} />
            </div>
            {/* Same control shape as the photo-proof row below, same copy as
                the post wizard's Flexible Schedule box (LogisticsSection). */}
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <Label htmlFor="edit-flexible-schedule" className="text-ds-14 font-sans font-semibold text-foreground">
                  {wordInLang("ej.flexible", "Flexible schedule")}
                </Label>
                <p className="text-ds-11 mt-1 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                  {wordInLang("ej.flexibleNote", "Any time that day works. Leave the start time blank, or set one the Helpr can shift either way.")}
                </p>
              </div>
              <Switch
                id="edit-flexible-schedule"
                checked={isFlexible}
                onCheckedChange={setIsFlexible}
                disabled={hasHelper}
                aria-label={wordInLang("ej.flexible", "Flexible schedule")}
              />
            </div>
          </section>

          {/* ── Anything else — optional extras ───────────────────────── */}
          <section className="space-y-4">
            <SectionHeading>{wordInLang("ej.anythingElse", "Anything else")}</SectionHeading>
            {/* Q1461: the post form's two notes, under the post form's labels.
                Both lock with the other details once a Helpr is booked. */}
            <div className="space-y-1.5">
              <Label className="text-ds-14 font-sans font-semibold text-foreground">{wordInLang("ej.materials", "Materials I'll provide")}</Label>
              <Textarea aria-label={wordInLang("ej.materials", "Materials I'll provide")} value={materialsNote} onChange={(e) => setMaterialsNote(e.target.value)} rows={2} maxLength={500} disabled={hasHelper} autoCapitalize="sentences" placeholder={wordInLang("ej.materialsPh", "Optional. Everyone viewing the job sees this.")} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-ds-14 font-sans font-semibold text-foreground">{wordInLang("ej.access", "Access & parking notes")}</Label>
              <Textarea aria-label={wordInLang("ej.accessAria", "Access and parking notes")} value={accessNote} onChange={(e) => { setAccessTouched(true); setAccessNote(e.target.value); }} rows={2} maxLength={500} disabled={jobEnded} autoCapitalize="sentences" placeholder={wordInLang("ej.accessPh", "Gate codes, where to park, which door… Only your booked Helpr sees these.")} />
            </div>
            {/* PHOTO PROOF — can still be turned OFF once a Helpr is assigned
                (never back on: the server refuses it, Q1204), which is the
                opposite of every field above it and is the point.
                `enforce_helper_completion_gates()` reads NEW.require_photo_proof
                at the moment the Helpr marks the job done, not the value at
                post time, so a poster who answered wrong is otherwise stuck:
                their only remedy would be cancelling a job someone is already
                working. Turning it off only ever relaxes a gate, and turning it
                back on is answerable by the Helpr, who can still add photos. */}
            <div className="flex items-start justify-between gap-4">
              <div className="min-w-0">
                <Label htmlFor="edit-require-photo-proof" className="text-ds-14 font-sans font-semibold text-foreground">
                  {wordInLang("ej.photos", "Require before & after photos")}
                </Label>
                {/* Olivewood, not shadcn's `text-muted-foreground` grey — the
                    app's own body voice, which is what dialogShell.test.ts's
                    grey-prose rule exists to hold the line on. */}
                <p className="text-ds-11 mt-1 font-sans" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
                  {requirePhotoProof
                    ? wordInLang("ej.photosOn", "Your Helpr can't mark this job done without them.")
                    : wordInLang("ej.photosOff", "Your Helpr can finish without photos. Good for deliveries, errands and dog walks.")}
                </p>
              </div>
              <Switch
                id="edit-require-photo-proof"
                checked={requirePhotoProof}
                onCheckedChange={setRequirePhotoProof}
                disabled={hasHelper && !savedPhotoProof}
                aria-label={wordInLang("ej.photosAria", "Require before and after photos")}
              />
            </div>
          </section>
        </div>
        <DialogFooter>
          {/* The `ghost` variant already IS transparent/borderless/unshadowed
              with a muted label and a secondary hover — the class list here
              was re-declaring it by hand, one hover token off from every other
              dialog's Cancel. */}
          <DialogSecondaryAction onClick={() => handleClose(false)}>
            {wordInLang("ej.cancel", "Cancel")}
          </DialogSecondaryAction>
          <DialogPrimaryAction
            onClick={handleSaveClick}
            disabled={saving || bookedNothingToSave}
          >
            {saving ? wordInLang("ej.saving", "Saving…") : wordInLang("ej.save", "Save changes")}
          </DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={showConfirm} onOpenChange={setShowConfirm}>
      <DialogContent role="alertdialog">
        {/* FTU-0256: the second tap says what it does (jobs_open_edit_tells_applicants, 20261021111723 / 20261203200000). */}
        <DialogHero
          title={wordInLang("ej.saveTitle", "Save these changes?")}
        />
        <DialogBody>
          <p className="text-ds-14 font-sans text-foreground">{applicantsToldLine(waitingApplicants)}</p>
        </DialogBody>
        <DialogFooter>
          <DialogSecondaryAction>{wordInLang("ej.cancel", "Cancel")}</DialogSecondaryAction>
          <DialogPrimaryAction onClick={save}>{wordInLang("ej.save", "Save changes")}</DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Discard-changes confirm — only rendered when the user has actually
        edited something and then tries to close (X, backdrop, Esc, or
        Cancel). A clean-slate close skips this and exits directly, so it
        never becomes a nag on a "peek and leave" open. */}
    <Dialog open={showDiscard} onOpenChange={setShowDiscard}>
      <DialogContent role="alertdialog">
        <DialogHero
          title={wordInLang("ej.discardTitle", "Discard your changes?")}
        />
        <DialogFooter>
          <DialogSecondaryAction>{wordInLang("ej.cancel", "Cancel")}</DialogSecondaryAction>
          <DialogPrimaryAction onClick={confirmDiscard}>{wordInLang("ej.discard", "Discard changes")}</DialogPrimaryAction>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
