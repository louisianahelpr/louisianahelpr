/**
 * Social pages (owner 12-03, slice L2; migration 20261203192627_shops_social_pages.sql): the Edit my shop section
 * below About where an owner adds, changes or clears the shop's Instagram, Facebook and TikTok links. No website box
 * (owner Q3 no), and never the word "Follow" (the shop page's in-app Follow button already uses it).
 *
 * The boxes are part of the shop form: its one Save runs shops_save_my_shop first, then shops_set_my_links
 * (ShopEditView). A refusal shows in red under its own box, from the client check at once (normalizeShopLink) or
 * from the server's. Every word comes from the dictionary (shb.social.*), so Spanish members read Spanish.
 */
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SHOP_LINK_KINDS, type ShopLinkKind } from "@/lib/shops/links";
import { OptionalMark } from "./OptionalMark";
import { useLanguage } from "@/lib/i18n/language";
import type { MsgKey } from "@/lib/i18n/en";
import "@/lib/i18n/enShopsBrowse";
import { FieldError, type FieldErrors, invalidProps } from "./shopEditForm";

const LABEL: Record<ShopLinkKind, MsgKey> = {
  instagram: "shb.social.instagram",
  facebook: "shb.social.facebook",
  tiktok: "shb.social.tiktok",
};
const PLACEHOLDER: Record<ShopLinkKind, MsgKey> = {
  instagram: "shb.social.phInstagram",
  facebook: "shb.social.phFacebook",
  tiktok: "shb.social.phTiktok",
};

export function ShopSocialPagesFields({ values, errors, onChange, lockedNote = null }: {
  values: Record<ShopLinkKind, string>;
  errors: FieldErrors;
  onChange: (kind: ShopLinkKind, value: string) => void;
  /** SHO-041: a hidden shop's links can't change (the server refuses): the boxes are off and this says why. */
  lockedNote?: string | null;
}) {
  const { t } = useLanguage();
  return (
    <fieldset className="space-y-3" data-testid="shop-social-pages">
      <legend className="text-ds-13 font-medium">{t("shb.social.title")} <OptionalMark /></legend>
      <p className="text-ds-11 text-muted-foreground">{t("shb.social.help")}</p>
      {SHOP_LINK_KINDS.map((kind) => (
        <div key={kind} className="space-y-1.5">
          <Label htmlFor={`shop-${kind}`}>{t(LABEL[kind])}</Label>
          <Input
            id={`shop-${kind}`}
            type="text"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            maxLength={200}
            disabled={!!lockedNote}
            value={values[kind]}
            placeholder={t(PLACEHOLDER[kind])}
            onChange={(e) => onChange(kind, e.target.value)}
            {...invalidProps(kind, errors)}
          />
          <FieldError field={kind} errors={errors} />
        </div>
      ))}
      {lockedNote && <p className="text-ds-11 text-muted-foreground" data-testid="shop-social-locked">{lockedNote}</p>}
    </fieldset>
  );
}
