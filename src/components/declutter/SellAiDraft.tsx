/**
 * Step 1's "Claude writes your listing" panel (owner 2026-10-28: "claude did
 * not help with the listing so idk how to get it to do the listing for me").
 *
 * A NEW listing runs it by itself as soon as its first photos are added
 * (useSellAiDraft below, requestAiDraftFromPhotos: the photos go in the
 * request and are never stored); a saved draft runs it from its uploaded
 * photos (requestAiDraft), by itself too when the draft is resumed with
 * photos and an empty title or details (audit AA9, 2026-10-29: "Finish
 * listing" only offered a button), filling ONLY the empty fields. Either way the seller sees "Claude is writing your
 * listing…", then what Claude wrote, to change on the next steps, and can ask
 * for it again ("Write it again"). Nothing is saved until step 4.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Info, Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/Notice";
import type { AiDraft, DeliverySize } from "@/lib/declutter/api";
import { AI_DRAFT_PHOTOS } from "@/lib/declutter/photoRules";
import { PENDING_GUESS, rememberShipGuess, suggestShipBox } from "@/lib/declutter/shipOptions";
import { declutterErrorMessage } from "@/lib/declutter/errors";
import { CATEGORY_LABEL, CONDITION_LABEL, SIZE_LABEL } from "./declutterUi";
import { WRITER_WARNING_RE } from "@/lib/declutter/writerWarning";
import { NOT_ALLOWED_HELP_PATH } from "@/lib/declutter/notAllowed";
import { t } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enAiDraft";

export type AiState =
  | { status: "idle" }
  | { status: "busy" }
  | { status: "done"; draft: AiDraft }
  | { status: "error"; message: string };

/** The form fields Claude fills in. */
export interface AiFields {
  title: string;
  description: string;
  category: string;
  deliverySize: DeliverySize;
  conditionStars: number;
  /** Whole dollars as the price box holds them (owner 2026-10-29: Claude sets the price too). */
  price: string;
}

/** The fields as Claude wrote them. No price from Claude (or an older function): the form's price box stays as it is. */
function fieldsFrom(current: AiFields, d: AiDraft): AiFields {
  return {
    title: d.title,
    description: d.description,
    category: d.category,
    deliverySize: d.deliverySize,
    conditionStars: d.conditionStars,
    price: typeof d.priceDollars === "number" && d.priceDollars >= 1 ? String(d.priceDollars) : current.price,
  };
}

const AI_KEYS = ["title", "description", "category", "deliverySize", "conditionStars", "price"] as const;

/**
 * What "theirs" means across rewrites (audit posting 1030 #6: Write it again compared with the form when the rewrite
 * started, so a correction made before it counted as our words and was wiped). `base` is each field as it last came
 * from us (or as it was before our first answer); a field that differs from it is the seller's from then on.
 */
export interface AiMemory {
  base: AiFields;
  theirs: (keyof AiFields)[];
  /** DEC-302: Claude has answered at least once (absent on the memory made as a run starts, and on older kept work). */
  answered?: true;
}

/** The form once Claude answers: every field Claude fills in, except the seller's; and what to remember for next time. */
function mergeAiDraft<F extends AiFields>(current: F, before: AiMemory, d: AiDraft): { form: F; memory: AiMemory } {
  const written = fieldsFrom(current, d);
  const theirs = AI_KEYS.filter((k) => before.theirs.includes(k) || current[k] !== before.base[k]);
  const next = { ...written };
  for (const k of theirs) (next as Record<string, unknown>)[k] = current[k];
  return { form: { ...current, ...next }, memory: { base: next, theirs, answered: true } };
}

/**
 * Audit 11-10 F326 (High): with no item in the photo the writer put its advice into the title ("Item photo unclear -
 * please retake photos"), the details and the price, and the form took them. An answer that says so (noItem, from the
 * function), or whose title reads as a note about the photos (an older function), fills NOTHING; the panel says
 * "We couldn't see an item" by the photos instead, and formProblem (sellForm.ts) blocks Post on such a title.
 */
const noItemDraft = (d: AiDraft): boolean => d.noItem === true || WRITER_WARNING_RE.test(d.title);

const aiFieldsOf = (f: AiFields): AiFields => ({ title: f.title, description: f.description, category: f.category, deliverySize: f.deliverySize, conditionStars: f.conditionStars, price: f.price });

