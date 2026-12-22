/**
 * The small heading Browse draws above its grid, kept out of DeclutterBrowseView.tsx (component-size ratchet).
 * FTU-0723: after the "New this week" row the grid says what it is. (The "your listings aren't shown here" line is gone:
 * D-050, one line at a time over the grid; a member's own listings are one tap away on Selling.)
 */
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";

export function AllItemsHeading() {
  const { t } = useLanguage();
  return <h2 data-all-items="" className="text-base font-semibold">{t("decl.allItems")}</h2>;
}
