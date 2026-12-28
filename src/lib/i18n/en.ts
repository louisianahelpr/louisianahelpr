/**
 * The app's words, English. THE SOURCE: every key here must exist in es.ts
 * (typed Record<MsgKey, string>, so a missing key fails typecheck; the
 * dictionary test checks the reverse, empties and {vars}).
 *
 * Keys are "<screen>.<thing>". {name} is filled by t(key, { name }).
 * Money and legal meaning must match exactly across languages.
 */
import { enCore } from "./enCore";
import { enScreens } from "./enScreens";
import { enPostJob } from "./enPostJob";
import { enJobs } from "./enJobs";
import { enJobCard } from "./enJobCard";
import { enSettings } from "./enSettings";
import { enAccount } from "./enAccount";
import { enPublic } from "./enPublic";
import { enLanding } from "./enLanding";
import { enNotifications } from "./enNotifications";
import { enDeclutter } from "./enDeclutter";
import { enSections } from "./enSections";
import { enSignupWhy } from "./enSignupWhy";
import { enZipWords } from "./enZipWords";
import { enCheckoutLang } from "./enCheckoutLang";
import { enDeclBrowse } from "./enDeclBrowse";
import { enHome } from "./enHome";
import { enNewMember } from "./enNewMember";
import { enMessages } from "./enMessages";
import { enChatParts } from "./enChatParts";
import { enNotifPrefs } from "./enNotifPrefs";
import { enOffer } from "./enOffer";
import { enFree } from "./enFree";
import { enQuestions } from "./enQuestions";
import { enDeclPanels, enRefundedInFull } from "./enDeclPanels";
import { enSellSummary } from "./enSellSummary";
import { enSellForm } from "./enSellForm";
import { enOfferTrade } from "./enOfferTrade";
import { enReport } from "./enReport";
import { enFreeAsk } from "./enFreeAsk";
import { enMoneyTiles } from "./enMoneyTiles";
import { enChatEvents } from "./enChatEvents";
import { enDeclOffers } from "./enDeclOffers";
import { enOfferCards } from "./enOfferCards";
import { enDeclSell } from "./enDeclSell";
import { enDeliverId } from "./enDeliverId";
import { enDeliverFee } from "./enDeliverFee";
import { enDeclPayout } from "./enDeclPayout";
import { enDeclBuy } from "./enDeclBuy";
import { enDeclTop5 } from "./enDeclTop5";
import { enDeclShip } from "./enDeclShip";
import { enDeclTableErrors } from "./enDeclTableErrors";
import { enTodos } from "./enTodos";
import { enListingParts } from "./enListingParts";
import { enTracker } from "./enTracker";
import { enPorchPlaces } from "./enPorchPlaces";
import { enSellingNow } from "./enSellingNow";
import { enYourPage } from "./enYourPage";
import { enHomeMore } from "./enHomeMore";
import { enSuggest } from "./enSuggest";
import { enEditJob } from "./enEditJob";
import { enPostJobSubmit } from "./enPostJobSubmit";
import { enPostJobMore } from "./enPostJobMore";
import { enQuotePages } from "./enQuotePages";
import { enItemPage } from "./enItemPage";
import { enJobCats } from "./enJobCats";
import { enGuest } from "./enGuest";
import { enJobSteps } from "./enJobSteps";
import { enNextStep } from "./enNextStep";
import { enJobLines } from "./enJobLines";
import { enCardLines } from "./enCardLines";
import { enDeclErrors } from "./enDeclErrors";
import { enSellerDeliveryErrors } from "./enSellerDeliveryErrors";
import { enAiDraft } from "./enAiDraft";
import { enListForSeller } from "./enListForSeller";
import { enJobsHelpr } from "./enJobsHelpr";
import { enCreateSheets } from "./enCreateSheets";
import { enSearch } from "./enSearch";
import { enDeclTodos } from "./enDeclTodos";
import { enDeclRefund } from "./enDeclRefund";
import { enJobPoster } from "./enJobPoster";
import { enShopOrders } from "./enShopOrders";
import { enShopWords } from "./enShopWords";
import { enShopsBrowse } from "./enShopsBrowse";
import { enShopEdit } from "./enShopEdit";
import { enVerify } from "./enVerify";
import { enPushAsk } from "./enPushAsk";
import { enFrontDoor } from "./enFrontDoor";
import { enMoneyPages } from "./enMoneyPages";
import { enIdentity } from "./enIdentity";
import { enJobsSettings } from "./enJobsSettings";
import { enJobsTools } from "./enJobsTools";
import { enJobWorking } from "./enJobWorking";
import { enPermission } from "./enPermission";
import { enReferral } from "./enReferral";
import { enRentalsGate } from "./enRentalsGate";
import { enDeclDeliver } from "./enDeclDeliver";
import { enDeclReview } from "./enDeclReview";
import { enBoughtWhatNext } from "./enBoughtWhatNext";
import { enDeclVd2 } from "./enDeclVd2";
import { enDeclBrowseHow } from "./enDeclBrowseHow";
import { enHomes } from "./enHomes";
import { enHomesTables } from "./enHomesTables";

