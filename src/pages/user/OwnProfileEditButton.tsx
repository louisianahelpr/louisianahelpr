import { useNavigate } from "react-router-dom";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EDIT_PROFILE_PATH } from "@/components/profile/profileLanding/YouCard";
import "@/lib/i18n/enYourPage";
import { useLanguage } from "@/lib/i18n/language";

/**
 * Your own public profile's title-row Edit (app audit A3-C6, 2026-10-29): one tap to Edit profile.
 * A ghost button in the More options button's rounded-ds-md shape, at the shared `sm` size (44px, the tap minimum).
 */
export function OwnProfileEditButton() {
  const navigate = useNavigate();
  const { t } = useLanguage();
  return (
    <Button
      variant="ghost"
      size="sm"
      type="button"
      data-testid="own-profile-edit"
      aria-label={t("yp.you.editLabel")}
      onClick={() => navigate(EDIT_PROFILE_PATH)}
      className="min-w-11 px-2 sm:px-3 shrink-0 gap-1.5 font-bold"
      style={{ color: "hsl(var(--bark))" }}
    >
      <Pencil className="w-4 h-4" aria-hidden />
      {/* V-195 (fix queue 12-3 Q3-28): "Edit" in words at every width (a bare pencil on a phone read as nothing). */}
      <span>{t("yp.you.edit")}</span>
    </Button>
  );
}
