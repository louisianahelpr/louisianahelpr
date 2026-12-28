/**
 * Spanish language option (owner-approved 2026-10-29, Builder 60): on every
 * screen converted to the dictionary, no member-facing words are written in
 * the component. They come from t("...") (src/lib/i18n/en.ts + es.ts), so a
 * Spanish member never meets a stray English line on a converted screen, and
 * a new string added later fails here until it goes through the dictionary.
 *
 * What counts as written-in words (comments ignored via blankComments):
 *   - JSX text between tags: <h1>Log in</h1>
 *   - aria-label / placeholder / title / alt with a literal value
 *   - a capitalised sentence-like string literal ("Add your password",
 *     toast.error("..."), cond ? "Hide" : "Show")
 * CONVERTED is the inventory; ALLOWED holds the exact non-UI literals (font
 * names, test ids) per file, two-way (an entry no longer present fails too).
 *
 * The landing hero's English lines are LOCKED (CLAUDE.md): en.ts must keep
 * them word for word, and es.ts must carry their Spanish.
 *
 * @mutate src/pages/auth/Login.tsx | {t("login.passwordMissing")} | Add your password
 * @mutate src/pages/auth/Login.tsx | aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")} | aria-label={showPassword ? "Hide password" : "Show password"}
 * @mutate src/lib/i18n/enScreens.ts | "hero.subhead": "Hire help, find work, or buy and sell. One account, real neighbors.", | "hero.subhead": "Hire help or find work.",
 * @mutate src/components/MobileNav.tsx |     const shown = shownKey ? tr(shownKey) : label; |     const shown = label;
 * @mutate src/lib/i18n/navLabels.ts |   "/messages": "nav.messages",\n | \n
 * @mutate src/pages/home/HomeDashboard.tsx | >{t("home.caughtUp")}</p> | >You're all caught up</p>
 * @mutate src/pages/home/HomeDashboard.tsx | <GroupSection title={t("home.comingUp")}> | <GroupSection title="Coming up">
 * @mutate src/components/messages/chatView/ChatTimeline.tsx | {composerLocked ? t("msg.noneYet") : activeConvo.viewerIsOfferedHelper ? t("msg.offer.emptyAsk") : t("msg.sayHello")} | {composerLocked ? "No messages yet." : activeConvo.viewerIsOfferedHelper ? t("msg.offer.emptyAsk") : "Say hello."}
 * @mutate src/pages/messages/useMessageSections.tsx | label={t("msg.filterAria")} | label="Filter messages"
 * @mutate src/components/declutter/DeclutterOfferPanel.tsx | <dt className="font-bold text-foreground">{t("offer.youPayIfYes")}</dt> | <dt className="font-bold text-foreground">You pay if the seller says yes</dt>
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx |           {t("free.takeBack")}\n |           Take back my ask\n
 * @mutate src/components/declutter/DeclutterFreeClaim.tsx | {t("free.pick")} | Pick
 * @mutate src/components/declutter/FreeAskSheet.tsx | === "today" ? t("fask.today") : | === "today" ? "Today" :
 * @mutate src/components/declutter/FreeAskSheet.tsx | text-base font-semibold">{t("fask.when")}</h2> | text-base font-semibold">When can you pick it up?</h2>
 * @mutate src/components/declutter/DeclutterQuestions.tsx | text-muted-foreground">{t("dq.none")}</p> | text-muted-foreground">No questions yet.</p>
 * @mutate src/components/declutter/DeclutterOfferTrade.tsx | label={t("dp.tradeListLabel")} | label="Your listing to trade"
 * @mutate src/components/declutter/SellSummaryCard.tsx | placeholder={t("sell.detailsPlaceholder")} | placeholder="Anything else buyers should know (optional)"
 * @mutate src/components/declutter/ManagerActForSeller.tsx | font-semibold">{t("dsl.mgr.draftsHead")}</h3> | font-semibold">Drafts</h3>
 * @mutate src/components/declutter/MeetupTimesCard.tsx | {save.isPending ? t("dsl.mt.saving") : t("dsl.mt.save")} | {save.isPending ? "Saving…" : "Save times"}
 * @mutate src/components/messages/ConversationListBody.tsx |                 {t("msg.noneMatch")}\n |                 No conversations match\n
 * @mutate src/components/wallet/PayoutCelebration.tsx | {wordInLang("mny.pc.details", "View details")} | View details
 * @mutate src/components/ReferralSection.tsx | dialogTitle: wordInLang("ref.shareDialog", "Share your referral") | dialogTitle: "Share your referral"
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { readdirSync } from "./helpers/trackedFiles";
import { join, resolve } from "node:path";
import { blankComments } from "@/test/helpers/blankNonCode";
import { en } from "@/lib/i18n/en";
import { es } from "@/lib/i18n/es";
import { navKey } from "@/lib/i18n/navLabels";
import { leftItems, rightItems, exploreItem, youItem, sectionItems } from "@/components/mobileNav/mobileNavHelpers";
import { SECTIONS } from "@/components/sections/sectionsConfig";

const ROOT = resolve(__dirname, "..", "..");

/** Screens (and shared pieces of them) whose words all go through t(). */
const CONVERTED = [
  // JOB-252 (audit 12-25): the day-before confirm, the nudge and the date change.
  "src/components/JobConfirmation.tsx",
  "src/components/job-card/NudgeConfirmLink.tsx",
  "src/components/schedule/ScheduleChangeControl.tsx",
  "src/components/schedule/ChangeJobSheet.tsx",
  "src/components/jobs/MarkFixDoneConfirm.tsx",
  // SHO-332/365/511: every Shops screen; the walk below keeps a new one from being left out.
  "src/components/shops/OlderShopTalks.tsx",
  "src/components/shops/PublicShopExtras.tsx",
  "src/components/shops/ShopCloseCard.tsx",
  "src/components/shops/ShopCustomOrderForm.tsx",
  "src/components/shops/ShopCustomQuoteForm.tsx",
  "src/components/shops/ShopCustomRequestsList.tsx",
  "src/components/shops/ShopDigitalFiles.tsx",
  "src/components/shops/ShopDigitalOrder.tsx",
  "src/components/shops/ShopHomeKitchenCard.tsx",
  "src/components/shops/ShopItemKindType.tsx",
  "src/components/shops/ShopItemNeeds.tsx",
  "src/components/shops/ShopItemNextSteps.tsx",
  "src/components/shops/ShopParishesField.tsx",
  "src/components/shops/ShopPayoutLine.tsx",
  "src/components/shops/ShopPayoutRow.tsx",
  "src/components/shops/ShopsFollowing.tsx",
  "src/components/shops/ShopsGuestRoute.tsx",
  "src/components/LanguageToggle.tsx",
  "src/components/notificationPreferences/SmsAlertsCard.tsx",
  "src/components/auth/OrRule.tsx",
  "src/pages/auth/Login.tsx",
  "src/pages/auth/Signup.tsx",
  "src/pages/auth/signup/SignupStep1.tsx",
  "src/pages/auth/CompleteProfile.tsx",
  "src/pages/auth/completeProfile/CompleteProfileIntro.tsx",
  "src/pages/auth/completeProfile/saveCompletedProfile.ts", // CompleteProfile's save path (Q806)
  "src/components/profile/DeleteAccountDialog.tsx",
  "src/components/profile/DeleteAccountReauth.tsx",
  "src/pages/jobs/JobsSection.tsx",
  "src/components/sections/SectionTabs.tsx",
  "src/components/sections/ExploreSwitcher.tsx",
  "src/components/sections/SoonPill.tsx",
  "src/components/sections/AppTopBar.tsx",
  // F260q (owner 11-11 "Spanish everything"): the section search bar and Declutter Browse's chips and cards.
  "src/components/sections/SectionSearchBar.tsx",
  "src/components/declutter/DeclutterActiveFilters.tsx",
  "src/components/declutter/DeclutterItemCard.tsx",
  // F260q: Home (the Dashboard) chrome; its to-do lines are data (useNeedsYouTodos.ts).
  "src/pages/home/HomeDashboard.tsx",
  // F260q: Messages (the inbox list, its chips and header, the open thread's timeline and jump chip).
  "src/components/messages/ConversationListBody.tsx",
  "src/components/messages/ConversationListHeader.tsx",
  "src/components/messages/ConversationList.tsx",
  "src/components/messages/ConversationRow.tsx",
  "src/components/messages/MessageBubble.tsx",
  "src/components/messages/chatView/ChatTimeline.tsx",
  "src/components/messages/chatView/JumpToBottomButton.tsx",
  "src/pages/messages/useMessageSections.tsx",
  // F260q: Declutter's buy bar and offer box (enOffer.ts).
  "src/components/declutter/DeclutterOfferPanel.tsx",
  "src/components/declutter/DeclutterQuestions.tsx",
  // F260q: the item page's panels (enDeclPanels.ts): price drop, price hint, delivery prices, trade offer.
  "src/components/declutter/DeclutterPriceDrop.tsx",
  "src/components/declutter/DeclutterPriceHint.tsx",
  "src/components/declutter/DeliveryPriceList.tsx",
  "src/components/declutter/DeclutterOfferTrade.tsx",
  "src/components/declutter/ItemPickupBlock.tsx",
  // F260q: the Sell form's summary card (sell.* in enDeclPanels.ts).
  "src/components/declutter/SellSummaryCard.tsx",
  "src/components/declutter/SellTradesRow.tsx",
  "src/components/declutter/CategoryDrillDown.tsx",
  "src/components/declutter/OfferSentWhatNext.tsx",
  "src/pages/home/homeDashboard/PosterFirstJobCard.tsx",
  // F260q: Declutter's offer cards (Buying's "Your offers", Selling's "Offers on your items"; enDeclOffers.ts).
  "src/components/declutter/DeclutterOffersSection.tsx",
  "src/components/declutter/SellOneScreen.tsx",
  // F260q: the whole free-item file (asker's panel, rules sentence, giver's list, Buying's asks, free checkout; enFree.ts)
  // and the Ask for it sheet (enFreeAsk.ts).
  "src/components/declutter/DeclutterFreeClaim.tsx",
  "src/components/declutter/FreeAskSheet.tsx",
  "src/components/declutter/DeclutterPorchPlaces.tsx",
  "src/components/declutter/ConfirmPickupSpot.tsx",
  "src/components/declutter/DeclutterOfferRules.tsx",
  "src/components/declutter/DeclutterTradeRules.tsx",
  "src/components/declutter/ShipItRow.tsx",
  "src/components/declutter/DeclutterBunchCard.tsx",
  "src/components/declutter/DeclutterBunchPhotos.tsx",
  "src/components/declutter/DeclutterBunchPile.tsx",
  "src/components/declutter/DeclutterBunchBar.tsx",
  "src/components/declutter/DeclutterBunchResults.tsx",
  "src/components/declutter/DeclutterBunchMovingSale.tsx",
  "src/components/declutter/BunchDraftsSection.tsx",
  "src/components/declutter/SellingNowRow.tsx",
  "src/components/declutter/DeclutterMineViews.tsx",
  "src/components/declutter/DeclutterBuyingViews.tsx",
  "src/components/declutter/DeclutterBunchView.tsx",
  "src/components/declutter/DeclutterBunchIntake.tsx",
  "src/components/declutter/DeclutterSellPhotos.tsx",
  "src/components/declutter/SellProgress.tsx",
  "src/components/declutter/DeclutterSellSteps.tsx",
  "src/components/declutter/DeclutterBunchRow.tsx",
  "src/components/declutter/TabletSellRow.tsx",
  "src/components/declutter/SellChooserEntry.tsx",
  "src/components/declutter/DeclutterDeliverEntry.tsx",
  // F260q: the member's own "Your page" card (enYourPage.ts).
  "src/components/profile/YourPageLink.tsx",
  "src/components/messages/DeclutterOrderTalkInbox.tsx",
  // F260q: Home's money strip and the head of You › Money (enMoneyTiles.ts).
  "src/pages/home/homeDashboard/HomeMoneyTiles.tsx",
  // F260q: the deal room's receipt card and system rows (enChatEvents.ts, built by jobSystemEvents.ts).
  "src/components/messages/chatView/ChatReceiptCard.tsx",
  "src/components/messages/chatView/SystemEventRow.tsx",
  // F260q: the sell form's photo-tool panel (enAiDraft.ts).
  "src/components/declutter/SellAiDraft.tsx",
  // F260q: the job page's list-it-for-the-seller panel (enListForSeller.ts).
  "src/pages/jobs/appliedJobCard/steps/ListForSellerPanelOpen.tsx",
  // Area 07 H1 (design audit 11-18): the Shops order card and the shop page (enShopOrders.ts).
  "src/components/shops/ShopOrderCard.tsx",
  "src/components/shops/ShopOrderHelprPickup.tsx",
  "src/components/shops/ShopOrderHeading.tsx",
  // SHO-197 (fix queue 12-03): the buyer's order sheet and what opens from it.
  "src/components/shops/ShopOrderSheet.tsx",
  "src/components/shops/ShopItemSheet.tsx",
  "src/components/shops/ShopReviewOrderBar.tsx",
  "src/components/shops/ShopOrderOptions.tsx",
  "src/components/shops/ShopMyStrikes.tsx",
  "src/components/shops/ShopView.tsx",
  // Area 07 H1 (design audit 11-18): Shops (browse, its cards, the buyer's orders, reviews, the public shop page; enShopsBrowse.ts).
  "src/components/shops/ShopsHomeView.tsx",
  // SHO-099: the Shop tab's See my shop / Share my shop and Licensed & Insured, shared with /shops/dashboard.
  "src/components/shops/ShopTabExtras.tsx",
  "src/components/shops/ShopsBrowseParts.tsx",
  "src/components/shops/ShopBrowseCard.tsx",
  "src/components/shops/ShopMyOrdersView.tsx",
  "src/components/shops/ShopReviews.tsx",
  "src/components/shops/PublicShopView.tsx",
  // Area 07 pass 2: the shop owner's dashboard, its Products and its settings (the option words themselves come from
  // orders.ts / handover.ts, which PR #4702 rewrites; ShopHandoverModePicker also holds the buyer's HandoverModeNote).
  // Social pages (12-03, L2): the edit section's boxes and the shop page's "Find us on" row (shb.social.*).
  "src/components/shops/ShopSocialPagesFields.tsx",
  "src/components/shops/ShopSocialRow.tsx",
  "src/components/shops/ShopDashboardView.tsx",
  "src/components/shops/ShopDashboardProducts.tsx",
  // Polish 12-02 (audit 12-01 #190 slice): the Shops page titles. (ShopItemsList keeps its pinned "Loading items"
  // label and ShopProfile its item-card words for now, so neither is listed yet.)
  "src/pages/shops/ShopOrdersPage.tsx",
  "src/pages/shops/ShopDashboardPage.tsx",
  "src/components/shops/ShopDeliveryPicker.tsx",
  "src/components/shops/ShopCustomOrdersPicker.tsx",
  "src/components/shops/ShopCancelPolicyPicker.tsx",
  "src/components/shops/shopSettingsUi.tsx",
  // SHO-511 (fix queue 12-03, buy-path slice): the cancel dialogs, buyer and shop (sho.cx.* in enShopOrders.ts).
  "src/components/shops/ShopOrderCancel.tsx",
  // SHO-511 (fix queue 12-03, buy path, 12-08): the handover step on an order card (sho.ho.* in enShopOrders.ts) and the
  // shop chat (msg.shop.* in enMessages.ts).
  "src/components/shops/ShopHandoverActions.tsx",
  "src/components/shops/ShopTalk.tsx",
  // Audit 11-30 High #8: You › Money (enMoneyPages.ts), Account and security's cards (sec.* in enAccount.ts) and the
  // Notifications rows (np.* in enNotifPrefs.ts). homeAccountInSpanish1130.test.tsx renders them in Spanish.
  "src/components/profile/earningsTab/MoneyViewSwitcher.tsx",
  "src/components/profile/earningsTab/EarningsRangeToggle.tsx",
  "src/components/profile/earningsTab/MoneyRecordRows.tsx",
  "src/components/profile/earningsTab/EarningsSummaryCard.tsx",
  "src/components/profile/earningsTab/DeclutterSalesEarned.tsx",
  "src/components/profile/earningsTab/WalletCard.tsx",
  "src/components/money/MoneyHelp.tsx",
  "src/components/profile/PasswordResetCard.tsx",
  // UI-25 (audit 12-25): Tips and approvals, and the counts on a member's page (aut.* and up.* in enAccount.ts).
  "src/pages/profile/AutoTip.tsx",
  "src/pages/profile/AutoTipExample.tsx",
  "src/pages/user/AtAGlanceCard.tsx",
  "src/pages/user/UserProfileLoadingBody.tsx",
  "src/components/notificationPreferences/MessagePreviewRow.tsx",
  "src/components/notificationPreferences/SavedHelprNudgeCard.tsx",
  "src/components/notificationPreferences/QuoteRemindersRow.tsx",
  "src/components/notificationPreferences/DeclutterNotificationGroup.tsx",
  // FTU-1130 / FTU-1610 (fix queue Q3-34): the shared error, loading, offline and scroll-to-top pieces. They draw on
  // boot, before enScreens loads, so they read the dictionary through wordInLang("key", "English") (inLang.ts); the
  // detector accepts that only when the key has its Spanish and the English matches the dictionary word for word.
  "src/components/RouteErrorBoundary.tsx",
  "src/components/ErrorBoundary.tsx",
  "src/components/SectionBoundary.tsx",
  "src/components/ChunkRecoveringState.tsx",
  "src/components/RouteSuspenseFallback.tsx",
  "src/components/ScrollToTop.tsx",
  "src/components/OfflineBanner.tsx",
  // SHO-511 (fix queue 12-03, Q2-08): the rest of Shops a buyer reads (a shop's page, its policies, Report, a visitor's
  // item sheet, Ask for a custom order, Downloads) and the open-a-shop / Edit my shop form with its sections and settings.
  // Still English and so not listed: the custom-order inbox and forms and the download files and orders
  // (ShopCustomRequestsList, ShopCustomOrderForm, ShopCustomQuoteForm, ShopDigitalFiles).
  // SHO-135 (12-16): the item editor a Spanish owner opens from Productos reads every word through the dictionary
  // (wordInLang / t), so it is listed and stays that way.
  "src/components/shops/ShopItemEditor.tsx",
  "src/components/shops/ShopItemOptionsEditor.tsx",
  "src/components/shops/ShopItemPreorderEditor.tsx",
  "src/components/shops/ShopItemPhotosSection.tsx",
  "src/components/shops/ShopItemStartPhotos.tsx",
  "src/components/shops/ShopItemHeldNotice.tsx",
  "src/components/shops/OptionalMark.tsx",
  "src/components/shops/PublicShopGuestSoon.tsx",
  "src/components/shops/PublicShopItemSheet.tsx",
  "src/components/shops/ShopCategoryQuickPick.tsx",
  "src/components/shops/ShopCustomRequestSheet.tsx",
  "src/components/shops/ShopDailyCap.tsx",
  "src/components/shops/ShopDigitalBuy.tsx",
  "src/components/shops/shopEditForm.tsx",
  "src/components/shops/ShopEditNotices.tsx",
  "src/components/shops/ShopEditPhotos.tsx",
  "src/components/shops/ShopEditView.tsx",
  "src/components/shops/ShopFaqs.tsx",
  "src/components/shops/ShopFaqsEditor.tsx",
  "src/components/shops/ShopHandoverModePicker.tsx",
  "src/components/shops/ShopHoursFields.tsx",
  "src/components/shops/ShopItemsList.tsx",
  "src/components/shops/ShopItemsSection.tsx",
  "src/components/shops/ShopItemWhere.tsx",
  "src/components/shops/ShopNotificationsRow.tsx",
  "src/components/shops/ShopOffersFields.tsx",
  "src/components/shops/ShopOpenIntro.tsx",
  "src/components/shops/ShopOrderRefundLine.tsx",
  "src/components/shops/ShopPageLoading.tsx",
  "src/components/shops/ShopPausedBanner.tsx",
  "src/components/shops/ShopPauseRow.tsx",
  "src/components/shops/ShopPermitSection.tsx",
  "src/components/shops/ShopPickupAddressSection.tsx",
  "src/components/shops/ShopPolicies.tsx",
  "src/components/shops/ShopPreorderBits.tsx",
  "src/components/shops/ShopProfile.tsx",
  "src/components/shops/ShopReadyTapCancelPicker.tsx",
  "src/components/shops/ShopReport.tsx",
  "src/components/shops/ShopSetupCard.tsx",
  "src/components/shops/shopsUi.tsx",
  "src/pages/shops/ShopEditPage.tsx",
  "src/pages/shops/ShopsPage.tsx",
  // FTU-0826 (fix queue Q3-43): the porch and delivery status lines, the porch photo captions and money notes, the
  // handover sheets' Retake and porch photo, the order chat's photo parts, and the Updating pill.
  "src/components/declutter/DeclutterPorchHandover.tsx",
  "src/components/declutter/DeclutterHandoverSheets.tsx",
  "src/components/declutter/OrderTalkPhotoParts.tsx",
  "src/components/declutter/OrdersUpdating.tsx",
  // JOB-345 (fix queue Q4-71): the rest of the money surfaces, the owed line, the 1099-K banner and the hire prompt.
  "src/components/money/FeesOwedLine.tsx",
  "src/components/profile/earningsTab/ThresholdBanner.tsx",
  "src/components/profile/earningsTab/EarningsToolsMenu.tsx",
  "src/components/payouts/HiredPayoutSetupDialog.tsx",
  "src/components/payouts/PayoutSetupJobNotice.tsx",
  "src/hooks/useStartPayoutSetup.ts",
  // Q4-71 review (JOB-345): the tax export's dialog and files, and the payout account card.
  "src/components/EarningsExport.tsx",
  "src/components/PayoutSetupForm.tsx",
  // FTU-0776 (fix queue Q3-43): the offer, hold, checkout and after-purchase screens.
  "src/components/declutter/DeclutterYourOffer.tsx",
  "src/components/declutter/OfferSuggestion.tsx",
  "src/components/declutter/DeclutterItemRows.tsx",
  "src/components/declutter/DeclutterBundleRow.tsx",
  "src/components/declutter/DeclutterMovingSaleNote.tsx",
  "src/components/declutter/DeclutterBundleRequests.tsx",
  "src/components/declutter/DeclutterMeetup.tsx",
  "src/components/declutter/SellerDeliveryChoice.tsx",
  "src/components/declutter/DropoffAddressField.tsx",
  "src/components/declutter/BoughtWhatNext.tsx",
  "src/components/declutter/DeclutterPaySettling.tsx",
  "src/components/declutter/DeclutterReportListing.tsx",
  "src/components/declutter/DeclutterSkeletons.tsx",
  "src/components/declutter/DeclutterGallery.tsx",
  "src/components/declutter/DeclutterGuest.tsx",
  "src/components/declutter/DeclutterItemView.tsx",
  // Fix queue 1203 Q4-56 (DEC-314): the sell chooser, the selling setup screen, its address notes and the moving sale's details.
  "src/components/declutter/DeclutterSellChooser.tsx",
  "src/components/declutter/SellerSetup.tsx",
  "src/components/declutter/AddressNeedsExactSpot.tsx",
  "src/components/declutter/SellerAddressField.tsx",
  "src/components/declutter/DeclutterMovingSaleDetails.tsx",
  // FTU-1233: the cards a seller approves a Helpr's or a manager's listings on, and the suggest-a-category link.
  "src/components/declutter/ListedForYouCard.tsx",
  "src/components/declutter/ManagerWaitingForOk.tsx",
  "src/components/SuggestCategory.tsx",
  // Fix queue 1203 Q4-56 (FTU-1233): the "How hiring a local Helpr works" sheet and the sell-for-me job's blanks;
  // DEC-314: the moving-sale banner on a seller's profile.
  "src/components/declutter/HelprListExplainSheet.tsx",
  "src/components/postjob/SellForMeBlanks.tsx",
  "src/components/declutter/MovingSaleBanner.tsx",
  // Fix queue 1203 Q4-56 (FTU-0849): the manager cards (ask a friend, Managed by, the offer, Managing, acting for the
  // seller, the sale's split), Meetup times, and the settings and Selling cards that were already worded through t().
  "src/components/declutter/ManagerPanel.tsx",
  "src/components/declutter/ManagerActForSeller.tsx",
  "src/components/declutter/ManagerSaleShare.tsx",
  "src/components/declutter/managerWords.ts",
  "src/components/declutter/MeetupTimesCard.tsx",
  "src/components/declutter/SellerDeliverySettings.tsx",
  "src/components/declutter/DeclutterTradesPrompt.tsx",
  "src/components/declutter/DeclutterPriceNudge.tsx",
  // JOB-178 (fix queue 1203 Q4-58): the Hire sheet, the Helpr's offer card, the Post a job direct-offer banner, the
  // poster's Withdraw offer confirm, the Helpr's accept-gate and you're-hired pop-ups, the ID line on a hired job card
  // and the "Offer sent" / "You're hired" sheets (jp.* in enJobPoster.ts, jh.* in enJobsHelpr.ts, pub.* in enPublic.ts).
  "src/components/ResponseDeadlineDialog.tsx",
  "src/pages/jobs/appliedJobCard/OfferedActions.tsx",
  "src/pages/post-job/DirectOfferBanner.tsx",
  "src/pages/jobs/jobPage/useWithdrawOffer.tsx",
  "src/components/AwardGateDialog.tsx",
  "src/components/payouts/HiredPayoutSetupDialog.tsx",
  "src/components/identity/IdentityPromptCard.tsx",
  "src/components/job-card/PaymentHeldDialog.tsx",
  // FTU-0689: the last English on the money screens (analytics, referrals, gift cards, the old plan's billing card,
  // the payout celebration and the payouts CSV toasts).
  "src/pages/profile/HelperAnalytics.tsx",
  "src/components/analytics/NotEnoughYet.tsx",
  "src/components/analytics/ApplicationsPanel.tsx",
  "src/components/analytics/CategoryPanel.tsx",
  "src/components/analytics/DemandPanel.tsx",
  "src/components/analytics/EarningsFeePanel.tsx",
  "src/components/profile/subscriptionTab/MembershipStillBilled.tsx",
  "src/components/wallet/PayoutCelebration.tsx",
  "src/components/profile/earningsTab/usePayoutsCsvExport.ts",
  "src/components/ReferralSection.tsx",
  "src/lib/fileExport.ts",
  "src/pages/profile/giftCards/GiftCardPreview.tsx",
  "src/pages/profile/giftCards/useGiftClaimAndReturn.ts",
  "src/pages/profile/giftCards/useResendGiftEmail.ts",
];