/**
 * Photo coach (owner 2026-10-29): a NEW listing's held photos with Claude's pick for the cover moved
 * first. Matched by the File itself (the one Claude was sent), so photos added or removed while it was
 * writing never move the wrong one; the seller can make another the cover, or undo it.
 */
export function coverFirst(held: File[], cover: File | undefined): File[] {
  if (!cover || held[0] === cover || !held.includes(cover)) return held;
  return [cover, ...held.filter((f) => f !== cover)];
}

/** A held-photos ask that also names the File Claude picked for the cover (index into what it was sent). */
export function withCoverFile(files: File[], ask: (f: File[]) => Promise<AiDraft>): () => Promise<AiDraft & { coverFile?: File }> {
  return async () => {
    const d = await ask(files);
    return typeof d.coverPhoto === "number" ? { ...d, coverFile: files[d.coverPhoto] } : d;
  };
}

/**
 * A resumed draft's auto-run (audit AA9): only what the seller left empty is
 * filled. The title and details when blank, the category while it is still
 * "Other"; the condition and size have no empty value, so they stay theirs.
 */
function fillEmptyFields<F extends AiFields>(current: F, d: AiDraft): F {
  return {
    ...current,
    title: current.title.trim() ? current.title : d.title,
    description: current.description.trim() ? current.description : d.description,
    category: current.category === "other" ? d.category : current.category,
    price: !current.price.trim() && typeof d.priceDollars === "number" && d.priceDollars >= 1 ? String(d.priceDollars) : current.price,
  };
}

/**
 * The run itself: `ask` is the call (from held photos or the saved draft).
 * `autoStart` (a new listing with its first photos) runs it once by itself;
 * `autoFillEmpty` (a resumed draft with photos and empty fields) runs it once
 * by itself too, filling only the empty fields. "Write it again" is the
 * seller's own ask, so it fills every field they have not changed since.
 */
export function useSellAiDraft<F extends AiFields>({
  ask,
  form,
  setForm,
  autoStart,
  autoFillEmpty = false,
  photosAdded = 0,
  onDraft,
  blank,
}: {
  ask: (() => Promise<AiDraft>) | null;
  form: F;
  setForm: (update: (f: F) => F) => void;
  autoStart: boolean;
  autoFillEmpty?: boolean;
  /** How many photos a new listing holds: more of them, within what Claude reads, reads again (audit posting 1030 #10). */
  photosAdded?: number;
  /** Called with each answer (the photo coach's cover pick). */
  onDraft?: (d: AiDraft & { coverFile?: File }) => void;
  /**
   * Audit 11-10 F326 (High): the form's EMPTY start. The first answer compared the form with itself as the run began,
   * so a title and price typed BEFORE the first photo counted as ours and were overwritten. Against the blank form
   * they are the seller's from the start. Without it (a saved draft's step form), the run's start is the base.
   */
  blank?: AiFields;
}) {
  const [state, setState] = useState<AiState>({ status: "idle" });
  const formRef = useRef(form);
  formRef.current = form;
  const ran = useRef(false);
  const memory = useRef<AiMemory | null>(null);
  const readPhotos = useRef(0);
  const photosNow = useRef(photosAdded);
  photosNow.current = photosAdded;
  // FTUD-89: "Post it now" stops waiting; an answer that comes back after that is dropped (runs are numbered).
  const runId = useRef(0);
  const run = useCallback(async (onlyEmpty = false) => {
    if (!ask) return;
    const mine = ++runId.current;
    ran.current = true;
    readPhotos.current = photosNow.current;
    if (!memory.current) memory.current = { base: aiFieldsOf(blank ?? formRef.current), theirs: [] };
    setState({ status: "busy" });
    try {
      const d = await ask();
      if (mine !== runId.current) return;
      if (noItemDraft(d)) {
        // Nothing is filled: the panel says no item was seen, and the next photo is read again.
      } else if (onlyEmpty) {
        setForm((f) => fillEmptyFields(f, d));
      } else {
        const merged = mergeAiDraft(formRef.current, memory.current, d);
        memory.current = merged.memory;
        setForm(() => merged.form);
      }
      if (!noItemDraft(d)) onDraft?.(d);
      // VD-4: the box guess waits for Post (moveShipGuess), then the listing's Ship it row preselects it.
      if (!noItemDraft(d)) rememberShipGuess(PENDING_GUESS, suggestShipBox(d));
      setState({ status: "done", draft: d });
    } catch (err) {
      // Not silent: the panel shows the seller the plain-words reason and a "Try again" button
      // (the edge function logs the cause server-side), and they can always fill it in themselves.
      console.warn("[declutter] Claude's listing draft failed", err);
      if (mine !== runId.current) return;
      setState({ status: "error", message: declutterErrorMessage(err) });
    }
  }, [ask, setForm, onDraft, blank]);
  useEffect(() => {
    if ((autoStart || autoFillEmpty) && ask && !ran.current) void run(!autoStart);
  }, [autoStart, autoFillEmpty, ask, run]);
  // A photo added after the first answer is read too, once Claude has finished; only what isn't the seller's changes.
  const status = state.status;
  useEffect(() => {
    if (!autoStart || !ask || !ran.current || status !== "done") return;
    if (photosAdded > readPhotos.current && readPhotos.current < AI_DRAFT_PHOTOS) void run(false);
  }, [autoStart, ask, photosAdded, status, run]);
  /**
   * A listing brought back from this device: what was ours and what was theirs, and that the photos have been read.
   * DEC-302: work kept while Claude was still writing holds only the memory made as the run started, so it counts as
   * not run and writes again by itself. Kept work from before the answered mark: an answer always filled the title.
   */
  const remember = useCallback((m: AiMemory | null, photos: number) => {
    const answered = !!m && (m.answered === true || m.base.title.trim() !== "");
    memory.current = answered ? m : null;
    readPhotos.current = answered ? photos : 0;
    ran.current = answered;
  }, []);
  /** FTUD-89: stop waiting for this answer; the form keeps what the seller typed, and the late answer is ignored. */
  const skip = useCallback(() => {
    runId.current += 1;
    setState((st) => (st.status === "busy" ? { status: "idle" } : st));
  }, []);
  return { state, run: () => run(false), memory, remember, skip };
}

