import "@/lib/i18n/enYourPage";
import { useLanguage } from "@/lib/i18n/language";

interface OwnProfilePreviewNoteProps {
  avatarUrl: string | null | undefined;
  bio: string | null | undefined;
  skills: string | null | undefined;
}

/**
 * V-194 (fix queue 12-3 Q3-28): one plain line on your own public page saying it is what
 * other members see, and, while the photo, intro or skills are still empty, where to add them.
 * One sentence, not a checklist or meter (owner 2026-08-27: no completion card on the preview).
 */
export function OwnProfilePreviewNote({ avatarUrl, bio, skills }: OwnProfilePreviewNoteProps) {
  const { t } = useLanguage();
  const missing = !avatarUrl?.trim() || !bio?.trim() || !skills?.split(",").some((s) => s.trim());
  return (
    <p data-own-profile-note="" className="text-ds-14 leading-snug text-muted-foreground">
      {t("yp.own.previewNote")}
      {missing && <> {t("yp.own.fillIn")}</>}
    </p>
  );
}