/** Exact literals that are not member-facing words, per file. */
// @two-way src/test/spanishScreensUseDictionary.test.ts:stale ALLOWED
const ALLOWED: Record<string, string[]> = {
  "src/components/JobConfirmation.tsx": ["JobConfirmation.handleConfirm"],
  // SHO-332/365/511: the zone a Louisiana date is read in, the source and title an error report carries (never shown),
  // and the two card sentences shopWords() turns into Spanish (their keys are in enShopWords/esShopWords).
  "src/components/shops/PublicShopExtras.tsx": ["America/Chicago"],
  "src/components/shops/ShopCustomOrderForm.tsx": [
    "Your card is held, not charged. The shop confirms your ready date within 24 hours, or before it closes that day if that's sooner. Your card is charged only then.",
    "Half is charged when the shop accepts, and the rest on the ready date to the same card.",
  ],
  "src/components/shops/ShopCustomRequestsList.tsx": ["America/Chicago", "ShopCustomRequestsList.load", "We couldn't load your custom requests."],
  "src/components/shops/ShopDigitalFiles.tsx": ["ShopDigitalFiles.list", "We couldn't load your files."],
  "src/components/shops/ShopDigitalOrder.tsx": ["America/Chicago", "ShopDigitalOrder.files"],
  // SHO-135 (12-16): the item editor's English fallbacks built from a count (wordInLang with {n}: the Spanish key has
  // the same words), and the source name an error report carries (never shown).
  "src/components/shops/ShopItemEditor.tsx": [
    "ShopItemEditor.cottageLimit",
    // (train) the publish blockers' count fallbacks moved to shopItemPublishBlockers.ts (not a converted screen).
  ],
  "src/components/shops/ShopItemStartPhotos.tsx": ["An item can have up to 12 photos. ${over} of them ${over === 1 ? \"was\" : \"were\"} left out."],
  // The quoted words inside a wordInLang English fallback (sed.po.blockedStock has its Spanish).
  "src/components/shops/ShopItemPreorderEditor.tsx": ["Turn off \\"],
  // The server's exact English held reasons, used only as lookup keys into shb.held.reason.* (REASON_KEYS), and the
  // time zone the dates are read in.
  "src/components/shops/ShopItemHeldNotice.tsx": ["America/Chicago", "Mentions alcohol (not allowed in Shops).", "Mentions CBD, THC or hemp (not allowed in Shops).", "Mentions vapes or tobacco (not allowed in Shops).", "Mentions raw or unpasteurized milk (not allowed in Shops).", "Mentions medicines or supplements (not allowed in Shops).", "Mentions live animals (not allowed in Shops).", "Mentions weapons (not allowed in Shops).", "Sounds used. Shops sell new things the maker made; used things go in Declutter.", "Sounds like a children's item (not at launch: federal safety testing).", "Sounds like a skin product (soap, lotion and balms are not at launch).", "Sounds like plants or flowers (not at launch: plant dealer permit).", "Home-kitchen food cannot contain meat or fish (needs a health permit).", "Home-canned vegetables or meat are not allowed (pickles and acidified foods are).", "Sounds like an inflatable (bounce houses need state inspection paperwork, coming later)."],
  // The time zone the clock formats in (a code, never shown).
  "src/components/declutter/DeclutterSellSteps.tsx": ["America/Chicago"],
  // The keyboard key the suggestion box submits on, not words.
  "src/components/SuggestCategory.tsx": ["Enter"],
  // JOB-178 (Q4-58): "Helpr" is the no-name word formatName hands back, compared to pick t("jp.hire.yourHelpr"), never
  // shown; the time zone the job's start is read in (Intl), not words.
  "src/components/ResponseDeadlineDialog.tsx": ["Helpr", "America/Chicago"],
  // JOB-195 (audit 12-03): the time zone the until-start window is read in (Intl), not words.
  "src/pages/post-job/DirectOfferBanner.tsx": ["America/Chicago"],
  // JOB-178 (Q4-58): the exported English the tests and the Helpr's sheet compare; the screen shows
  // wordInLang("jp.wn.heldSentence", PAYMENT_HELD_SENTENCE).
  "src/components/job-card/PaymentHeldDialog.tsx": ["The payment is held by Louisiana Helpr until the job is done."],
  // Round 2 (12-01): YES is the carrier keyword the phone texts back; it stays English in both languages (like STOP/HELP).
  "src/components/notificationPreferences/SmsAlertsCard.tsx": ["YES"],
  // Audit 11-30 High #8: the subject MoneyHelp sends the Help Center helper (so the answer is about money), never shown.
  "src/components/money/MoneyHelp.tsx": ["How does this work? (payments, payouts, fees and refunds)"],
  // The time zone the review dates are read in (Intl), not words.
  "src/components/shops/ShopReviews.tsx": ["America/Chicago"],
  // FTU-0776 (Q3-43): the meeting time's time zone (Intl), not words.
  "src/components/declutter/DeclutterMeetup.tsx": ["America/Chicago"],
  // FTU-0776 (Q3-43): CORE_GUEST is enCore's g.logIn / g.signUp English, read through wordInLang (es.ts has both);
  // q5-120 holds that line word for word, so the two words sit in a table instead of beside each call.
  "src/components/declutter/DeclutterGuest.tsx": ["Log in", "Join free"],
  // A report tag (ReportErrorScreen source), never shown.
  "src/components/shops/PublicShopView.tsx": ["PublicShopView.load"],
  // Social pages (12-03, L2): the error report's source tag when the in-app browser sheet fails to open, never shown.
  "src/components/shops/ShopSocialRow.tsx": ["ShopSocialRow.openInApp"],
  // The keyboard key name the price box listens for; never shown.
  "src/components/declutter/DeclutterBunchRow.tsx": ["Enter"],
  // Placeholder values postProblems feeds formProblem while the AI is still writing; never shown.
  "src/components/declutter/SellOneScreen.tsx": ["Being written", "Answered"],
  // The heading value the category list is keyed by (HEADING_KEY maps it to its words).
  "src/components/declutter/CategoryDrillDown.tsx": ["Hobbies and fun"],
  // UI-25: the error reports' source tags and an Error's own text, never shown (the member reads the toast beside them).
  "src/pages/profile/AutoTip.tsx": ["AutoTip.save", "AutoTip update matched no rows", "AutoTip.save", "AutoTip.pill", "AutoTip switch update matched no rows", "AutoTip.toggle", "AutoTip.release"],
  "src/pages/home/HomeDashboard.tsx": ["SmsPhonePrompt"],
  // The English / Español line's optionalLazy source tag (a report tag, never shown; land #5177 moved it out of /login's first paint).
  "src/pages/auth/Login.tsx": ["LanguageToggle"],
  "src/components/messages/ConversationList.tsx": ["Escape"],
  "src/components/messages/ConversationRow.tsx": ["Louisiana Helpr Team", "Enter", "Spacebar", "ConversationRow"],
  "src/components/messages/chatView/ChatTimeline.tsx": ["ChatTimeline"],
  // Report tags and a thrown Error the member never reads (userFacingError shows the t() fallback).
  "src/pages/auth/Signup.tsx": ["Account creation failed", "Signup.captureLead", "Signup.completeProfile", "Signup.createAccountAndFinish"],
  // A report tag (CompleteProfile's save path, moved out of CompleteProfile.tsx, Q806).
  "src/pages/auth/completeProfile/saveCompletedProfile.ts": ["CompleteProfile.legalAcceptances"],
  // Keyboard key names (e.key / getModifierState), not words.
  "src/pages/auth/signup/SignupStep1.tsx": ["CapsLock", "Enter", "Enter", "Enter", "Enter"],
  // English config names (tests and the @mutate lines read them); the member sees each tab's labelKey and
  // the gear's labelKey through t() (jobsTabsInSpanish.test.tsx renders them in Spanish).
  "src/pages/jobs/JobsSection.tsx": ["Your job tools", "Posted", "Working"],
  // Keyboard key names; the Browse tab reads tr("tabs.browse") (F260q, 11-11).
  "src/components/sections/SectionTabs.tsx": ["ArrowRight", "ArrowLeft", "Home", "End"],
  // SHO-054: the category radios' key names (KeyboardEvent.key), never shown.
  "src/components/shops/ShopCategoryQuickPick.tsx": ["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"],
  "src/components/sections/SectionSearchBar.tsx": ["Escape"],
  // itemTimesPlan's plan.usual values, compared as identifiers (never rendered by ItemPickupBlock).
  // The time zone the dates are read in (Intl), not words.
  "src/components/declutter/DeclutterFreeClaim.tsx": ["America/Chicago", "America/Chicago"],
  "src/components/declutter/FreeAskSheet.tsx": ["America/Chicago"],
  "src/components/shops/ShopOrderCard.tsx": ["America/Chicago"],
  "src/components/shops/ShopOrderHelprPickup.tsx": ["America/Chicago"],
  "src/components/shops/ShopOrderCancel.tsx": ["America/Chicago"],
  "src/components/shops/ShopHandoverActions.tsx": ["America/Chicago"],
  // SHO-192: the server's English hints, compared, never shown (the member reads tr()).
  "src/components/shops/ShopOrderSheet.tsx": ["The shop has closed for today. Pick another day."],
  "src/components/declutter/ItemPickupBlock.tsx": ["Pickup times", "Pickup and meetup times", "Meetup times", "Pickup and meetup times"],
  // Q3-34: the error report's source tag, never shown.
  // FTU-1608 / FTU-1124: "Louisiana Helpr" is the signed-out card's bar naming the site; the brand reads the same in Spanish.
  "src/components/RouteErrorBoundary.tsx": ["RouteErrorBoundary", "Louisiana Helpr"],
  "src/components/ErrorBoundary.tsx": ["ErrorBoundary"],
  "src/components/SectionBoundary.tsx": ["SectionBoundary"],
  // SHO-511: the brand name links home on a visitor's shop page; it reads the same in both languages.
  "src/components/shops/PublicShopGuestSoon.tsx": ["Louisiana Helpr"],
  // The time zone the refund date is read in (Intl), not words.
  "src/components/shops/ShopOrderRefundLine.tsx": ["America/Chicago"],
  // The pay day on Home's money tile is Louisiana's day (MOQ-01): a time zone name, not words.
  "src/pages/home/homeDashboard/HomeMoneyTiles.tsx": ["America/Chicago"],
  // SHO-511: WEEKDAYS are list keys and indexes (each day shows as t("shb.day.N")); SHOPS_OPENS_SOON_BODY is the English
  // the tests compare (the screen shows t("shb.soonBody")).
  // Q4-71 review: the error reports' source tags, never shown.
  "src/components/PayoutSetupForm.tsx": ["PayoutSetupForm.onboard", "PayoutSetupForm.completedTrack"],
  // FTU-0689: the brand name, a font stack and the error reports' source tags, never translated.
  "src/components/wallet/PayoutCelebration.tsx": ["Montserrat, system-ui, sans-serif"],
  "src/components/ReferralSection.tsx": ["Louisiana Helpr"],
  // An Error's own text for the report; the screen shows mny.fx.failed.
  "src/lib/fileExport.ts": ["Could not read the generated file."],
  "src/pages/profile/giftCards/GiftCardPreview.tsx": ["Louisiana Helpr"],
  "src/pages/profile/giftCards/useGiftClaimAndReturn.ts": ["GiftCard.claim"],
  "src/pages/profile/giftCards/useResendGiftEmail.ts": ["GiftCard.resend"],
  "src/components/shops/shopsUi.tsx": ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
    "Local shops open here soon. Until then, hire help in Jobs or buy and sell in Declutter."],
};