/** Named, because the spelled-out type of every word at once is longer than TypeScript will write down (TS7056, 2026-12-28). */
type EnWords = typeof enCore & typeof enScreens & typeof enPostJob & typeof enJobs & typeof enJobCard & typeof enPublic & typeof enLanding & typeof enNotifications & typeof enDeclutter & typeof enHome & typeof enNewMember & typeof enSettings & typeof enMessages & typeof enOffer & typeof enFree & typeof enQuestions & typeof enDeclPanels & typeof enSections & typeof enDeclBrowse & typeof enSellSummary & typeof enOfferTrade & typeof enFreeAsk & typeof enMoneyTiles & typeof enChatEvents & typeof enSellForm & typeof enDeclOffers & typeof enOfferCards & typeof enTodos & typeof enListingParts & typeof enTracker & typeof enPorchPlaces & typeof enSellingNow & typeof enYourPage & typeof enHomeMore & typeof enJobSteps & typeof enNextStep & typeof enJobLines & typeof enCardLines & typeof enDeclErrors & typeof enSellerDeliveryErrors & typeof enAiDraft & typeof enListForSeller & typeof enJobsHelpr & typeof enSuggest & typeof enEditJob & typeof enPostJobSubmit & typeof enItemPage & typeof enJobCats & typeof enGuest & typeof enReport & typeof enCreateSheets & typeof enSearch & typeof enDeclTodos & typeof enJobPoster & typeof enShopOrders & typeof enShopsBrowse & typeof enChatParts & typeof enNotifPrefs & typeof enAccount & typeof enDeclSell & typeof enDeliverId & typeof enDeliverFee & typeof enDeclPayout & typeof enDeclBuy & typeof enDeclTop5 & typeof enDeclShip & typeof enDeclTableErrors & typeof enVerify & typeof enPushAsk & typeof enFrontDoor & typeof enMoneyPages & typeof enIdentity & typeof enJobsSettings & typeof enJobsTools & typeof enJobWorking & typeof enRentalsGate & typeof enPermission & typeof enReferral & typeof enShopWords & typeof enShopEdit & typeof enDeclRefund & typeof enRefundedInFull & typeof enDeclDeliver & typeof enDeclReview & typeof enBoughtWhatNext & typeof enSignupWhy & typeof enZipWords & typeof enCheckoutLang & typeof enDeclVd2 & typeof enDeclBrowseHow & typeof enPostJobMore & typeof enQuotePages & typeof enHomes & typeof enHomesTables;

/** The whole dictionary (boot words + screen words). Tests and es.ts's type read it; app code calls t(). */
export const en: EnWords = { ...enCore, ...enScreens, ...enPostJob, ...enJobs, ...enJobCard, ...enPublic, ...enLanding, ...enNotifications, ...enDeclutter, ...enHome, ...enNewMember, ...enSettings, ...enMessages, ...enOffer, ...enFree, ...enQuestions, ...enDeclPanels, ...enSections, ...enDeclBrowse, ...enSellSummary, ...enOfferTrade, ...enFreeAsk, ...enMoneyTiles, ...enChatEvents, ...enSellForm, ...enDeclOffers, ...enOfferCards, ...enTodos, ...enListingParts, ...enTracker, ...enPorchPlaces, ...enSellingNow, ...enYourPage, ...enHomeMore, ...enJobSteps, ...enNextStep, ...enJobLines, ...enCardLines, ...enDeclErrors, ...enSellerDeliveryErrors, ...enAiDraft, ...enListForSeller, ...enJobsHelpr, ...enSuggest, ...enEditJob, ...enPostJobSubmit, ...enItemPage, ...enJobCats, ...enGuest, ...enReport, ...enCreateSheets, ...enSearch, ...enDeclTodos, ...enJobPoster, ...enShopOrders, ...enShopsBrowse, ...enChatParts, ...enNotifPrefs, ...enAccount, ...enDeclSell, ...enDeliverId, ...enDeliverFee, ...enDeclPayout, ...enDeclBuy, ...enDeclTop5, ...enDeclShip, ...enDeclTableErrors, ...enVerify, ...enPushAsk, ...enFrontDoor, ...enMoneyPages, ...enIdentity, ...enJobsSettings, ...enJobsTools, ...enJobWorking, ...enRentalsGate, ...enPermission, ...enReferral, ...enShopWords, ...enShopEdit, ...enDeclRefund, ...enRefundedInFull, ...enDeclDeliver, ...enDeclReview, ...enBoughtWhatNext, ...enSignupWhy, ...enZipWords, ...enCheckoutLang, ...enDeclVd2, ...enDeclBrowseHow, ...enPostJobMore, ...enQuotePages, ...enHomes, ...enHomesTables } as const;

export type MsgKey = keyof typeof en;
