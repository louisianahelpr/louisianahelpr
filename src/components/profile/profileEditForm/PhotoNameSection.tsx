import { useState } from "react";
import { Loader2, Camera, Globe } from "lucide-react";
import UserAvatar from "@/components/UserAvatar";
import type { AvatarPhotoRejection } from "@/lib/avatarImage";
import type { Profile } from "./types";
import { formatName } from "@/lib/utils";
import { HiddenFileInput } from "@/components/ui/HiddenFileInput";
import { wordInLang } from "@/lib/i18n/inLang";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Link } from "react-router-dom";
import { hasIdBadge } from "@/lib/awardGate";

/** FTU-0597: every member posts and works, so the first-photo hint is not about being hired. */
const NO_PHOTO_CAPTION = "Add a photo so neighbors know who they're dealing with.";

/**
 * What to say under the name, given `<UserAvatar>`'s verdict on the photo.
 *
 * Split out and exported so the copy is testable without mounting the form,
 * and so all four branches are visible in one place rather than as nested
 * ternaries in JSX.
 *
 * Every non-null branch is ACTIONABLE and says what actually happened. The
 * distinction that matters to a member is "did my upload not take?" versus
 * "have I not uploaded yet?" — before `onPhotoRejected` existed this surface
 * could not tell those apart and said "Tap the photo to change it" to a
 * member staring at a coloured square where their face should be, which reads
 * as though the square IS their photo.
 */
export function avatarCaption(rejection: AvatarPhotoRejection | null, uploadedThisVisit = false): string {
  switch (rejection) {
    case "no-photo":
      return wordInLang("profile.photo.addCaption", NO_PHOTO_CAPTION);
    case "blank-bitmap":
    case "placeholder-url":
      // Q2655 (account audit 1102d row 15): a STORED photo that renders blank showed this upload-error line as a
      // standing message on every visit, though nothing was uploaded. Only right after an upload in this visit is
      // it news; otherwise the initials show with the plain first-photo hint.
      if (!uploadedThisVisit) return wordInLang("profile.photo.addCaption", NO_PHOTO_CAPTION);
      // Deliberately not "your photo is blank" — the member chose a file and
      // it uploaded, so blaming the photo without saying what to do next
      // leaves them with no move. Naming the outcome ("came through blank")
      // and the fix ("pick another") is one short line that does both.
      return wordInLang("pef.photoBlank", "That photo came through blank. Tap to pick another.");
    case "load-error":
      // Not the member's fault and not fixable by them, so this does not
      // scold; it offers the one thing that might work.
      return wordInLang("pef.photoLoadError", "We couldn't load your photo. Tap to try another.");
    default:
      // F099 (owner UI audit 11-09): the screen is used on a computer too, so it says click or tap.
      return wordInLang("pef.photoTap", "Tap your photo to change it. A clear photo of your face works best."); // design audit 11-17 #29; V-162: the face hint, never a requirement
  }
}

interface PhotoNameSectionProps {
  profile: Profile | null;
  firstName: string;
  lastName: string;
  /** FTU-1388 (Q3-03): with setters the name is editable here (locked once the ID check verified it). */
  setFirstName?: (v: string) => void;
  setLastName?: (v: string) => void;
  initials: string;
  avatarUploading: boolean;
  onAvatarUpload: (e: React.ChangeEvent<HTMLInputElement>) => void;
}