/**
 * FTU-1130 / FTU-1610 (fix queue Q3-34): a boot piece reads the dictionary as wordInLang("key", "English") (or its
 * alias wl), because enScreens has not loaded yet when it draws. Its English is the dictionary's own word, not written-in
 * words, ONLY when the key has its Spanish in es.ts and the English matches en.ts word for word (a `${...}` stands for
 * a {var}, and wordInLang fills a {var} the English carries itself, inLang.ts). A made-up key, a key with no Spanish, or English that drifted from the dictionary stays flagged.
 */
const EN_WORDS = en as Record<string, string>;
const ES_WORDS = es as Record<string, string>;
const sameWords = (literal: string, word: string) =>
  literal.replace(/\$?\{[^}]*\}/g, "{}") === word.replace(/\{\w+\}/g, "{}");
function blankDictionaryFallbacks(code: string): string {
  return code.replace(
    /\b(wl|wordInLang)\(\s*"([\w.]+)"\s*,\s*(?:"([^"\n]*)"|'([^'\n]*)'|`([^`\n]*)`)/g,
    (whole, fn: string, key: string, dq?: string, sq?: string, bq?: string) => {
      const literal = dq ?? sq ?? bq ?? "";
      const word = EN_WORDS[key];
      const ok = typeof word === "string" && !!ES_WORDS[key]?.trim() && sameWords(literal, word);
      return ok ? `${fn}("${key}", ""` : whole;
    },
  );
}

