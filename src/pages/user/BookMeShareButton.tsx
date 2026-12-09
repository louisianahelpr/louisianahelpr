import { Share2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { firstNameOf } from "@/lib/bookMe";
import { shareMyPage } from "@/lib/profileLink/api";
import "@/lib/i18n/enYourPage";
import { useLanguage } from "@/lib/i18n/language";
import { OwnProfileEditButton } from "./OwnProfileEditButton";

/**
 * Share your page on your own profile: opens the share sheet (or copies the link) for your one public page,
 * /u/<handle> (owner 2026-11-05, share-profile audit H5; it shared /book/<id> before). Same look as
 * OwnProfileEditButton beside it: icon only on a phone, so the header stays whole at 375.
 */
function BookMeShareButton({ displayName }: { displayName: string }) {
  const { t } = useLanguage();
  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      data-testid="own-profile-book-me"
      aria-label={t("yp.shareMyProfileLink")}
      onClick={() => void shareMyPage(firstNameOf(displayName))}
      className="min-w-11 px-2 sm:px-3 shrink-0 gap-1.5 font-bold"
      style={{ color: "hsl(var(--bark))" }}
    >
      <Share2 className="w-4 h-4" aria-hidden />
      {/* Fix queue 1203 FTU-0235: one name for the one link, "Share my profile", as on /u and in Settings.
          V-195 (fix queue 12-3 Q3-28): a phone says "Share" beside the icon, not the icon alone. */}
      <span className="max-sm:hidden">{t("yp.shareMyProfile")}</span>
      <span className="sm:hidden" data-own-share-short="">{t("yp.share")}</span>
    </Button>
  );
}

/**
 * The title-row actions on your own public profile: the share button
 * just before Edit, in one row. Lives here (not inline in UserProfile.tsx) so
 * that page stays under its component-size baseline.
 */
export function OwnProfileActions({ userId, displayName, pageHidden = false }: { userId: string | undefined; displayName: string; pageHidden?: boolean }) {
  return (
    <div className="flex items-center gap-1">
      {/* V-007 (fix queue 12-3 Q3-04): no "Share my profile" while your page is hidden (others would get "isn't available"). */}
      {userId && !pageHidden && <BookMeShareButton displayName={displayName} />}
      <OwnProfileEditButton />
    </div>
  );
}
