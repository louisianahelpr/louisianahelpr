// AiJobBuilder — extracted from PostJob.tsx as the first step of breaking
// up that 1,163-line file. Self-contained: owns its own prompt + open
// + loading state. Parent passes a single `onGenerated` callback that
// receives the AI-built job fields, and `locationContext` so the AI
// can ground responses in the user's parish.
//
// Same UX as before: collapsed by default, expand to enter a free-text
// description, generate fills the parent form. Parent retains full
// control over how to apply the generated values (it can ignore some,
// merge into existing user input, etc.).

import { ListRow } from "@/components/ui/ListRow";
import { useCallback, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { functionErrorMessage } from "@/lib/supabaseResult";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PhotoPickButton } from "@/components/ui/PhotoPickButton";
import { jobPhotoForAi, UnsupportedPhotoError, UNSUPPORTED_PHOTO_MESSAGE } from "./jobPhotoForAi";
import { Sparkles, Loader2, ChevronDown, Mic, MicOff } from "lucide-react";
import { useVoiceDictation } from "@/hooks/useVoiceDictation";
import { toast } from "sonner";
import { userFacingError } from "@/lib/userFacingError";
import { wordInLang } from "@/lib/i18n/inLang";

export interface AiGeneratedJob {
  title?: string;
  description?: string;
  category?: string;
  estimated_hours?: number;
  budget_min?: number;
  budget_max?: number;
  special_requirements?: string;
  is_group_job?: boolean;
  helpers_needed?: number;
  /** A2-C25: the day the poster named ("saturday", "tomorrow"...) and their start time ("09:00"). */
  preferred_day?: string;
  start_time?: string;
  /** JOB-064: true only when the poster named one price; the budget is then theirs, not the model's guess. */
  price_stated?: boolean;
  /** JPO-26: the poster asked for it every week: the weekdays (0 = Sunday) and for how many weeks, when they said. */
  repeats?: boolean;
  repeat_days?: number[];
  repeat_weeks?: number;
}

interface AiJobBuilderProps {
  /** Free-text location to feed into the AI prompt (e.g. "New Orleans, LA"). */
  locationContext?: string;
  /** Called when generation succeeds — parent applies fields to form state. */
  /** FTU-0315: the photo the poster gave the builder comes too, so it lands in the job's photos (only when there is one). */
  onGenerated: (job: AiGeneratedJob, photo?: File) => void;
  /** Controlled open state. Pass both to make this card part of a
   *  one-open-at-a-time group; omit both and it manages its own. */
  open?: boolean;
  onOpenChange?: (next: boolean) => void;
  /** Body only (prompt + button), no collapsible header row: Post a Job step 0's AI panel. */
  headless?: boolean;
  /** Audit 11-21 (L32): the failure toast says "or start from a blank form"; this is that way (Post a job's groups). */
  onBlankForm?: () => void;
}

