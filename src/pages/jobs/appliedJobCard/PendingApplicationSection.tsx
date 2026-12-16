import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Paperclip, Trash2, Check, X } from "lucide-react";
import { AttachmentLink } from "@/components/AttachmentLink";
import { JobCardPhotoStrip } from "../../../components/job-card/JobCardPhotoStrip";
import type { AppliedApp, Job } from "../../../components/job-card/activityConstants";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { wordInLang } from "@/lib/i18n/inLang";
import { posterFirstName } from "@/lib/deletedPerson";

interface PendingApplicationSectionProps {
  app: AppliedApp;
  job: Job;
  uploadingAttachment: string | null;
  editingMessageAppId: string | null;
  setEditingMessageAppId: (id: string | null) => void;
  editMessageText: string;
  setEditMessageText: (value: string) => void;
  savingMessage: boolean;
  handleSaveMessage: (appId: string) => void;
  handleAddAttachment: (appId: string, jobId: string, currentUrls: string[], file: File) => void;
  handleRemoveAttachment: (appId: string, currentUrls: string[], urlToRemove: string) => void;
}

/**
 * THE READ-BACK OF WHAT THEY SUBMITTED — and it looks like the screen they
 * submitted it on.
 *
 * Owner, 2026-08-30: "this should basically be similar to the screen they
 * applied on. Except this will just show their messages and attachments.
 * Shouldn't be such a big design different." Plus, the same day: "remove eye
 * brows" — reversing the earlier ask that put them back.
 *
 * The screen being matched is ApplyBody (`components/dashboard/applyConfirmDialog`),
 * which is what the helper actually typed into. Three things came straight
 * across from it, and each one replaces something this block was doing
 * differently for no reason:
 *
 *  - **No eyebrow.** ApplyBody had already dropped the burnt-sienna small-caps
 *    label for exactly the reason the owner is now giving here — its own
 *    comment reads "the small-caps italic burnt-sienna eyebrow it replaces was
 *    styled like a section masthead for what is an optional note field." The
 *    two surfaces disagreeing about that is the "big design difference".
 *  - **No tinted panel.** The message sat in a `bg-primary/5` bordered box; on
 *    the apply screen it is a plain field on the sheet. A read-back does not
 *    need more chrome than the thing it reads back.
 *  - **The same type.** `font-sans text-ds-14 leading-relaxed` — literally the
 *    Textarea's own classes — so the sentence reads back at the size it was
 *    written at, and the editor and the static text are the same block of text
 *    rather than two.
 *
 * WHAT LABELS THE BLOCKS NOW THAT THE EYEBROWS ARE GONE: type, not headings.
 * The poster's job description above renders `text-ds-11 text-muted-foreground`
 * (small, grey) and the helper's own message renders `text-ds-14` in
 * `text-foreground` (larger, dark) — so "which of these did I write" is
 * answered by weight and size, the way the apply screen answers it. The words
 * survive for assistive tech: every block keeps a real `sr-only` <label> or
 * heading, so nothing here is an unlabelled control or an anonymous region.
 */