/** DEC-336: the server's range sentence ("Items like this sold for $5-$30 ...") is what PriceHint right below already says, so callers that draw PriceHint pass hideGroundedReason; elsewhere it is the only line explaining the price. */
const GROUNDED_REASON = /^Items like this sold for /;

/** Claude's suggested price and its one-line reason (owner 2026-10-29); nothing when there is none. */
export function AiPriceLine({ draft, hideGroundedReason = false }: { draft: AiDraft; hideGroundedReason?: boolean }) {
  // F326: an answer with no item seen suggests no price either (its "$5" was advice, not a price).
  if (noItemDraft(draft) || typeof draft.priceDollars !== "number" || draft.priceDollars < 1) return null;
  return (
    <p className="text-ds-14 text-foreground [overflow-wrap:anywhere]" data-ai-price="">
      <span className="font-semibold">{t("aid.price", { amount: draft.priceDollars })}</span>
      {draft.priceReason && !(hideGroundedReason && GROUNDED_REASON.test(draft.priceReason)) ? <span className="text-muted-foreground"> · {draft.priceReason}</span> : null}
    </p>
  );
}

/** After this long the busy panel says it is taking longer than usual (FTUD-89). */
export const AI_SLOW_MS = 10_000;

/** FTUD-89: "We're writing your listing…" with how long it usually takes, and a line once it runs long. */
function AiBusyPanel({ free, onSkip }: { free: boolean; onSkip?: () => void }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setSlow(true), AI_SLOW_MS);
    return () => clearTimeout(id);
  }, []);
  return (
    <div role="status" aria-live="polite" data-ai-draft="busy" className="flex items-start gap-3 rounded-[20px] border border-border bg-card p-4">
      <Loader2 className="mt-0.5 h-5 w-5 shrink-0 animate-spin text-[hsl(var(--sage-ink))]" aria-hidden />
      <div className="min-w-0">
        <p className="text-ds-15 font-semibold text-foreground">{t("aid.busy")}</p>
        <p className="mt-0.5 text-ds-13 text-muted-foreground">{free ? t("aid.busyBodyFree") : t("aid.busyBody")}</p>
        {slow && <p className="mt-1 text-ds-13 font-semibold text-foreground" data-ai-draft-slow="">{t("aid.slow")}</p>}
        {onSkip && (
          <Button type="button" variant="link" size="wrapSm" className="justify-start px-0 text-left font-semibold text-[hsl(var(--sage-ink))]" data-ai-draft-skip="" onClick={onSkip}>
            {t("aid.skip")}
          </Button>
        )}
      </div>
    </div>
  );
}