export function AiJobBuilder({ locationContext = "", onGenerated, open: controlledOpen, onOpenChange, headless = false, onBlankForm }: AiJobBuilderProps) {
  const [prompt, setPrompt] = useState("");
  // Q2471 (1): one optional photo of the job; Claude writes the whole post from it (with or without words).
  const [photo, setPhoto] = useState<File | null>(null);
  /**
   * Open state is CONTROLLED when the parent passes it, so this card can join
   * the entry screen's one-open-at-a-time group (see EntryChoice). Falls back
   * to its own state everywhere else, so the component still works standalone.
   */
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const open = controlledOpen ?? uncontrolledOpen;
  const setOpen = (next: boolean) =>
    onOpenChange ? onOpenChange(next) : setUncontrolledOpen(next);
  const [loading, setLoading] = useState(false);

  // Q2471 (1) voice: the same dictation the chat composer's mic uses (useVoiceDictation, the Web Speech API;
  // the iOS app carries NSSpeechRecognitionUsageDescription for it). Each finished phrase is ADDED to the
  // description, so a poster can talk, type, then talk again. The button only shows where the API exists;
  // everywhere else (a WebView without it) the phone keyboard's own mic dictates into the same box.
  const promptRef = useRef(prompt);
  promptRef.current = prompt;
  const addDictated = useCallback((said: string) => {
    const before = promptRef.current.trimEnd();
    setPrompt(before ? `${before} ${said}` : said);
  }, []);
  const voice = useVoiceDictation({ onFinal: addDictated, onError: (message) => toast.error(message) });

  const generate = async () => {
    if (!prompt.trim() && !photo) {
      toast.error(wordInLang("pjs.aiNeed", "Describe what you need help with, or add a photo."));
      return;
    }
    setLoading(true);
    try {
      const photoB64 = photo ? await jobPhotoForAi(photo) : null;
      const { data, error } = await supabase.functions.invoke("ai-job-builder", {
        body: {
          messages: [{ role: "user", content: prompt }],
          jobContext: { location: locationContext },
          ...(photoB64 ? { photo: photoB64 } : {}),
        },
      });
      // A non-2xx makes the SDK throw "Edge Function returned a non-2xx
      // status code" while the reason sits in the body — same trap TipDialog
      // documents. Read the body first, then translate it: the function
      // forwards the upstream model's failure verbatim, and a poster was
      // shown `AI service error (503): [{ "error": { "code": 503, "message":
      // "This model is currently experiencing high demand…` in a toast.
      // Measured 2026-09-07: 1 in 4 calls came back that way.
      if (error) {
        const hasBody = (error as { context?: unknown }).context instanceof Response;
        throw new Error(hasBody ? await functionErrorMessage(error, "") : (error as Error).message);
      }
      if (data?.error) throw new Error(data.error);
      if (photo) onGenerated(data as AiGeneratedJob, photo);
      else onGenerated(data as AiGeneratedJob);
      setOpen(false);
    } catch (err) {
      if (err instanceof UnsupportedPhotoError) {
        toast.error(wordInLang("pjs.aiPhoto", UNSUPPORTED_PHOTO_MESSAGE));
        return;
      }
      const raw = (err as Error).message || "";
      const busy = /503|high demand|overloaded|429|rate limit/i.test(raw);
      const failed = wordInLang("pjs.aiFailed", "Couldn't generate a posting just now. Try again, or start from a blank form.");
      const message = busy
        ? wordInLang("pjs.aiBusy", "The AI builder is busy right now. Give it a few seconds and try again.")
        : /AI service error|non-2xx|Unknown error|Failed to generate/i.test(raw) || !raw
          ? failed
          : userFacingError(err, failed);
      // The action only when there is a blank form to go to (no trailing undefined argument otherwise).
      if (onBlankForm && !busy) toast.error(message, { action: { label: wordInLang("pjs.aiBlank", "Start from a blank form"), onClick: onBlankForm } });
      else toast.error(message);
    } finally {
      setLoading(false);
    }
  };

  const body = (
        <div className={headless ? "space-y-2" : "space-y-2 mt-3"}>
          {!headless && <div className="h-px bg-border/50" />}
          <Textarea
            aria-label={wordInLang("pjs.aiDescribe", "Describe your job")}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder={wordInLang("pjs.aiPlaceholder", "e.g. I need help moving furniture from my apartment to a new house across town. Or just add a photo, or say it.")}
            rows={5}
            className="text-ds-13 mt-2"
          />
          <div className="flex flex-wrap items-center gap-2">
            <PhotoPickButton id="ai-job-photo" words={wordInLang("pjs.aiAddPhoto", "Add a photo")} picked={photo} disabled={loading} onPick={setPhoto} />
            {voice.supported && (
              <Button
                variant="outline"
                size="sm"
                type="button"
                data-ai-voice=""
                onClick={() => (voice.isListening ? voice.stop() : voice.start())}
                disabled={loading}
                aria-pressed={voice.isListening}
                className="gap-2"
              >
                {voice.isListening ? (
                  <MicOff className="h-4 w-4 shrink-0" style={{ color: "hsl(var(--burnt-sienna))" }} aria-hidden />
                ) : (
                  <Mic className="h-4 w-4 shrink-0" aria-hidden />
                )}
                {voice.isListening ? wordInLang("pjs.aiStop", "Stop listening") : wordInLang("pjs.aiSay", "Say it")}
              </Button>
            )}
          </div>
          {voice.isListening && voice.interimText && (
            <p className="text-ds-13 text-muted-foreground" aria-live="polite" data-ai-voice-interim="">
              {voice.interimText}
            </p>
          )}
          <Button
            variant="primary"
            type="button"
            onClick={generate}
            disabled={loading}
            size="sm"
            className="w-full"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 mr-2 animate-spin" /> {wordInLang("pjs.aiWorking", "Generating…")}
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4 mr-2" /> {wordInLang("pjs.aiFill", "Fill in my job")}
              </>
            )}
          </Button>
        </div>
  );
  // Post a Job step 0 (owner 2026-10-21): the card the poster tapped is the heading, so the panel shows
  // only the prompt and the button.
  if (headless) return body;

  return (
    // Brand-aligned: liquid-glass surface (was dashed border + bg-muted/30),
    // Sparkles icon in a sienna-tinted circle, font-display title.
    // Reads as a premium value-add instead of a developer-debug widget.
    //
    // The header row is a CLONE of the Repost / Use-a-Template rows in
    // EntryChoice, class for class, because all three are the same control on
    // the same stack and were built from two different components. This one
    // used a 36px icon, `gap-3`, `px-4 py-3` and a `text-ds-15` title against
    // the siblings' 44px / `gap-4` / `p-4` / `text-ds-17`, which put its title
    // at x=97 while theirs sat at x=109 — three cards in one column, visibly
    // out of line at 375. Any change to this row belongs in BOTH files.
    // (The old markup also put `<div>`/`<p>` inside a `<button>`, which is
    // invalid content for a button; the sibling's all-`<span>` shape isn't.)
    <div className="rounded-2xl liquid-glass overflow-hidden p-card min-h-[104px] flex flex-col justify-center">
      <ListRow variant="flush"
        onClick={() => setOpen(!open)}
        className="w-full flex items-center gap-4 text-left min-h-[72px] active:scale-[0.99] transition-transform px-0 py-0"
        aria-expanded={open}
      >
        <span
          className="inline-flex items-center justify-center w-11 h-11 rounded-full shrink-0"
          style={{ background: "hsl(var(--burnt-sienna) / 0.14)" }}
          aria-hidden
        >
          <Sparkles className="w-5 h-5" style={{ color: "hsl(var(--burnt-sienna))" }} />
        </span>
        <span className="min-w-0 flex-1">
          <span
            className="block font-display font-bold text-ds-17"
            style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }}
          >
            {wordInLang("pjs.aiTitle", "Try the AI job builder")}
          </span>
          <span className="block font-sans mt-0.5 text-ds-11" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
            {wordInLang("pjs.aiSub", "Describe your job and let AI fill the form.")}
          </span>
        </span>
        {/* Same rotating ChevronDown the sibling expander rows on this
            step use (Repost / Use a template in EntryChoice) — this row was
            the only one signalling "expandable" with a text button. */}
        <ChevronDown
          className="w-5 h-5 shrink-0 transition-transform duration-200"
          style={{ color: "hsl(var(--olivewood) / 0.8)", transform: open ? "rotate(180deg)" : undefined }}
          aria-hidden
        />
      </ListRow>
      {open && body}
    </div>
  );
}