export function PhotoNameSection({
  profile,
  firstName,
  lastName,
  setFirstName,
  setLastName,
  initials,
  avatarUploading,
  onAvatarUpload,
}: PhotoNameSectionProps) {
  // `null` until `<UserAvatar>` reaches a verdict — see its `onPhotoRejected`
  // docs. Starting at `null` means the caption says "Tap the photo to change
  // it" for the one frame before a cold fetch resolves, which is the right
  // default: promising a photo we then remove is better than accusing a
  // member of having a blank one that turns out to be fine.
  const [photoRejection, setPhotoRejection] = useState<AvatarPhotoRejection | null>(null);
  // Whether the member picked a file on this visit: only then is "came through blank" about something they did.
  const [uploadedThisVisit, setUploadedThisVisit] = useState(false);
  // Board 41: what neighbors see of the name (First L.); FTU-0595 (Q3-28) says it in Spanish too.
  const publicName = formatName(`${firstName} ${lastName}`);
  // A named handler, not an inline arrow: fileInputsKeyboardReachable reads the <input> tag up to its first ">".
  const handlePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    setUploadedThisVisit(true);
    onAvatarUpload(e);
  };

  return (
    <div className="rounded-2xl liquid-glass p-card space-y-4">
      {/* V-376 (fix queue 12-3 Q4-09): the three notes were 11-12px and, beside the avatar on a phone, wrapped into a
          six-line column. Now 13px (the scale step above 11), and on a phone the avatar sits above them, centered, so they use the full width. */}
      <div data-photo-name-row="" className="flex flex-col items-center text-center gap-4 sm:flex-row sm:text-left">
        {/* Avatar always shows the actual photo (previously hidden behind
            a full-coverage Camera overlay at opacity-100 on mobile).
            Upload trigger moved to a small floating chip at the bottom-
            right of the avatar so the user always sees their photo. */}
        {/* FTU-0596: ONE <label> around the photo AND the camera badge, so tapping the photo (as the caption says)
            opens the picker; the badge is a span inside it now (a label inside a label is invalid). */}
        <label className="relative shrink-0 cursor-pointer" data-avatar-picker="">
          {/* Squircle (rounded-ds-avatar) to match the avatar on the
              Profile landing hero exactly — both use the same 26px
              curve so the avatar reads identically across pages. */}
          {/* Migrated onto the shared `<UserAvatar>` (2026-08-31). The two
              branches this replaces were the same unreachable guard the rest
              of the app had: the photo rendered whenever `avatar_url` was
              non-null and the `<img>` had not fired `onError`, and the flat
              `bg-primary/10` initials block rendered otherwise. Every broken
              avatar measured on prod returns 200 and decodes fine — they just
              contain nothing — so `onError` never fired and the initials
              branch was unreachable for exactly the rows that needed it. The
              member editing their profile saw a blank coloured square where
              their face should be, with no way to tell whether the upload had
              worked. See `src/lib/avatarImage.ts`.

              This is also the surface where the fix is most legible: a
              monogram here means "we cannot show a photo", which is a true and
              actionable statement right next to the camera chip that fixes it.
              A cache-busted `?t=` lands on `avatar_url` after every upload, so
              `<UserAvatar>`'s src-change reset re-evaluates a fresh photo
              immediately rather than staying on a stale verdict. */}
          <UserAvatar
            userId={profile?.user_id}
            src={profile?.avatar_url}
            name={`${firstName} ${lastName}`.trim()}
            initials={initials}
            pixelSize={80}
            aria-hidden
            className="w-20 h-20 rounded-full border-2 border-primary/20"
            fallbackClassName="text-ds-24 ring-0"
            onPhotoRejected={setPhotoRejection}
            quietWhileLoading
          />
          <span
            className="absolute -bottom-2 -right-2 w-10 h-10 rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-transform"
            style={{
              background: "hsl(var(--bark))",
              border: "2px solid hsl(var(--parchment))",
              boxShadow:
                "0 1px 2px hsl(70 20% 18% / 0.22), " +
                "0 4px 10px -2px hsl(var(--bark) / 0.4)",
            }}
          >
            {avatarUploading ? (
              <Loader2 className="w-4 h-4 animate-spin" style={{ color: "hsl(var(--parchment))" }} />
            ) : (
              <Camera className="w-4 h-4" style={{ color: "hsl(var(--parchment))" }} />
            )}
            {/* The accessible name lives on the INPUT, not the <label>.
                axe flags `aria-label` on a bare <label> as aria-prohibited-attr
                and it is not a nitpick: <label> has no implicit ARIA role, so
                assistive tech IGNORES the attribute outright. The control was
                effectively unnamed — a screen reader announced only "button".
                A <label> names the control it wraps, so an sr-only child names
                the file input properly and works everywhere. */}
            <span className="sr-only focus-within:ring-2 focus-within:ring-[hsl(var(--bark)/0.45)]">{wordInLang("pef.changePhoto", "Change profile photo")}</span>
            <HiddenFileInput accept="image/*" onChange={handlePick} disabled={avatarUploading} />
          </span>
        </label>
        <div className="min-w-0 w-full sm:w-auto sm:flex-1">
          <p className="font-display font-bold leading-tight truncate text-headline-section" style={{ color: "hsl(var(--ink-deep))", letterSpacing: "-0.015em" }}>
            {`${firstName} ${lastName}`.trim() || wordInLang("pef.yourName", "Your name")}
          </p>
          {/* Board 41: what neighbors see of the name (First L., the same formatName every public
              surface uses). */}
          {`${firstName} ${lastName}`.trim() && (
            <p data-public-name="" className="font-sans mt-1 leading-snug text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
              {wordInLang("pef.publicName", `Neighbors see “${publicName}” Your full name stays private.`, { name: publicName })}
            </p>
          )}
          {/* FTU-1388 / FTU-0598 (fix queue 12-3 Q3-03): the name can be added or fixed here. It locks only once the ID
              check verified it, and then says how to change it. */}
          {setFirstName && setLastName && (
            <NameFields
              firstName={firstName}
              lastName={lastName}
              setFirstName={setFirstName}
              setLastName={setLastName}
              locked={hasIdBadge(profile?.idv_status)}
            />
          )}
          {/* `aria-live="polite"`: the verdict arrives asynchronously, after
              the bitmap decodes, so a screen-reader user who has already
              moved past this line would otherwise never learn that their
              upload came through blank. It is polite, not assertive — this
              never interrupts. */}
          <p
            aria-live="polite"
            className="font-sans mt-1 leading-snug text-ds-13"
            style={{ color: "hsl(var(--olivewood) / 0.8)" }}
          >
            {avatarCaption(photoRejection, uploadedThisVisit)}
          </p>
          {/* ── THE PUBLIC-VISIBILITY NOTICE (2026-08-31) ──────────────────
              Added after a member uploaded a photograph of their driver's
              licence as their avatar and it sat anonymously fetchable in the
              public `avatars` bucket: no login, no token, no Helpr account.

              This is the guard that actually addresses the cause. It is worth
              being explicit about why there is no clever detector here
              instead: the two identity documents found on prod were 2502×1407
              (16:9) and 1093×1491 (portrait), so an ID-card aspect-ratio test
              — the obvious heuristic, ID-1 is 1.585 — would have caught
              NEITHER. They are phone photos of a document, framed like phone
              photos of anything else. Nothing cheap and client-side separates
              a picture of a card from a picture of a face, and a heuristic
              that blocks uploads it cannot justify is worse than none.

              What was actually missing was that nobody told the member the
              photo is public. `<input type=file>` is a silent, one-tap
              publish. So: say so, at the control, before the tap, always —
              zero false positives, and it is the only version of this that
              costs a member nothing when it is wrong.

              Always rendered, not only when a photo exists: the moment it
              needs to be read is BEFORE the first upload. */}
          <p
            data-photo-public=""
            className="font-sans mt-1.5 leading-snug text-ds-13 flex items-start justify-center sm:justify-start gap-1.5"
            style={{ color: "hsl(var(--olivewood) / 0.75)" }}
          >
            <Globe className="w-3.5 h-3.5 shrink-0 mt-[3px]" aria-hidden />
            <span className="min-w-0">
              {wordInLang("pef.photoPublic", "Anyone can see this photo. Never use a photo of an ID, license or document.")}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
}

