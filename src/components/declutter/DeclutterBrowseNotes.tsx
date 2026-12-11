/**
 * Two small lines Browse draws above its grid, kept out of DeclutterBrowseView.tsx (component-size ratchet).
 * FTU-0723: after the "New this week" row the grid says what it is. FTU-0736 / FTU-1084: the viewer's own listings stay
 * out of Browse (owner 11-25), so one muted line says where they are.
 */
import { Link } from "react-router-dom";
import { useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enDeclBrowse";

export function AllItemsHeading() {
  const { t } = useLanguage();
  return <h2 data-all-items="" className="text-base font-semibold">{t("decl.allItems")}</h2>;
}

export function OwnItemsNote({ count }: { count: number }) {
  const { t } = useLanguage();
  if (count < 1) return null;
  return (
    <p data-own-items-note="" className="text-ds-13 text-muted-foreground">
      {count === 1 ? t("decl.own.one") : t("decl.own.many", { n: count })}{" "}
      <Link to="/declutter?tab=selling" className="link-standard font-semibold text-foreground">{count === 1 ? t("decl.own.linkOne") : t("decl.own.link")}</Link>
    </p>
  );
}