function findRawStrings(src: string): string[] {
  const code = blankDictionaryFallbacks(blankComments(src))
    .split("\n")
    .filter((l) => !/^\s*import\s/.test(l))
    .join("\n");
  const out: string[] = [];
  // JSX text: ">Words<" (not an arrow "=>", not a generic "Foo<Bar>").
  for (const m of code.matchAll(/(?<![=-])>\s*([^<>{}();=&|`]*[A-Za-z]{2,}[^<>{}();=&|`]*?)\s*</g)) {
    const text = m[1].trim();
    if (/^[\w.]+$/.test(text) && /^[a-z]/.test(text)) continue; // a lone identifier, e.g. a type arg
    out.push(text);
  }
  // Attribute literals people read or hear.
  for (const m of code.matchAll(/\b(aria-label|placeholder|title|alt)="([^"]*[A-Za-z][^"]*)"/g)) out.push(m[2]);
  // Capitalised sentence-like string literals.
  for (const re of [/"([A-Z][a-z][^"\n]*)"/g, /'([A-Z][a-z][^'\n]*)'/g, /`([A-Z][a-z][^`\n]*)`/g]) {
    for (const m of code.matchAll(re)) out.push(m[1]);
  }
  return out;
}

describe("converted screens take every word from the dictionary", () => {
  it("the inventory is not empty", () => {
    expect(CONVERTED.length).toBeGreaterThan(1);
  });
  for (const file of CONVERTED) {
    it(`${file} has no written-in words`, () => {
      const found = findRawStrings(readFileSync(join(ROOT, file), "utf8"));
      const allowed = ALLOWED[file] ?? [];
      expect(found.filter((s) => !allowed.includes(s)), file).toEqual([]);
      // Two-way: an allowance no longer needed must be removed.
      expect(allowed.filter((s) => !found.includes(s)), `${file} stale ALLOWED`).toEqual([]);
    });
    it(`${file} reads the dictionary`, () => {
      expect(readFileSync(join(ROOT, file), "utf8")).toMatch(/\bt\(\s*["'`]|useLanguage\(|\b(?:wl|wordInLang)\(\s*"[\w.]+"/);
    });
  }
  it("every Shops screen is converted, or holds no words of its own (SHO-332, SHO-365, SHO-511)", () => {
    const files = ["src/components/shops", "src/pages/shops"].flatMap((d) =>
      readdirSync(join(ROOT, d)).filter((f) => f.endsWith(".tsx") && !f.includes(".test.")).map((f) => `${d}/${f}`));
    const wordless = files.filter((f) => !CONVERTED.includes(f));
    expect(files.length).toBeGreaterThan(60);
    for (const f of wordless) expect(findRawStrings(readFileSync(join(ROOT, f), "utf8")), f).toEqual([]);
  });
  it("ALLOWED names only converted files", () => {
    expect(Object.keys(ALLOWED).filter((f) => !CONVERTED.includes(f))).toEqual([]);
  });
});

describe("the detector itself", () => {
  it("catches each kind of written-in words and passes t() calls", () => {
    expect(findRawStrings(`<p>Add your password</p>`)).toEqual(["Add your password"]);
    expect(findRawStrings(`<b aria-label="Show password" />`)).toContain("Show password");
    expect(findRawStrings(`toast.error("That code didn't match.")`)).toEqual(["That code didn't match."]);
    expect(findRawStrings(`<p>{t("login.passwordMissing")}</p>`)).toEqual([]);
    expect(findRawStrings(`const f = (e) => set(a);\nconst x: Array<Foo> = [];`)).toEqual([]);
  });
  it("passes wordInLang only for a real key with its Spanish and the dictionary's exact English (Q3-34)", () => {
    expect(findRawStrings(`<b>{wordInLang("crash.tryAgain", "Try again")}</b>`)).toEqual([]);
    expect(findRawStrings(`<b>{wl("crash.tryAgain", "Try again")}</b>`)).toEqual([]);
    expect(findRawStrings(`<b>{wordInLang("sys.sect.couldntLoad", \`Couldn’t load \${label}.\`, { label })}</b>`)).toEqual([]);
    // English that drifted from the dictionary, or a key that does not exist, is still written-in words.
    expect(findRawStrings(`<b>{wordInLang("crash.tryAgain", "Try it again")}</b>`)).toEqual(["Try it again"]);
    expect(findRawStrings(`<b>{wordInLang("crash.noSuchKey", "Try again")}</b>`)).toEqual(["Try again"]);
  });
});

describe("the landing hero: English locked, Spanish present", () => {
  it("en.ts keeps the locked hero words exactly", () => {
    expect(`${en["hero.titleLead"]} ${en["hero.titleAccent"]}`).toBe("Louisiana’s local partner.");
    expect(en["hero.subhead"]).toBe("Hire help, find work, or buy and sell. One account, real neighbors.");
  });
  it("es.ts carries a Spanish hero (not the English left in place)", () => {
    for (const k of ["hero.titleLead", "hero.titleAccent", "hero.subhead"] as const) {
      expect(es[k].trim(), k).not.toBe("");
      expect(es[k], k).not.toBe(en[k]);
    }
  });
});

describe("the main nav (rail + phone dock) shows its words in the member's language", () => {
  it("every nav destination has a dictionary key", () => {
    const items = [...leftItems, ...rightItems, exploreItem, youItem, ...sectionItems, ...SECTIONS];
    expect(items.length).toBeGreaterThan(8);
    expect(items.filter((i) => !navKey(i.path, i.label)).map((i) => i.path)).toEqual([]);
  });
  it("the dock and rail render the translated word, not the config label", () => {
    const dock = blankComments(readFileSync(join(ROOT, "src/components/MobileNav.tsx"), "utf8"));
    const rail = blankComments(readFileSync(join(ROOT, "src/components/DesktopSidebarNav.tsx"), "utf8"));
    // The dock is icons only since 2026-11-06: the translated word is each tab's name (its aria-label).
    expect(dock.match(/<TabButton[\s\S]*?<\/TabButton>/)?.[0] ?? "").toMatch(/ariaLabel=\{[^\n]*\bshown\b/);
    expect(dock).toMatch(/const shown = shownKey \? tr\(shownKey\) : label;/);
    expect(rail).toMatch(/const shown = shownKey \? tr\(shownKey\) : label;/);
    expect(rail).toMatch(/style=\{\{ fontWeight: active \? 700 : 500 \}\}\s*>\s*\{shown\}/);
    expect(rail).toContain('{tr("nav.create")}');
  });
});
