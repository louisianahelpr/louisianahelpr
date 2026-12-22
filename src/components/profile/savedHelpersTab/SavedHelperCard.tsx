import { Link, useNavigate } from "react-router-dom";
import { Briefcase, Heart, Send, StickyNote, Check, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import UserAvatar from "@/components/UserAvatar";
import { formatName } from "@/lib/utils";
import { wordInLang } from "@/lib/i18n/inLang";
import { offerJobLabel } from "@/lib/offerJobLabel";
import { jobsTogetherLine, lastJobLine } from "./lastJobLine";
import type { SavedHelper } from "./types";
import { useAgeGate } from "@/hooks/useAgeGate";
import { Textarea } from "@/components/ui/textarea";
import { skillWords } from "@/lib/jobCategories";
import { memberProfilePath } from "@/lib/profileLink/memberProfilePath";

interface SavedHelperCardProps {
  h: SavedHelper;
  editingNoteFor: string | null;
  noteDraft: string;
  setNoteDraft: (value: string) => void;
  savingNote: boolean;
  openNoteEditor: (helperId: string, current: string | null | undefined) => void;
  cancelNoteEditor: () => void;
  saveNote: (helperId: string) => void;
  handleRemove: (helperId: string) => void;
}

export function SavedHelperCard({
  h,
  editingNoteFor,
  noteDraft,
  setNoteDraft,
  savingNote,
  openNoteEditor,
  cancelNoteEditor,
  saveNote,
  handleRemove,
}: SavedHelperCardProps) {
  const navigate = useNavigate();
  // Q1586(c): a saved birthday under 18 greys this Post entry out; a tap says why.
  const { gate: ageGate, gatedProps: ageGatedProps } = useAgeGate();
  // The card must HUG its content. Three derived flags below decide whether a
  // block renders at all, instead of a block rendering empty and reserving the
  // height its content would have taken (owner, 2026-08-31: "a visible empty
  // band between the name and Add a Private Note where the missing metadata
  // line used to be"). Measured on the real screen at 375: a helpr with no
  // shared history and no note was 190px against a fully-populated 220.5px —
  // 86% of the height for ~40% of the ink.
  const hasHistory = h.completed_jobs_together > 0 || !!h.last_job_at;
  const hasNote = !!h.private_note?.trim();
  const isEditingNote = editingNoteFor === h.helper_id;
  return (
    // ── THE CARD IS NOT A BUTTON ──────────────────────────────────────────
    //
    // The whole card still opens the helpr's profile (item 26 — the separate
    // "Profile" button was removed as redundant), but it does it with a
    // STRETCHED LINK sibling rather than `role="button"` on the card itself.
    //
    // It used to be `<div role="button" tabIndex={0} onClick=…>` wrapping the
    // note textarea and three `<Button>`s, and stopped propagation on each so
    // they wouldn't double-fire. That fixes the CLICK and leaves the defect:
    // axe `nested-interactive`, SERIOUS, one node per card (reproduced at 375
    // on /profile?tab=saved_helpers, two seeded cards → two nodes). A
    // `button` role's subtree is flattened into its own accessible name for
    // assistive tech, so "Offer a job", "Add a private note", "Remove from
    // saved" and the note textarea were swallowed into the card's label and
    // could not be reached or operated by name. `stopPropagation` cannot
    // touch that — the NESTING is the defect.
    //
    // So: the card is a plain positioned <div>; one real <Link> is absolutely
    // positioned over it to carry the whole-card tap, keyboard focus and the
    // focus ring; and the interactive row + note editor are raised above that
    // overlay with `relative z-10` so they receive their own clicks. Nothing
    // interactive is nested inside anything interactive any more, and the
    // controls are ordinary siblings in the tab order.
    //
    // Two knock-on effects, both improvements: the destination is a real
    // anchor (cmd-click / open-in-new-tab now work), and Enter activates it
    // the way every other link in the app does. Space no longer activates —
    // that is correct link behaviour, not a regression.
    <div
      key={h.helper_id}
      className="relative rounded-2xl liquid-glass p-card grid gap-2.5 md:grid-cols-[minmax(0,1fr)_auto] md:items-center transition-all hover:-translate-y-0.5 hover:shadow-md"
    >
      {/* The stretched link. `inset-0` + the card's own `rounded-2xl` so the
          hit area and the focus ring both match the card exactly. It has no
          visible text (the name is rendered as content below, unchanged), so
          `aria-label` carries its name — there is no visible label to
          contradict, so WCAG 2.5.3 is not in play. `z-0`, with the note block
          and the action row at `z-10`, is what keeps the controls clickable. */}
      <Link
        to={memberProfilePath(h.helper_id)}
        aria-label={wordInLang("jt.saved.viewSProfile", `View ${formatName(h.full_name)}'s profile`, { name: formatName(h.full_name) })}
        className="absolute inset-0 z-0 rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {/* `items-center`, not `items-start`. The avatar is a 48px block and the
          name is a 20px line, so top-aligning a single-line text column parked
          28px of dead space directly under the name — the "empty band" the
          owner saw. Centering spends the avatar's own height around the name
          instead of below it. When the column is taller than the avatar (name +
          history + skills) the two are identical, so nothing moves on a full
          card. */}
      {/* The card is a GRID (owner, 2026-10-01: "move offer a job to the right
          along the same line as the name and the heart and note up too").
          From md up: avatar + name in column 1, the action row (Offer a Job,
          note, heart) in column 2 on the SAME row, the note spanning both
          below. Under md the 375 card is 277px wide and that row alone needs
          ~230px, so it stays stacked: name, note, actions — the DOM order.
          The stretched link is absolutely positioned, so it takes no cell.
          e2e/prod-audit/saved-helper-row.spec.ts measures both widths. */}
      <div className="flex items-center gap-3 md:col-start-1 md:row-start-1">
        {/* Migrated onto the shared `UserAvatar` (2026-08-31). This card used
            to hand-roll both halves and got both wrong: a bare `<img>` with no
            error path at all — so a deleted storage object rendered an empty
            box — layered over initials derived as
            `(full_name || "?").split(" ").map(w => w[0]).join("")`, which
            turns a whitespace-only name into "" and paints a tinted circle
            with nothing in it. Neither the placeholder-URL guard nor the
            blank-bitmap guard could reach it, because it never went through
            the shared component. Sizing and the hairline border stay on the
            wrapper; everything else is now the app-wide avatar behaviour.
            `aria-hidden` because the name is right beside it and the card's
            own `aria-label` already names the person. */}
        <UserAvatar
          userId={h.helper_id}
          src={h.avatar_url}
          name={h.full_name}
          pixelSize={48}
          aria-hidden
          className="w-12 h-12 border border-[hsl(var(--border)/0.6)] shrink-0"
        />
        <div className="flex-1 min-w-0">
          <p
            className="font-display font-bold leading-tight truncate text-ds-16"
            style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.01em" }}
          >
            {formatName(h.full_name)}
          </p>
          {/* Gated on `hasHistory`. This row used to render unconditionally:
              with no jobs together and no last job it was a zero-height flex
              box that still contributed its own `mt-1`, i.e. 4px of margin
              introducing nothing. A container that reserves space for content
              that isn't there is the exact defect class being removed here. */}
          {hasHistory && (
            <div className="flex items-center gap-x-2 gap-y-0.5 mt-1 font-sans flex-wrap text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {h.completed_jobs_together > 0 && (
                // Audit 11-21 (L36): a star read as a rating; a briefcase is jobs.
                <span className="flex items-center gap-1 text-primary">
                  <Briefcase className="w-3 h-3" aria-hidden />
                  {jobsTogetherLine(h.completed_jobs_together)}
                </span>
              )}
              {/* The separator below has no colour of its own — same fix as
                  EarningHistory.tsx (92d448a8d), see the long note there.

                  The old note here said this was 2.33:1 "if it ever reaches the
                  a11y tree". That was wrong about the mechanism, and the wrong
                  half is why this copy stayed live: `aria-hidden` does not take
                  a glyph out of the contrast measurement, because axe's rule
                  matches VISUAL visibility. It was failing the whole time.
                  MEASURED on this route on the production build against prod
                  data, 2026-09-20: 2.33:1 light, 2.15:1 dark, against 4.5:1.

                  It now inherits the row's own `--olivewood / 0.8` — 7.14:1
                  light, 7.96:1 dark — and nothing else about the row changes. */}
              {/* Audit 11-21 (L36): the dot dangled at the end of the line when the row wrapped, and "Last about 3 hours
                  ago" did not say last what. The dot rides at the start of the second part, which says "Last job". */}
              {h.last_job_at && (
                <span className="whitespace-nowrap">
                  {h.completed_jobs_together > 0 && <span aria-hidden="true">·{"\u00a0"}</span>}
                  {lastJobLine(h.last_job_at)}
                </span>
              )}
            </div>
          )}
          {h.skills && (
            <p className="font-sans mt-1.5 line-clamp-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {skillWords(h.skills)}
            </p>
          )}
        </div>
      </div>

      {/* Review-snippet preview REMOVED (item 26, 2026-08-30): redundant
          with the reviews already on the Helpr's own profile page, one tap
          away now that the whole card opens it. */}

      {/* Private note — poster-only memo about this helpr.
          Closed by default, tap to expand into a small
          textarea. Never shown to the helpr (RLS scopes
          reads/writes to customer_id). */}
      {/* Only the EDITOR is raised (`relative z-10`) above the stretched link
          that covers the card — that, not a stopPropagation handler, is what
          keeps typing and the Cancel/Save presses from landing on the profile
          link. The displayed note is content, not a control, so it stays under
          the link like the name and avatar: a tap on it opens the profile.
          Raised, it is a dead patch in the middle of the card that swallows
          the tap (press-every-control run 36069319716: "View Hallie H.'s
          profile" NOT CLICKABLE, the note's <p> intercepting pointer events).
          src/test/stretchedLinkRaisesOnlyControls.test.ts holds the class. */}
      {/* Rendered ONLY when there is a note to show or one being written.
          There used to be a third branch here — an "Add a Private Note" text
          button — which meant every note-less card still paid for a whole
          block row: 44px (the global HIG tap-target floor on <button>) plus
          the 10px `space-y-2.5` gap above it, 54px of card height to carry one
          17px line of tertiary text. That affordance now lives in the action
          row below, where a 44px row already exists and it costs nothing. */}
      {(isEditingNote || hasNote) && (
      <div className={isEditingNote ? "relative z-10 md:col-span-2 md:row-start-2" : "md:col-span-2 md:row-start-2"}>
        {isEditingNote ? (
          <div
            className="rounded-ds-md p-2.5 space-y-2"
            style={{
              background: "hsl(var(--olivewood) / 0.05)",
              border: "1px solid hsl(var(--olivewood) / 0.16)",
            }}
          >
            <Textarea
              value={noteDraft}
              onChange={(e) => setNoteDraft(e.target.value)}
              placeholder={wordInLang("sh.notePlaceholder", "e.g. great with painting, prefers Tuesdays")}
              rows={2}
              maxLength={500}
              aria-label={wordInLang("sh.noteLabel", "Private note about this Helpr")}
              className="w-full rounded-ds-sm border border-border/40 bg-card px-2 py-1.5 text-ds-13 font-sans resize-none focus:outline-none focus:ring-2 focus:ring-primary/40 min-h-0"
            />
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={cancelNoteEditor}
                disabled={savingNote}
              >
                <X className="w-3.5 h-3.5" /> {wordInLang("sh.cancel", "Cancel")}
              </Button>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => void saveNote(h.helper_id)}
                disabled={savingNote}
              >
                <Check className="w-3.5 h-3.5" /> {savingNote ? wordInLang("sh.saving", "Saving…") : wordInLang("sh.save", "Save")}
              </Button>
            </div>
          </div>
        ) : (
          // Display only — the note is CONTENT, and its editor is the labelled
          // "Note" control in the action row below. It used to be a <button>
          // wrapping the text, which made the same card carry two different
          // ways into the same editor once the row control existed, and left
          // the poster guessing which one was the affordance.
          <div
            className="w-full text-left rounded-ds-md p-2.5 flex gap-2"
            style={{
              background: "hsl(var(--olivewood) / 0.05)",
              border: "1px solid hsl(var(--olivewood) / 0.16)",
            }}
          >
            <StickyNote className="w-3.5 h-3.5 shrink-0 mt-0.5" style={{ color: "hsl(var(--bark))" }} />
            <p className="font-sans text-ds-13 leading-snug flex-1 min-w-0" style={{ color: "hsl(var(--olivewood) / 0.9)" }}>
              {h.private_note}
            </p>
          </div>
        )}
      </div>
      )}

      {/* "Profile" button REMOVED (item 26, 2026-08-30) — the whole card
          now opens the profile, so a dedicated button duplicated the tap
          target. Offer a job stays a distinct primary action; Remove stays
          isolated so a stray card tap can never fire it. */}
      {/* Three controls now share this row, so the primary CTA's own width is
          measured, not assumed. With the stock `size="sm"` padding it wants
          143px intrinsic; the card's content row is only 222px at 320 and
          277px at 375, and 143 + 8 + 44 + 8 + 44 = 247 does not fit either.
          `!px-2.5` brings it to 131, and dropping the Send glyph below 360
          brings it to 99 — which clears 320's 222px row with 19px to spare.
          The budget to keep is: CTA intrinsic + 8 + 44 + 8 + 44 <= the card's
          content width, and the narrowest content width is 222 at 320 (the
          list is one column at every width since 2026-09-14). Re-check it after ANY change to this row's padding,
          labels or icons.
          JOB-182 / FTU-0200 (fix queue 1203 Q4-58): the label now names the Helpr ("Offer Lexi a job", Spanish
          "Ofrecerle un trabajo a Lexi"), so its width depends on the name and no fixed budget holds. The CTA may wrap
          (size="wrapSm": whitespace-normal, h-auto from a 44px floor; centred, tight leading): a long name makes it two
          or three lines tall instead of overflowing its box under the note and heart buttons. */}
      {/* `relative z-10` — same reason as the note block above: these three
          controls have to sit over the stretched link, not under it. */}
      <div className="relative z-10 flex items-center gap-2 md:col-start-2 md:row-start-1">
        <Button
          variant="primary"
          size="wrapSm"
          onClick={ageGate("post", () => navigate(`/post-job?offerTo=${h.helper_id}`))}
          {...ageGatedProps("post")}
          // flex-1 on phones (a thumb-wide primary); from md the list is one
          // full-width column (VN-42), so the CTA sizes to its content
          // instead of stretching across the whole card.
          className="flex-1 min-w-0 text-center leading-tight md:flex-none md:!px-4 !px-2.5"
        >
          <Send className="w-3.5 h-3.5 mr-1.5 hidden min-[360px]:inline-block" />
          {/* JOB-182 / FTU-0200 (fix queue 1203 Q4-58, Jobs small call Q22): the one name, "Offer Lexi a job". */}
          {offerJobLabel(h.full_name)}
        </Button>
        {/* The note affordance — what used to own a whole row of its own. It
            is a per-card tertiary action, so it belongs beside the other two
            (rebook, unsave) rather than above them, in a 44px row that already
            exists. It renders on EVERY card, adding when there is no note and
            editing when there is, so the three cards in a list have footers of
            identical shape and the primary CTA is the same width on all of
            them. Hidden only while the editor is open, where Cancel/Save are
            the controls.

            It is a square 44px icon target at EVERY width, matching the remove
            heart beside it — deliberately, and measured. A visible "Note"
            label needs 77px instead of 44, and the narrowest card the grid
            ever produces is not a phone: it is 274px at 900 (where the desktop
            rail switches on while the grid is still two columns) and 294px at
            1280 (where it becomes three). Both leave the CTA under its 131px
            intrinsic once a label is in the row, so a label that appears at
            any desktop breakpoint clips "Offer a job" at the next one. Two
            icon actions flanking one labelled primary is the shape that holds
            at every width from 320 to 1920.
            `aria-label` + `title` carry the name (there is no visible label to
            contradict, so WCAG 2.5.3 is not in play; 4.1.2 is satisfied). */}
        {!isEditingNote && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => openNoteEditor(h.helper_id, hasNote ? h.private_note : null)}
            className="shrink-0 !w-11 !px-0"
            aria-label={hasNote ? wordInLang("sh.editNote", "Edit private note") : wordInLang("sh.addNote", "Add a private note")}
            title={hasNote ? wordInLang("sh.editNote", "Edit private note") : wordInLang("sh.addNote", "Add a private note")}
          >
            <StickyNote className="w-3.5 h-3.5" style={{ color: "hsl(var(--bark))" }} />
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          onClick={() => handleRemove(h.helper_id)}
          className="shrink-0 !w-11 !px-0"
          aria-label={wordInLang("sh.remove", "Remove from saved")}
        >
          {/* Olive, not rust: rust is for money only (audit #43, 2026-10-21). */}
          <Heart className="w-3.5 h-3.5" style={{ color: "hsl(var(--bark))", fill: "hsl(var(--bark))" }} />
        </Button>
      </div>
    </div>
  );
}
