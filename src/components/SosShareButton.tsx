import { ListRow } from "@/components/ui/ListRow";
import { helpSupportSubject } from "@/lib/supportSubject";
import { RoundIconButton } from "@/components/ui/RoundIconButton";
import { InlineTextButton } from "@/components/ui/InlineTextButton";
import { useState } from "react";
import { t } from "@/lib/i18n/language";
import { wordInLang } from "@/lib/i18n/inLang";
import "@/lib/i18n/enChatParts";
import type React from "react";
import { useInRouterContext, useNavigate } from "react-router-dom";
import { ShieldAlert, Share2, Loader2, Phone, MessageCircle, ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetHero,
  SheetFooter,
  SheetSecondaryAction,
} from "@/components/ui/sheet";
import { shareNative } from "@/lib/nativeShare";
import { isNativePlatform } from "@/lib/nativeInit";
import { report } from "@/lib/errorLogger";
import { JOB_ACTION_CHIP_CLASS, JOB_ROW_LABEL_CLASS } from "@/components/job-card/JobActionRow";

/**
 * The SOS "share my location" control and its confirmation sheet.
 *
 * Extracted from {@link JobTracking}, which used to own both the button and the
 * sheet state. The owner moved SOS out of the tracker's header and into the
 * card's action row ("move sos to the left of messages"), which put the button
 * in a DIFFERENT component tree from the sheet that opens it — so the pair had
 * to become one self-contained unit rather than the sheet being lifted into a
 * shared ancestor.
 *
 * ONE shape: the action row's icon-over-label control
 * (`JOB_ACTION_CHIP_CLASS`), exactly like its neighbours. The doc block on the
 * component below records the second shape that used to live here and why it
 * is gone.
 *
 * The chip wears the ALERT family (lead ruling 2026-10-21, spec v2 §1.1:
 * rust is money only, destructive is --alert). It used to carry a burnt-sienna
 * tint and border, a rust-family hue on a control that is not money. The label
 * is --destructive-ink (= --alert-ink, lifted in dark for text), never the
 * --destructive fill, which reads about 2.3:1 as text on the dark card.
 */
const SOS_TINT = {
  color: "hsl(var(--destructive-ink))",
  background: "hsl(var(--destructive) / 0.06)",
  border: "0.5px solid hsl(var(--destructive) / 0.3)",
} as const;

/**
 * Read the device's current position ONCE, imperatively, at the moment the
 * user asks to share it.
 *
 * Not `useUserLocation`: that hook is declarative (fires on mount/enable) and
 * front-loads a "why we want location" rationale dialog which is session-gated
 * and can defer the read. Neither is right here — the position must be the one
 * the person is standing at when they press the button in an emergency, and
 * there is no room for an extra modal in front of it. The branch logic
 * (Capacitor plugin on native, `navigator.geolocation` on web) mirrors that
 * hook deliberately; the WKWebView geolocation shim is unreliable inside the
 * native shell, which is why native goes through the plugin.
 *
 * Resolves `null` rather than throwing — a denied permission is an ordinary
 * outcome the caller has to degrade for, not an exception.
 */
