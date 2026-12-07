import { Link } from "react-router-dom";
import { SMALL_BIZ_SLUG, SMALL_BIZ_WORDS as W, smallBizDay, smallBizTitle } from "@/content/giftGuideSmallBiz.mjs";

/**
 * On the Shop Small Louisiana guide: the way to the sponsors' page. Its own file (land #5181, Q178): GiftGuideView
 * imported it from GiftGuideSmallBiz.tsx, which put the sponsor cards and their styles (only the Small Business
 * Saturday deals day draws them) on every guide page's critical path.
 */
export function SmallBizLink() {
  const today = smallBizDay(new Date());
  return (
    <Link to={`/gift-guides/${SMALL_BIZ_SLUG}`} className="gg-sb-feature" data-gift-sb-link="">
      <span>
        <b>{smallBizTitle(today)}</b>
        <span>{W.featuredLine}</span>
        <i aria-hidden="true">{W.featuredCta} ›</i>
      </span>
    </Link>
  );
}