/** FTU-1388 (Q3-03): First and Last name inputs. A verified name is read-only, with the way to change it. */
function NameFields({
  firstName,
  lastName,
  setFirstName,
  setLastName,
  locked,
}: {
  firstName: string;
  lastName: string;
  setFirstName: (v: string) => void;
  setLastName: (v: string) => void;
  locked: boolean;
}) {
  return (
    <div data-name-fields="" className="mt-3 space-y-2 text-left">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div className="space-y-1">
          <Label htmlFor="profile-first-name" className="text-ds-14 font-sans font-semibold text-foreground">
            {wordInLang("pef.firstName", "First name")}
          </Label>
          <Input id="profile-first-name" autoComplete="given-name" value={firstName} readOnly={locked} maxLength={60} onChange={(e) => setFirstName(e.target.value)} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="profile-last-name" className="text-ds-14 font-sans font-semibold text-foreground">
            {wordInLang("pef.lastName", "Last name")}
          </Label>
          <Input id="profile-last-name" autoComplete="family-name" value={lastName} readOnly={locked} maxLength={60} onChange={(e) => setLastName(e.target.value)} />
        </div>
      </div>
      {locked && (
        <p data-name-locked="" className="font-sans leading-snug text-ds-13" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
          {/* How we change it: docs/runbooks/verified-name-change.md */}
          <Link to={`/profile?tab=support&topic=message&subject=${encodeURIComponent(wordInLang("pef.nameSubject", "Change my verified name"))}`} className="underline underline-offset-2" style={{ color: "hsl(var(--bark))" }}>
            {wordInLang("pef.nameLocked", "Your name matches your verified ID. To change it, message us.")}
          </Link>
        </p>
      )}
    </div>
  );
}