export function PendingApplicationSection({
  app,
  job,
  uploadingAttachment,
  editingMessageAppId,
  setEditingMessageAppId,
  editMessageText,
  setEditMessageText,
  savingMessage,
  handleSaveMessage,
  handleAddAttachment,
  handleRemoveAttachment,
}: PendingApplicationSectionProps) {
  const editing = editingMessageAppId === app.id;
  const messageFieldId = `app-message-${app.id}`;
  const attachmentsHeadingId = `app-attachments-${app.id}`;

  return (
    /* `space-y-3.5` is ApplyBody's own `gap-3.5` between its blocks — the two
       screens stack their sections at the same rhythm. */
    <div className="px-4 pb-2 space-y-2">
      <JobCardPhotoStrip urls={job.photos || []} size="sm" stopPropagation />

      {/* The editable "Your Offer" price block lived here, on accept_bids
          jobs only. Bidding was removed (zero production usage), so a
          pending application is just a message + attachments now. */}

      {/* THEIR MESSAGE. */}
      <section aria-label="Your message to the person who posted this job" onClick={(e) => e.stopPropagation()}>
        {editing ? (
          <div className="space-y-1.5">
            {/* The eyebrow used to be this control's <label htmlFor>, so
                removing it visibly must not remove it structurally — a
                textarea with no accessible name is a WCAG 3.3.2 failure and
                VoiceOver reads it as "text field, blank". `sr-only` keeps the
                association and the announced name, verbatim. */}
            <label htmlFor={messageFieldId} className="sr-only">
              Your message to the person who posted this job
            </label>
            <Textarea
              id={messageFieldId}
              value={editMessageText}
              onChange={(e) => setEditMessageText(e.target.value)}
              placeholder="Introduce yourself or share relevant experience…"
              rows={3}
              /* Verbatim from ApplyBody's Textarea. */
              className="rounded-ds-md bg-background/60 border-border/60 focus-visible:bg-background focus-visible:border-primary/40 font-sans text-ds-14 leading-relaxed"
            />
            {/* THE TWO TIERS, AND THESE ARE BOTH THE WRONG ONE (owner,
                2026-09-19: "the buttons word size and font need to be
                consistent bc rn they are not").

                The activity cards run exactly two button tiers and they are
                deliberate: 11px is the icon-over-label CHIP (JobActionRow's
                label span), 14px is the row PRIMARY (`size="sm"` → text-ds-14).
                Save was a green `btn-grad-primary` at ELEVEN — the only primary
                in the tree below 14 — and Cancel was an 11px FLAT TEXT button,
                which is not what the 11px tier is: that tier is the chip, icon
                over label, and nothing else.

                Both now take `size="sm"`'s own h-11/px-4/text-ds-14 with no
                override at all, which is also what retires the `h-7`: at 28px
                it declared a height the global 44px floor (index.css) silently
                overrode, so the button measured 44 while its class said 28.
                Nothing about the layout or the handlers changes. */}
            <div className="flex items-center gap-1.5 justify-end">
              <Button size="sm" variant="ghost" onClick={() => setEditingMessageAppId(null)} disabled={savingMessage}>
                <X className="w-3 h-3 mr-0.5" /> Cancel
              </Button>
              <Button size="sm" onClick={() => handleSaveMessage(app.id)} disabled={savingMessage}>
                <Check className="w-3 h-3 mr-0.5" /> {savingMessage ? "Saving…" : "Save"}
              </Button>
            </div>
          </div>
        ) : (
          /* Read-back: the sentence only. The pencil that rode its end duplicated the "Edit application" button
             right under it (design audit area 04 #25, 11-18): one control opens the editor, the button. */
          <p className="font-sans text-ds-14 leading-relaxed text-foreground min-w-0">
            {/* JOB-136 (audit 12-03): a note the server withheld says so, never "No message yet". */}
            {app.message || (app.flagged_hidden
              ? <span className="text-muted-foreground" data-note-withheld="">{wordInLang("jw.noteWithheld", "Your note wasn't included: it looked like contact or payment details.")}</span>
              : <span className="text-muted-foreground">{wordInLang("jw.noMessageYet", "No message yet. Tap Edit application to add one.")}</span>)}
          </p>
        )}
      </section>
      {/* FTU-0325 (fix queue 12-03 Q3-23): what happens next, so a first-time Helpr isn't left waiting on a "reply". */}
      {!editing && (
        <p className="text-ds-13 text-muted-foreground" data-pending-next="">
          {posterFirstName(app.posterName)
            ? wordInLang("jw.pendingNextNamed", `If ${posterFirstName(app.posterName)} picks you, you'll get an offer here to accept or decline. Nothing is booked until you accept.`, { name: posterFirstName(app.posterName) })
            : wordInLang("jw.pendingNext", "If you're picked, you'll get an offer here to accept or decline. Nothing is booked until you accept.")}
        </p>
      )}

      {/* THEIR ATTACHMENTS. The heading is `sr-only` for the same reason the
          message's label is: the region still has to be named for a screen
          reader even though the owner does not want the name drawn. */}
      {/* Read mode shows only what was attached; adding and removing are part of
          Edit (owner, 2026-10-06: "add cert or work sample as a button in edit
          and remove from there"). Nothing attached and not editing: no block. */}
      {(editing || (app.attachment_urls || []).length > 0) && (
      <section aria-labelledby={attachmentsHeadingId} className="space-y-1.5" onClick={(e) => e.stopPropagation()}>
        <h4 id={attachmentsHeadingId} className="sr-only">Your attachments</h4>
        {/* Each row used to render a FileText icon and the filename, then embed
            an <AttachmentLink variant="chip"> that renders its OWN FileText and
            the SAME filename inside its own tinted chip — a chip inside a chip
            with the icon and name doubled. AttachmentLink owns the whole row
            now; the trash sits outside it.

            The name is no longer sliced in JS either: `filename.slice(-30)` cut
            the HEAD off with no ellipsis while the CSS `truncate` on the same
            span cut the TAIL, so a long name rendered chopped at both ends with
            one visible ellipsis. `truncate` alone handles it. */}
        {(app.attachment_urls || []).map((url, i) => (
          <div key={i} className="flex items-center gap-1">
            <AttachmentLink url={url} index={i} variant="chip" className="flex-1 min-w-0" />
            {editing && (
            <Button
              type="button"
              variant="ghost"
              size="iconCompact"
              onClick={(e) => { e.stopPropagation(); handleRemoveAttachment(app.id, app.attachment_urls || [], url); }}
              aria-label="Remove attachment"
              className="shrink-0"
              style={{ color: "hsl(var(--danger-ink))" }}
            >
              <Trash2 />
            </Button>
            )}
          </div>
        ))}
        {editing && (app.attachment_urls || []).length < 5 && (
          // `hidden` on the input is `display: none`, which takes it OUT of the
          // tab order — and a <label> is not focusable — so adding an
          // attachment was unreachable by keyboard entirely (WCAG 2.1.1). It
          // was also the smallest target on the card at ~16px tall, since the
          // global 44px minimum applies to `button`, not `label`. `sr-only`
          // keeps the input focusable; `min-h-11` gives the row a real target.
          <label
            className="inline-flex items-center gap-2 min-h-11 px-4 rounded-ds-md border border-border/60 bg-background/60 text-ds-14 text-primary cursor-pointer hover:bg-background focus-within:ring-2 focus-within:ring-primary/40"
            onClick={(e) => e.stopPropagation()}
          >
            <Paperclip className="w-3.5 h-3.5" />
            <span>{uploadingAttachment === app.id ? "Uploading…" : wordInLang("jw.addCertOrSample", "Add a certificate or work sample")}</span>
            <HiddenFileInput
              accept="image/*,application/pdf"
              disabled={uploadingAttachment === app.id}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleAddAttachment(app.id, app.job_id, app.attachment_urls || [], file);
                e.target.value = "";
              }}
            />
          </label>
        )}
        {editing && (app.attachment_urls || []).length >= 5 && (
          <p className="text-ds-13 text-muted-foreground">{wordInLang("jw.upToFiveFiles", "Up to 5 files.")}</p>
        )}
      </section>
      )}
    </div>
  );
}