async function readCurrentPosition(jobId: string): Promise<{ lat: number; lng: number } | null> {
  const opts = { enableHighAccuracy: true, timeout: 10_000, maximumAge: 30_000 };
  try {
    if (isNativePlatform) {
      const { Geolocation } = await import("@capacitor/geolocation");
      const pos = await Geolocation.getCurrentPosition(opts);
      return { lat: pos.coords.latitude, lng: pos.coords.longitude };
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) return null;
    return await new Promise((resolve) => {
      navigator.geolocation.getCurrentPosition(
        (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        () => resolve(null),
        opts,
      );
    });
  } catch (err) {
    // A failed SOS location read is worth knowing about per job, not just in
    // aggregate — it is the one path where "we degraded gracefully" still
    // means someone's contact did not get told where they are.
    report(err, {
      severity: "warning",
      tags: { source: "SosShareButton.geolocation" },
      context: { job_id: jobId },
    });
    return null;
  }
}

/**
 * ONE SHAPE, and it is the action row's (owner, 2026-09-19, second report:
 * "the buttons need to have the same size font and everything they shouldnt
 * have all different stuff").
 *
 * There used to be a `variant` prop: `"chip"` (the row control) and `"pill"` —
 * a hand-rolled `<button>` at `h-10`, `rounded-full`, `text-xs` and
 * `font-bold`: a height, a radius and a type token that appear nowhere else in
 * this row. `"pill"` was the DEFAULT and had no call site — the only consumer,
 * InProgressStep, passes the chip — so what shipped was the chip and what a
 * reader of this file would assume was normal was the pill. Deleted rather
 * than kept behind a flag: a control in this row that can be drawn two ways is
 * how the row ends up with two kinds of object in it.
 */
/**
 * WHEN SOS IS OFFERED — one rule for BOTH sides of the job (Q366, TS-007).
 * Gated on the Helpr being on the way or on site (JOB-265), and it ENDS when the job does: a
 * safety control that outlives the situation is noise. The poster's card and
 * the Helpr's card both read this, so they cannot disagree about the moment.
 */
export function sosOffered(job: {
  helper_on_the_way_at?: string | null;
  helper_arrived_at?: string | null;
  helper_completed_at?: string | null;
  poster_completed_at?: string | null;
}): boolean {
  // JOB-265 (audit 12-03): from "I'm on my way", not only from arrival. JOB-LIFECYCLE step 7 lists SOS under More
  // while on the way: a Helpr driving to a stranger's address, or stopped on the roadside, needs it too.
  return (!!job.helper_on_the_way_at || !!job.helper_arrived_at) && !job.helper_completed_at && !job.poster_completed_at;
}

/**
 * JOB-257 (audit 12-03): A CREW MEMBER'S SOS. A crew job's own helper_* stamps belong to nobody (Q407): each member's
 * set-out, arrival and done live on their roster row, so `sosOffered(job)` was false for every crew job, all day.
 * The same rule, read off the member's own slot (and the job's poster_completed_at, which is the crew's).
 */
export function sosOfferedForSlot(
  slot: { helper_on_the_way_at?: string | null; helper_arrived_at?: string | null; helper_completed_at?: string | null } | null | undefined,
  job: { poster_completed_at?: string | null },
): boolean {
  if (!slot) return false;
  return (!!slot.helper_on_the_way_at || !!slot.helper_arrived_at) && !slot.helper_completed_at && !job.poster_completed_at;
}

/** JOB-257: the poster of a crew job is offered SOS while any member is on the way or on site and not done. */
export function sosOfferedForCrew(
  roster: ReadonlyArray<Parameters<typeof sosOfferedForSlot>[0]> | null | undefined,
  job: { poster_completed_at?: string | null },
): boolean {
  return (roster ?? []).some((slot) => sosOfferedForSlot(slot, job));
}

/**
 * THE CHIP AND THE SHEET ARE SEPARATE (owner, 2026-10-01: "Report a problem
 * and SOS must move under one More menu"). The chip now lives inside the
 * row's `More` panel (MORE_ONLY_CHIP_KEYS in JobStepCard), and that panel
 * unmounts when it closes. A sheet owned by the chip would unmount with it —
 * the confirmation would flash and vanish, or never open — so the caller owns
 * the open state and renders `SosShareSheet` OUTSIDE the panel (the card's
 * `dialogs` slot, or beside the step). Same button, same sheet, same handler.
 */
export function SosShareButton({ onOpen }: { onOpen: () => void }) {
  return (
    <Button
      variant="outline"
      size="sm"
      className={JOB_ACTION_CHIP_CLASS}
      style={{ ...SOS_TINT, border: SOS_TINT.border }}
      aria-label="SOS — call 911, share your location or reach Helpr support"
      // The 320px density gate measures every `[data-job-action-chip]` (Q1080).
      data-job-action-chip=""
      // No stopPropagation any more: the click has to reach the `More`
      // panel's own onClick so the panel closes behind the sheet, exactly as
      // Report a Problem's does. JobStepCard's root already stops it before
      // it can reach the card (which would toggle it).
      onClick={onOpen}
    >
      <ShieldAlert className="w-4 h-4" />
      <span className={JOB_ROW_LABEL_CLASS}>SOS</span>
    </Button>
  );
}

/**
 * Board 156's entry: the round shield button for a live job's header (the
 * deal-room chat header), owning its own sheet. Renders nothing unless SOS is
 * offered for this job (`sosOffered`: the Helpr is on the way or on site and the job is not
 * done), so a header can mount it unconditionally. Same sheet, same handler as
 * the job card's SOS chip.
 */
export function SafetyShieldButton({
  job,
  crewSlot,
}: {
  job: { id: string } & Parameters<typeof sosOffered>[0];
  /** FTU-0512: on a crew job, the member's own roster row (useDealSafetyJob). The job's stamps are null on a crew. */
  crewSlot?: Parameters<typeof sosOfferedForSlot>[0];
}) {
  const [open, setOpen] = useState(false);
  if (!(crewSlot !== undefined ? sosOfferedForSlot(crewSlot, job) : sosOffered(job))) return null;
  return (
    <>
      <RoundIconButton
        aria-label="SOS — are you safe?"
        title={t("cp.safetyLabel")}
        data-sos-shield=""
        onClick={() => setOpen(true)}
        // Audit 12-1 #33 (owner: no circles on header icons): the red shield alone, no ring or disc; a hover tint and
        // the focus ring only. Guard: src/test/sosShieldNoCircle1201.test.tsx.
        className="hover:bg-[hsl(var(--destructive)/0.08)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
        style={{ color: SOS_TINT.color }}
      >
        <ShieldAlert className="w-5 h-5" aria-hidden />
      </RoundIconButton>
      {/* Area 08 L6 (design audit 11-18): a red shield alone said nothing on first view. Its word beside it, the
          same tap (the button above carries the name for screen readers). App audit 11-23 AS-01: on a phone the word
          took the chat header's room and cut the other person's name to "Marc..." at 375, so it shows from 640px up;
          on a phone the shield keeps its title and its screen-reader name. */}
      <InlineTextButton
        aria-hidden
        tabIndex={-1}
        data-sos-shield-label=""
        onClick={() => setOpen(true)}
        className="hidden sm:inline font-sans font-semibold text-ds-11 pr-1 no-underline"
        style={{ color: SOS_TINT.color }}
      >
        {t("cp.safetyLabel")}
      </InlineTextButton>
      <SosShareSheet jobId={job.id} open={open} onOpenChange={setOpen} />
    </>
  );
}

export function SosShareSheet({
  jobId,
  open,
  onOpenChange,
}: {
  jobId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const setOpen = onOpenChange;
  const [locating, setLocating] = useState(false);

  /**
   * WHAT THIS SHARES, AND WHY IT IS NOT A HELPR LINK
   * ------------------------------------------------
   * This used to share `https://www.louisianahelpr.com/track/${jobId}` — as
   * both the `url` AND inlined a second time in the `text`. **There is no
   * `/track/:jobId` route.** It is not in `App.tsx` and never has been, so the
   * link fell through to the `*` catch-all: following it (verified against
   * production, signed out) returns the app's "404 — This page doesn't exist
   * or has been moved" screen. The single control in this app that someone
   * reaches for when they feel unsafe was sending their contact a dead link
   * that said "You can reach me at:" above it. Nothing threw and nothing
   * logged, because a wrong-but-well-formed URL is not an error to the OS.
   *
   * So it now sends the thing the button's own label promises: the sharer's
   * ACTUAL coordinates, as a `maps.google.com/?q=lat,lng` link. That resolves
   * for anyone — no Helpr account, no app install, no login wall — and opens
   * in Apple Maps on iOS and Google Maps elsewhere. It is also the only
   * payload here that is still true if Helpr is down.
   *
   * If the position cannot be read (permission denied, no fix, web without
   * geolocation) the share goes out with NO `url` at all rather than a filler
   * one, and the text says plainly that the location could not be attached.
   * A recipient who is told "location unavailable" can act on that; a
   * recipient handed a 404 believes they have a live link.
   */
  const share = async () => {
    if (locating) return;
    setLocating(true);
    // `readCurrentPosition` never rejects — it try/catches and resolves null on
    // every failure path — so `.finally` is exactly the old try/finally, minus
    // the `= null` initializer that was never read.
    const pos = await readCurrentPosition(jobId).finally(() => setLocating(false));
    setOpen(false);

    if (!pos) {
      // Say it BEFORE the sheet opens, so the user knows what is (and is not)
      // in the message they are about to send. `toast.error` is the one
      // channel `src/lib/toastPolicy.ts` leaves alive.
      toast.error("Couldn't get your location", {
        description: "Sharing without it — turn on location access and try again.",
      });
      // JOB-257: neutral words, true for the poster at home as much as for the Helpr at the door.
      await shareNative({
        title: t("cp.sosShareTitle"),
        text: t("cp.sosShareNoLoc"),
        dialogTitle: "Share your status",
      });
      return;
    }

    const mapUrl = `https://maps.google.com/?q=${pos.lat},${pos.lng}`;
    await shareNative({
      title: t("cp.sosShareTitleLoc"),
      // The URL is NOT repeated inside the text. It used to be, so the
      // clipboard tier pasted the same link twice in a row.
      text: t("cp.sosShareText"),
      url: mapUrl,
      dialogTitle: "Share your location",
      clipboardText: `${t("cp.sosShareText")} ${mapUrl}`,
    });
  };

  return (
    <Sheet open={open} onOpenChange={setOpen}>
      {/* Board 156, "Are you safe?" (spec v2 §9.31). Restyle of the existing
          flow only: everything here is something the app really does. Left out
          on purpose (truth rule): the board's live-location toggle to "Helpr
          Safety", "Leave and end the job", and the other side's "Paused by
          Helpr Safety" state. None of them exists server-side: sharing sends
          ONE position to the person you pick, through the phone's share
          sheet. */}
      <SheetContent side="bottom">
        <SheetHero title="Are you safe?" />
        {/* THE EMERGENCY NUMBER (TS-007), the one big alert fill on the sheet
            (board 156). A real `tel:` link, not a handler: the OS dialer opens
            on web and in the native shell alike.
            Guard: src/test/sosOffersEmergencyCall.test.ts. */}
        <a
          href="tel:911"
          aria-label="Call 911"
          data-sos-call-911=""
          className="mt-3 flex w-full items-center justify-center gap-2 h-14 rounded-full font-sans font-bold text-ds-16 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
          style={{ background: "hsl(var(--destructive))", color: "hsl(var(--destructive-foreground))" }}
        >
          <Phone className="w-5 h-5" aria-hidden />
          Call 911
        </a>
        <p className="text-ds-13 text-muted-foreground mt-2">
          In immediate danger? Call 911 first. It calls from your phone.
        </p>

        <div
          className="mt-4 rounded-2xl overflow-hidden"
          // Inline, not `bg-card`: the T2 card rule makes every .bg-card
          // border transparent (!important).
          style={{ background: "hsl(var(--card))", border: "1px solid hsl(var(--border))" }}
        >
          <SafetyRow
            onClick={share}
            disabled={locating}
            busy={locating}
            icon={locating ? <Loader2 className="w-5 h-5 motion-safe:animate-spin" /> : <Share2 className="w-5 h-5" />}
            title={locating ? "Getting your location…" : "Share my location"}
            sub="Sends where you are right now to someone you pick. It does not alert us or emergency services."
          />
          <div aria-hidden className="mx-4" style={{ borderTop: "1px solid hsl(var(--border))" }} />
          <TalkToHelprRow jobId={jobId} disabled={locating} onGo={() => setOpen(false)} />
        </div>

        {/* ONE dismiss, through the shared footer: "I'm safe now" closes the
            sheet (board 156). The share is a row above, not a footer commit. */}
        <SheetFooter className="mt-4">
          <SheetSecondaryAction onClick={() => setOpen(false)} disabled={locating}>
            I'm safe now
          </SheetSecondaryAction>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

const SUPPORT_TALK_PATH = "/support?topic=message";

/** JOB-265: Talk to Helpr names the job ("Help with job #1a2b3c4d"), so support can tell which job without asking. */
export function sosSupportPath(jobId: string): string {
  return `${SUPPORT_TALK_PATH}&subject=${encodeURIComponent(helpSupportSubject({ id: jobId }))}`;
}

/**
 * Talk to Helpr: the support form's "Talk to a real person" topic. Board 156
 * says "A real person, now"; the real process is a person reading every
 * message (supportTopics.ts), so the row promises that, and (FTU-0552) the same
 * reply time Help and Get help now give (SUPPORT_REPLY_PROMISE), never "now".
 * Router-optional: the sheet also renders in harnesses with no router, where
 * it falls back to a plain page load of the same path.
 */
function TalkToHelprRow({ jobId, disabled, onGo }: { jobId: string; disabled: boolean; onGo: () => void }) {
  const inRouter = useInRouterContext();
  return inRouter ? (
    <TalkToHelprRouted path={sosSupportPath(jobId)} disabled={disabled} onGo={onGo} />
  ) : (
    <TalkToHelprButton
      disabled={disabled}
      onClick={() => { onGo(); window.location.assign(`/support?topic=message&subject=${encodeURIComponent(helpSupportSubject({ id: jobId }))}`); }}
    />
  );
}

function TalkToHelprRouted({ path, disabled, onGo }: { path: string; disabled: boolean; onGo: () => void }) {
  const navigate = useNavigate();
  return <TalkToHelprButton disabled={disabled} onClick={() => { onGo(); navigate(path); }} />;
}

function TalkToHelprButton({ disabled, onClick }: { disabled: boolean; onClick: () => void }) {
  return (
    <SafetyRow
      onClick={onClick}
      disabled={disabled}
      icon={<MessageCircle className="w-5 h-5" />}
      // FTU-0383: "Helpr" alone is the worker everywhere else, so a poster afraid of theirs read this row as messaging
      // them. It names the team and says the other side of the job never sees it (the sheet opens for both sides).
      title={wordInLang("cp.sosTalk", "Talk to Louisiana Helpr support")}
      sub={wordInLang("cp.sosTalkSubBoth", "Our team reads every message. The other person on the job doesn't see it.")}
      note={wordInLang("cp.sosReplyPromise", "We usually answer within a few hours.")}
    />
  );
}

/** One tappable row in the safety sheet's list card (board 156). */
function SafetyRow({
  onClick,
  disabled,
  busy,
  icon,
  title,
  sub,
  note,
}: {
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  icon: React.ReactNode;
  title: string;
  sub: string;
  /** A second quiet line under `sub` (FTU-0552: how soon support answers). */
  note?: string;
}) {
  return (
    <ListRow variant="flush"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      className="ctl-tint w-full flex items-center gap-3 min-h-[60px] px-4 py-3 text-left disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span aria-hidden className="shrink-0" style={{ color: "hsl(var(--bark))" }}>
        {icon}
      </span>
      <span className="flex-1 min-w-0">
        <span className="block font-sans font-semibold text-ds-14 leading-snug text-foreground">{title}</span>
        <span className="block text-ds-12 text-muted-foreground mt-0.5 leading-snug">{sub}</span>
        {note && <span data-sos-reply-promise="" className="block text-ds-12 text-muted-foreground mt-0.5 leading-snug">{note}</span>}
      </span>
      <ChevronRight aria-hidden className="shrink-0 w-4 h-4 text-muted-foreground" />
    </ListRow>
  );
}
