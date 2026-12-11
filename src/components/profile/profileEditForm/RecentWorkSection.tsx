import { useState } from "react";
import { RoundIconButton } from "@/components/ui/RoundIconButton";
import { BrandConfirmDialog } from "@/components/ui/BrandConfirmDialog";
import { Loader2, ImagePlus, X } from "lucide-react";
import { MAX_PORTFOLIO } from "./usePortfolio";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enAccount";
import { wordInLang } from "@/lib/i18n/inLang";

interface RecentWorkSectionProps {
  /** DOM id so the profile-completion checklist can scroll here. */
  anchorId?: string;
  portfolioUrls: string[];
  portfolioUploading: boolean;
  portfolioInputRef: React.RefObject<HTMLInputElement>;
  handlePortfolioPick: (e: React.ChangeEvent<HTMLInputElement>) => void;
  removePortfolioAt: (i: number) => void;
}

/**
 * Work portfolio — photos of previous work shown on the public profile when
 * applicants are deciding who to hire. Up to 6 images, 5MB each, JPG/PNG/WEBP.
 * Uses the public `avatars` bucket path-scoped to the user's id. The user
 * explicitly asked for this in their Edit-profile screenshot review.
 */
export function RecentWorkSection({
  anchorId,
  portfolioUrls,
  portfolioUploading,
  portfolioInputRef,
  handlePortfolioPick,
  removePortfolioAt,
}: RecentWorkSectionProps) {
  // FTU-0618 (fix queue 1203): the X removed a photo on one tap. Removing deletes the file from storage at once
  // (usePortfolio's sweep), so there is nothing to undo afterwards: it asks first instead.
  const [confirmAt, setConfirmAt] = useState<number | null>(null);
  return (
    <div id={anchorId} className="rounded-2xl liquid-glass p-card space-y-4 scroll-mt-24">
      {/* Titled — the counter used to float alone on the right, so the card
          opened with "0/6" and no word saying what it counted. */}
      <div className="flex items-center justify-between gap-2">
        {/* h2, not h3: the only heading above it on the Edit Profile tab is
            the page h1 ("Edit Profile", via ProfileTabHeader → PageHeader) —
            the Photo, Contact, Bio and Skills cards above all title themselves
            with a <Label> or a <p>, so this is the FIRST sub-heading on the
            screen and an h3 skipped a level (axe `heading-order`, moderate).
            The TAG moved; `text-ds-13 font-semibold` still sets the size and
            weight, so nothing shifts on screen. */}
        <h2 className="text-ds-13 font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>
          {wordInLang("pef.recentWork", "Recent work")}
        </h2>
        {/* V-378 (fix queue 12-3 Q4-09): "0/6" alone never said what it counted. */}
        <span data-portfolio-limit="" className="text-ds-13 text-muted-foreground">{wordInLang("pef.upToPhotos", `Up to ${MAX_PORTFOLIO} photos`, { n: MAX_PORTFOLIO })}</span>
      </div>
      {/* FTU-0597: the skills card's own note; everyone posts and works, so this card is optional for a poster. */}
      <p className="text-ds-11 text-muted-foreground -mt-2" data-recent-work-hint="">{t("profile.recentWork.onlyIfWork")}</p>
      {/* One paragraph, ONE typeface. The emphasis span used to carry
          `not-italic font-sans`, so the sentence broke mid-paragraph from
          serif italic into upright sans — two fonts inside one block of copy.
          Emphasis now rides weight + colour while the family stays put, which
          is the pattern the rest of this form already uses (see the "Next: …"
          line in ProfileEditForm). */}
      <p className="font-sans leading-snug -mt-1 text-ds-12" style={{ color: "hsl(var(--olivewood) / 0.8)" }}>
        {/* Design audit area 09 M10: neighbors, not "applicants" (posters see these when choosing a Helpr). */}
        {wordInLang("pef.recentWorkBody", "Photos of work you've done, shown on your public profile.")}
        {" "}<span className="font-semibold" style={{ color: "hsl(var(--ink-deep))" }}>{wordInLang("pef.photosAutoSave", "Photos save automatically.")}</span>
        {/* FTU-1408: the avatar's "Anyone can see this photo" has its twin here (they sit in a public bucket). */}
        {" "}{t("profile.recentWork.public")}
      </p>
      {/* V-378: on a computer the three columns made one empty "Add photo" box about 340px square, read as a broken
          image. Six tiles of at most 140px in one row there; three across on a phone, as before. */}
      <div data-portfolio-grid="" className="grid grid-cols-3 sm:grid-cols-[repeat(6,minmax(0,8.75rem))] gap-2">
        {portfolioUrls.map((url, i) => (
          <div key={url} className="relative aspect-square rounded-2xl overflow-hidden border border-border/60 group">
            <img
              loading="lazy"
              decoding="async"
              src={url}
              alt={wordInLang("pef.workSample", `Work sample ${i + 1}`, { n: i + 1 })}
              className="w-full h-full object-cover"
            />
            <RoundIconButton
              size="sm"
              onClick={() => setConfirmAt(i)}
              aria-label={wordInLang("pef.removePhotoAria", "Remove this photo")}
              className="absolute top-0.5 right-0.5"
              style={{
                background: "hsla(0, 0%, 0%, 0.55)",
                backdropFilter: "blur(6px)",
                WebkitBackdropFilter: "blur(6px)",
              }}
            >
              <X className="w-3.5 h-3.5 text-white" />
            </RoundIconButton>
          </div>
        ))}
        {portfolioUrls.length < MAX_PORTFOLIO && (
          <button
            type="button"
            onClick={() => portfolioInputRef.current?.click()}
            disabled={portfolioUploading}
            className="aspect-square rounded-2xl flex items-center justify-center p-2 sm:p-3"
          >
            {/* Inset dashed affordance, not a full-bleed tile — reads as "add"
                rather than a same-size peer of the actual photo thumbnails. */}
            <div className="w-full h-full rounded-xl border-2 border-dashed border-border/60 hover:border-primary/40 flex flex-col items-center justify-center gap-1 text-muted-foreground hover:text-primary active:scale-[0.98] transition-all">
              {portfolioUploading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <>
                  <ImagePlus className="w-6 h-6" aria-hidden />
                  <span data-portfolio-add="" className="text-ds-13 font-sans font-semibold">{wordInLang("pef.addPhoto", "Add photo")}</span>
                </>
              )}
            </div>
          </button>
        )}
      </div>
      <BrandConfirmDialog
        open={confirmAt !== null}
        onOpenChange={(open) => { if (!open) setConfirmAt(null); }}
        title={t("profile.recentWork.removeTitle")}
        description={t("profile.recentWork.removeBody")}
        primaryLabel={t("profile.recentWork.removeYes")}
        primaryTone="sienna"
        primaryHaptic="warning"
        onPrimary={() => {
          const i = confirmAt;
          setConfirmAt(null);
          if (i !== null) removePortfolioAt(i);
        }}
        secondaryLabel={t("profile.recentWork.removeKeep")}
      />
      <input
        ref={portfolioInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp"
        multiple
        className="hidden"
        onChange={handlePortfolioPick}
        disabled={portfolioUploading}
      />
    </div>
  );
}