/**
 * `oneScreen` (audit DC-1): a NEW listing is one screen (SellOneScreen), so Claude's rows are below the panel, not
 * on "the next steps"; a saved draft's step form keeps the step words.
 */
export function SellAiDraftPanel({ state, onRun, oneScreen = false, free = false, onSkip }: { state: AiState; onRun: () => void; oneScreen?: boolean; free?: boolean; onSkip?: () => void }) {
  if (state.status === "busy") return <AiBusyPanel free={free} onSkip={onSkip} />;
  if (state.status === "done" && noItemDraft(state.draft)) {
    return (
      <div role="status" aria-live="polite" data-ai-draft="no-item" className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-border bg-card p-4">
        <p className="min-w-0 flex-1 text-ds-14 font-semibold text-foreground">{t("aid.noItem")}</p>
        <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onRun}>{t("aid.tryAgain")}</Button>
      </div>
    );
  }
  if (state.status === "done") {
    const d = state.draft;
    return (
      <div role="status" aria-live="polite" data-ai-draft="done" className="space-y-3 rounded-[20px] border border-border bg-card p-4">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 shrink-0 text-[hsl(var(--sage-ink))]" aria-hidden />
          <p className="text-ds-13 font-semibold text-[hsl(var(--sage-ink))]">{t("aid.done")}</p>
        </div>
        {d.photoTip && (
          <p className="text-ds-14 text-foreground [overflow-wrap:anywhere]" data-ai-photo-tip="">
            <span className="font-semibold">{t("aid.photoTip")}</span> {d.photoTip}
          </p>
        )}
        {/* On the one screen the rows below hold all of this; said twice, it pushed them off the first screen (audit posting 1030 #17). */}
        {!oneScreen && <div className="space-y-1">
          <p className="text-ds-17 font-bold text-foreground [overflow-wrap:anywhere]" data-ai-title="">{d.title}</p>
          <p className="text-ds-13 text-muted-foreground">
            {[
              CATEGORY_LABEL[d.category] ? wordInLang(`decl.cat.${d.category}`, CATEGORY_LABEL[d.category]) : d.category,
              CONDITION_LABEL[d.conditionStars] && wordInLang(`decl.cond.${d.conditionStars}`, CONDITION_LABEL[d.conditionStars]),
              SIZE_LABEL[d.deliverySize] && wordInLang(`decl.size.${d.deliverySize}`, SIZE_LABEL[d.deliverySize]),
            ].filter(Boolean).join(" · ")}
          </p>
          {d.description && <p className="line-clamp-3 text-ds-14 text-foreground [overflow-wrap:anywhere]">{d.description}</p>}
          {!free && <AiPriceLine draft={d} />}
        </div>}
        {d.flagged && (
          // FTU-0862: the flag links to the not-allowed list (Help), opened beside the form so the draft stays.
          <p className="text-ds-13 font-semibold text-foreground" data-ai-flagged="">
            <span>{t("aid.flagged")}</span>{" "}
            <a href={NOT_ALLOWED_HELP_PATH} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2" data-not-allowed-link="">{t("aid.notAllowed")}</a>
            {d.flagReason && <span className="block font-normal" data-ai-flag-reason="">{t("aid.flagWhy", { reason: d.flagReason })}</span>}
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* FTU-1250: on the one-screen form the done title and the summary line already say to check it; no third time. */}
          {!oneScreen && <p className="text-ds-13 text-muted-foreground" data-ai-change-hint="">{t("aid.hintSteps")}</p>}
          <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onRun}>{t("aid.again")}</Button>
        </div>
      </div>
    );
  }
  if (state.status === "error") {
    return (
      // Design audit r2 #13: the shared Notice (info, with its icon) and a "Try again" text button, not a bare card.
      <Notice
        data-ai-draft="error"
        icon={Info}
        title={t("aid.errTitle")}
        action={<Button type="button" variant="link" size="sm" className="h-auto p-0 font-semibold" onClick={onRun}>{t("aid.tryAgain")}</Button>}
      >
        {state.message}
      </Notice>
    );
  }
  return (
    <div data-ai-draft="idle" className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-border bg-card p-4">
      <p className="min-w-0 flex-1 text-ds-14 text-muted-foreground">{t("aid.idle")}</p>
      <Button type="button" variant="outline" size="sm" className="rounded-full" onClick={onRun}>
        <Sparkles className="mr-1.5 h-4 w-4" aria-hidden />{t("aid.write")}
      </Button>
    </div>
  );
}
