/**
 * The Privacy "Sponsors, Secret Santa & wish lists" row's words (PUB-04, owner approved 2026-12-30). Each sentence is what
 * the database keeps and when it deletes it:
 *   sponsor_signups / sponsor_invites   20261109162829: no cron or prune touches either table
 *   secret_santa_expire (hourly)        deletes at expires_at, which secret_santa_create caps at now() + 90 days
 *   gift_wish_list_prune (daily)        lists with no account after 90 days, wish_link_requests after 180
 *   gift_price_alerts_expire (hourly)   sign-ups made before the last February 1
 * A JSX value, not a component, as termsGiftCards.tsx is (the search highlighter walks the <p> elements).
 * Guard: src/test/legalMatchesTheApp1230.test.tsx.
 */
export const SPONSOR_AND_GIFT_PRIVACY_BODY = (
  <>
    <p><strong className="text-foreground">Sponsors:</strong> If your business signs up to sponsor our giveaways, we keep what you put in the form: your business name, contact name, email, phone, website, social pages, prize and logo. We also keep the business name and email of businesses we invite to sponsor. We use these to plan our giveaways, and they are not deleted automatically.</p>
    <p><strong className="text-foreground">Secret Santa:</strong> If you draw names with us, we keep the names you type, who drew whom, and the budget, gift day and wish list links if you add them. Each person’s private link shows them who they give to. We delete a draw at most 90 days after you make it.</p>
    <p><strong className="text-foreground">Wish lists:</strong> When you save or share a gift list with us, we keep its name and the gifts on it, and anyone with its link can open it. The list on your account stays until you delete it or your account. Every other shared list is deleted after 90 days. If you add a gift that isn’t from our guides, we keep the words and any store link you gave us for 180 days.</p>
    <p><strong className="text-foreground">Price-drop emails:</strong> If you ask for an email when a saved gift drops in price, we keep your email address and those gifts. You can unsubscribe from any of these emails. We delete the sign-ups every year on February 1.</p>
  </>
);
