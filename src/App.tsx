import { lazy, Suspense, forwardRef, type ReactElement } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { RoutedBoundary } from "@/components/RoutedBoundary";
import { lazyWithPreload } from "@/lib/lazyWithPreload";
// Q1816: every lazy piece mounted beside the routes (outside RoutedBoundary) fails quietly; guard chromeLaziesFailQuietly.
import { optionalLazy } from "@/lib/optionalLazy";
import { whenPageSettled } from "@/lib/pageSettled";
import { loadAnimatedPageTransition, RoutePageTransition } from "@/components/RoutePageTransition";
import { HomeShellLeaves } from "@/components/landing/HomeShellLeaves";

import QueryCacheHydrator from "@/components/QueryCacheHydrator";
import DeferredToasters from "@/components/DeferredToasters";
// Shared singleton so the SIGNED_OUT handler in main.tsx can wipe the same cache the provider wraps (src/lib/queryClient.ts).
import { queryClient } from "@/lib/queryClient";

import ErrorBoundary from "@/components/ErrorBoundary";
import { QuietBoundary } from "@/components/QuietBoundary"; // FTU-1605: one piece of chrome crashes alone, draws nothing
import RouteErrorBoundary from "@/components/RouteErrorBoundary";
import RouteSuspenseFallback, { RedirectWait, RouteWaitMark } from "@/components/RouteSuspenseFallback";
import { wordInLang } from "@/lib/i18n/inLang";
import { COLD_GUIDE_PAGE, COLD_HUB_PAGE, COLD_PROFILE_PAGE, preloadColdPatternPage, preloadColdRoute } from "@/boot/coldPatternPages";
// Per-route Suspense fallbacks, on demand (Q178): src/lib/skeletonOnDemand.tsx.
import { skeletonOnDemand } from "@/lib/skeletonOnDemand";
const GuestBrowseSkeleton = skeletonOnDemand(() => import("@/components/GuestBrowseSkeleton"));
const DashboardRouteSkeleton = skeletonOnDemand(() => import("@/components/DashboardRouteSkeleton"));
const JobsSectionSkeleton = skeletonOnDemand(() => import("@/components/JobsSectionSkeleton"));
const ProfileRouteSkeleton = skeletonOnDemand(() => import("@/components/ProfileRouteSkeleton"));
const LoginRouteSkeleton = skeletonOnDemand(() => import("@/components/LoginRouteSkeleton"));
const MessagesRouteSkeleton = skeletonOnDemand(() => import("@/components/MessagesRouteSkeleton"));
const DeclutterRouteSkeleton = skeletonOnDemand(() => import("@/components/DeclutterRouteSkeleton"));
// Static on purpose (Q1107): a lazy banner must be fetched to say the network is down. lucide and supabase are in
// main's graph anyway (2026-10-05 build). Guard: src/test/offlineSurfacesAreStatic.test.ts.
import OfflineBanner from "@/components/OfflineBanner";
import { OfflineBannerLayoutProvider } from "@/lib/offlineBannerLayout";
import NativeLaunchRouter from "@/components/NativeLaunchRouter";
import RouteMemory from "@/components/RouteMemory";
import StaleClientWatch from "@/components/StaleClientWatch";
// Tiny + Supabase-free by design (a synchronous localStorage probe plus a lazy boundary) so it can be imported eagerly
// here without putting the auth check — and therefore Supabase — on the landing page's LCP path.
import MarketingRedirect from "@/components/MarketingRedirect";
import { AppLockGate } from "@/components/AppLockGate";
import { ForceUpdateGate } from "@/components/ForceUpdateGate";
import { SessionManager } from "@/components/SessionManager";
import { SignedInChrome, SignedInOnly } from "@/components/SignedInChrome";
import { WebDesktopOnly } from "@/components/WebDesktopOnly";
import { TwoStepGate } from "@/components/TwoStepGate";
import { DesktopTopBarPending } from "@/components/header/DesktopTopBarFrame";

// The route wrapper (the iPhone edge swipe-back, never suspending its page) lives in
// src/components/RoutePageTransition.tsx; its gesture chunk loads once the page has settled, here.
whenPageSettled(() => {
  // B53: index.html holds the landing hero's Bodoni preloads back off "/" (no other first screen draws Bodoni, and
  // they took Home's bandwidth); warm the two faces now, so a later Bodoni heading finds them cached. Through the font
  // loader, not by switching the preload links on: a preload no page draws made Chrome warn twice on every screen
  // (all 406 console findings of ui-sweep #4733, 12-23).
  for (const face of ['400 1em "Bodoni Moda"', 'italic 700 1em "Bodoni Moda"']) {
    void document.fonts?.load(face).catch(() => {
      /* offline: the heading's own @font-face fetch tries again */
    });
  }
  void loadAnimatedPageTransition().catch(() => {
    /* the swipe-back is a convenience: without it pages still render, and the back button still works */
  });
});
const PageTransition = RoutePageTransition;
// Q2705 (11-09): Vercel Analytics + Speed Insights only inject Vercel's async script; off every page's boot (see the module).
const VercelInsights = optionalLazy(() => import("@/components/VercelInsights"), "VercelInsights");
const ScrollToTop = optionalLazy(() => import("@/components/ScrollToTop"), "ScrollToTop");
const MobileNav = optionalLazy(() => import("./components/MobileNav"), "MobileNav");
const DesktopSidebarNav = optionalLazy(() => import("./components/DesktopSidebarNav"), "DesktopSidebarNav");
const DesktopTopNav = optionalLazy(() => import("./components/DesktopTopNav"), "DesktopTopNav");
// Q2440: "Online for deliveries" chip above the dock while a Helpr is online (phone web and the app).
const DeliveryOnlinePill = optionalLazy(() => import("./components/declutter/DeliveryOnlinePill").then((m) => ({ default: () => <m.DeliveryOnlinePill placement="dock" /> })), "DeliveryOnlinePill");
// Badge = To-do (owner, 2026-10-20): publishes Home's to-do count for the navs.
const NeedsYouMount = optionalLazy(() => import("./components/NeedsYouMount"), "NeedsYouMount");
// JOB-259: a Helpr on the way keeps sharing their location on every page.
const EnRouteWatchMount = optionalLazy(() => import("./components/EnRouteWatchMount"), "EnRouteWatchMount");
import { SidePanelProvider } from "./components/sidePanelOpen";
import { LucideProvider } from "lucide-react";
import { ICON_STROKE_PX } from "@/lib/iconWeight";
import { SkipToContent } from "@/components/SkipToContent";
import { startsAdminPage } from "@/lib/adminDevice";
// /quotes is retired (owner 2026-10-19): old hub links redirect to Posts, Jobs or My Jobs (src/lib/quotes/homes.ts).
// A thin host: the dialog's chunk loads on the first ask or once the page settles (B86).
const PermissionRationaleMount = optionalLazy(() => import("@/components/PermissionRationaleMount").then((m) => ({ default: m.PermissionRationaleMount })), "PermissionRationaleMount");
// Terms re-consent and the one Stripe Identity sheet (owner 2026-10-21): small always-mounted parts that fetch their
// dialog only when it has to show (src/components/TermsReconsentMount.tsx, identity/IdentityCheckMount.tsx).
const TermsReconsentMount = optionalLazy(() => import("@/components/TermsReconsentMount").then((m) => ({ default: m.TermsReconsentMount })), "TermsReconsentMount");
const IdentityCheckMount = optionalLazy(() => import("@/components/identity/IdentityCheckMount").then((m) => ({ default: m.IdentityCheckMount })), "IdentityCheckMount", () => { (window as Window & { __lhIdentitySheetUnavailable?: boolean }).__lhIdentitySheetUnavailable = true; window.dispatchEvent(new Event("lh:identity-sheet-unavailable")); });

// Lazy load all pages, the landing page included.
const Index = lazyWithPreload(() => import("./pages/info/Index"));
const Login = lazyWithPreload(() => import("./pages/auth/Login"));
const Signup = lazyWithPreload(() => import("./pages/auth/Signup"));
const SignupPending = lazyWithPreload(() => import("./pages/auth/SignupPending"));
const CompleteProfile = lazyWithPreload(() => import("./pages/auth/CompleteProfile"));
const AccountBanned = lazyWithPreload(() => import("./pages/auth/AccountBanned"));
const ForgotPassword = lazyWithPreload(() => import("./pages/auth/ForgotPassword"));
const ResetPassword = lazyWithPreload(() => import("./pages/auth/ResetPassword"));
const Unsubscribe = lazyWithPreload(() => import("./pages/auth/Unsubscribe"));
// HOME (owner final decisions, 2026-10-19): the app opens on the dashboard for every section; the job feed moved to Jobs > Browse.
const HomeDashboard = lazyWithPreload(() => import("./pages/home/HomeDashboard"));
const Profile = lazyWithPreload(() => import("./pages/profile/Profile"));
// Lazy: it reads useAuthReady, which pulls the Supabase client.
const PostJob = lazyWithPreload(() => import("./pages/post-job/PostJob"));
const PaymentSuccess = lazyWithPreload(() => import("./pages/post-job/PaymentSuccess"));
const UserProfile = lazyWithPreload(() => import("./pages/user/UserProfile"));
const Admin = lazyWithPreload(() => import("./pages/admin/Admin"));
// Q2585: every Declutter order stage, made-up data, admin only. Its own chunk: nothing in boot or Home.
const AdminDeclutterPreview = lazy(() => import("./pages/admin/preview/DeclutterPreviewPage"));
// The job page at every stage, made-up data, admin only (owner 2026-11-01). Its own chunk: nothing in boot or Home.
const AdminJobPreview = lazy(() => import("./pages/admin/preview/JobPreviewPage"));
const AdminMessagesPreview = lazy(() => import("./pages/admin/preview/MessagesPreviewPage"));
const AdminOnboardingPreview = lazy(() => import("./pages/admin/preview/OnboardingPreviewPage"));
// 25 Days of Louisiana Giveaways (owner 2026-11-09): dark until the sponsor_25days switch is on (off renders Not found).
const AdminSponsorsPage = lazyWithPreload(() => import("./pages/admin/sponsors/AdminSponsorsPage"));
const SponsorPage = lazyWithPreload(() => import("./pages/sponsor/SponsorPage"));
const PostsPage = lazyWithPreload(() => import("./pages/posts/PostsPage"));
// A redirect (to the last or first open section): no screen of its own.
const ExploreRedirect = lazyWithPreload(() => import("./pages/explore/Explore"));
// Jobs & Posts (owner, 2026-10-19): Browse | Posted | Working; /posts redirects to ?tab=posted.
const JobsPage = lazyWithPreload(() => import("./pages/jobs/JobsSection"));
const SearchPage = lazyWithPreload(() => import("./pages/search/SearchPage"));
const FindHelprs = lazyWithPreload(() => import("./pages/helprs/FindHelprs"));
const Messages = lazyWithPreload(() => import("./pages/messages/Messages"));
// Declutter (docs/specs/declutter-*.md): each page is the 404 unless its hidden switch is on (DeclutterGate).
const DeclutterPage = lazyWithPreload(() => import("./pages/declutter/DeclutterPage"));
const DeclutterItemPage = lazyWithPreload(() => import("./pages/declutter/DeclutterItemPage"));
// BUY-16: guests read a shared listing; members go through ProtectedRoute as before.
const DeclutterGuestOrMember = lazy(() => import("./components/declutter/DeclutterGuestRoute"));
// SHO-001 (owner 12-03 #2 C): a signed-out visitor on /shops gets a friendly sign-up page, never the login wall.
const ShopsGuestOrMember = lazyWithPreload(() => import("./components/shops/ShopsGuestRoute"));
const DeclutterSellPage = lazyWithPreload(() => import("./pages/declutter/DeclutterSellPage"));
const DeclutterMovePage = lazyWithPreload(() => import("./pages/declutter/DeclutterMovePage"));
const DeclutterSettingsPage = lazyWithPreload(() => import("./pages/declutter/DeclutterSettingsPage"));
// VD2 item 5 (owner 12-12): the short "How Declutter works" page Browse's "How it works" link opens; guests too.
const DeclutterHowItWorks = lazyWithPreload(() => import("./pages/declutter/DeclutterHowItWorks"));
// Quotes on jobs (owner Q1-Q8): each page renders the 404 unless the hidden 'quotes' switch is on for the member (QuotesGate).
const QuoteRequestPage = lazyWithPreload(() => import("./pages/quotes/QuoteRequestPage"));
// Board 181: the Helpr's "X tipped you" moment (the tip notification opens it).
const TipMoment = lazyWithPreload(() => import("./pages/tips/TipMoment"));
// The retired /quotes hub: a route like every other, loaded on demand (it resolves a quote notice's side at open time).
const QuotesHubRedirect = lazyWithPreload(() => import("./components/quotes/QuotesHubRedirect"));
const SendQuotePage = lazyWithPreload(() => import("./pages/quotes/SendQuotePage"));
// Shops (docs/specs/local-shops-prep.md): each page shows "Opens soon" unless the hidden 'shops' switch is on for the member (ShopsGate, Q2005).
const ShopsPage = lazyWithPreload(() => import("./pages/shops/ShopsPage"));
const ShopPage = lazyWithPreload(() => import("./pages/shops/ShopPage"));
const BookHelprPage = lazyWithPreload(() => import("./pages/book/BookHelprPage"));
const PublicProfilePage = lazyWithPreload(() => import("./pages/u/PublicProfilePage"));
// H5 (audit 11-05): old /user and /book links forward to /u/<handle> (src/components/profile/PublicProfileForward.tsx).
const UserProfileRoute = lazy(() => import("./components/profile/PublicProfileForward").then((m) => ({ default: m.UserProfileRoute })));
const BookHelprRoute = lazy(() => import("./components/profile/PublicProfileForward").then((m) => ({ default: m.BookHelprRoute })));
const ShopEditPage = lazyWithPreload(() => import("./pages/shops/ShopEditPage"));
// Rentals S1 (docs/specs/landlord-hub-prep.md): the 404 unless the hidden 'rentals' switch is on for the member (RentalsGate).
const RentalsPage = lazyWithPreload(() => import("./pages/rentals/RentalsPage"));
const RentalsGuestGate = lazy(() => import("./components/rentals/RentalsGuestGate"));
const RentalsInvitePage = lazyWithPreload(() => import("./pages/rentals/RentalsInvitePage"));
const MaintenanceRequestPage = lazyWithPreload(() => import("./pages/rentals/MaintenanceRequestPage"));
const ListingPage = lazyWithPreload(() => import("./pages/rentals/ListingPage"));
const ListingEditPage = lazyWithPreload(() => import("./pages/rentals/ListingEditPage"));
const ShopOrdersPage = lazyWithPreload(() => import("./pages/shops/ShopOrdersPage"));
const ShopDashboardPage = lazyWithPreload(() => import("./pages/shops/ShopDashboardPage"));

const Legal = lazyWithPreload(() => import("./pages/info/Legal"));
const NotFound = lazyWithPreload(() => import("./pages/info/NotFound"));
const JobDetail = lazyWithPreload(() => import("./pages/jobs/JobDetail"));
const JobsSettings = lazyWithPreload(() => import("./pages/jobs/JobsSettings"));
const DashboardGuest = lazyWithPreload(() => import("./pages/home/DashboardGuest"));

// The seven pages that used to be lazy-imported here are now Profile tabs, lazy-imported by ProfileTabPanels instead:
// PetProfiles, WorkRecord, HomeHistory, HelprWrapped, StrSettings, HelperAnalytics, AutoTip.
const HelpCenter = lazyWithPreload(() => import("./pages/info/HelpCenter"));
const HireTownPage = lazyWithPreload(() => import("./pages/info/HireTownPage"));
const SmsOptIn = lazyWithPreload(() => import("./pages/info/SmsOptIn"));
// F255 (audit 11-10, owner 2026-11-11): /fees, /safety (and 11-16 /gift-guides), lazy; critical path unchanged.
const Fees = lazyWithPreload(() => import("./pages/info/Fees"));
const Safety = lazyWithPreload(() => import("./pages/info/Safety"));
const GiftGuides = lazyWithPreload(() => import("./pages/info/GiftGuides"));
// Louisiana Holiday Hub (owner-approved 2026-11-20): four public pages, each its own chunk (the lights and events data
// ship only in their own page's chunk). src/content/holidayHub/holidayHub.mjs.
const HolidayHub = lazyWithPreload(() => import("./pages/info/holidays/HolidayHub"));
const HolidayLegacyRedirect = lazyWithPreload(() => import("./pages/info/holidays/HolidayLegacyRedirect"));
const HolidayHire = lazyWithPreload(() => import("./pages/info/holidays/HolidayHire"));
const SecretSanta = lazyWithPreload(() => import("./pages/info/giftGuides/fun/SecretSanta"));
const SecretSantaReveal = lazyWithPreload(() => import("./pages/info/giftGuides/fun/SecretSantaReveal"));
const SwipeGifts = lazyWithPreload(() => import("./pages/info/giftGuides/fun/SwipeGifts"));
const GiftPlanner = lazyWithPreload(() => import("./pages/info/giftGuides/fun/GiftPlanner"));
const Printables = lazyWithPreload(() => import("./pages/info/giftGuides/printables/Printables"));
const LegalFullText = lazyWithPreload(() => import("./pages/info/LegalFullText"));
const Support = lazyWithPreload(() => import("./pages/info/Support"));
const ProtectedRoute = lazyWithPreload(() => import("./components/ProtectedRoute")); // a cold /helprs takes it at once
// A cold load's own page starts its import as this file runs, so it draws as itself, not the blank fallback (boot/coldPatternPages.ts).
const COLD_ROUTE_PAGES: Record<string, { preload: () => void }> = {
  "/jobs": JobsPage,
  "/fees": Fees,
  "/safety": Safety,
  "/support": Support,
  "/helprs": { preload: () => (ProtectedRoute.preload(), FindHelprs.preload()) },
  "/search": { preload: () => (ProtectedRoute.preload(), SearchPage.preload()) },
  // UI-01 / UI-06 (audit 12-25): white for 1 to 4 s on a slow phone, each waiting for App.tsx to render its route.
  "/help": HelpCenter,
  "/25days": SponsorPage,
  "/sponsor": SponsorPage,
  "/shops": ShopsGuestOrMember,
  "/post-job": { preload: () => (ProtectedRoute.preload(), PostJob.preload()) },
};
preloadColdRoute(COLD_ROUTE_PAGES, NotFound);
preloadColdPatternPage([[COLD_GUIDE_PAGE, GiftGuides], [COLD_HUB_PAGE, HolidayHub], [COLD_PROFILE_PAGE, PublicProfilePage]]);

// Lazy load less-critical global components and the route wrappers.
const StrikeBanner = optionalLazy(() => import("./components/StrikeBanner"), "StrikeBanner");
// B90: Admin's page chunk starts WITH its gate, not a round later, on a device an admin has used (AdminRoute still
// decides). FTU-1141 (audit 12-25): any member who opened /admin, or a preview, downloaded the console before being turned
// away; now only /admin itself starts it, and only there (src/lib/adminDevice.ts).
const AdminRoute = lazy(() => (startsAdminPage(window.location.pathname) && Admin.preload(), import("./components/AdminRoute")));

/**
 * The landing page's load fallback: the plain page background and nothing else (owner, 2026-09-23: no H loader and no
 * dashboard-shaped skeleton before the landing page; a guest saw the generic route skeleton, then the landing page,
 * which read as a jump). Same ground as the #boot-loader shell in index.html, so boot -> chunk load -> landing paints
 * as one surface. On a slow phone, only the slim loading bar joins it after 600 ms (UI-01, audit 12-25), never the H.
 */
const LandingPlainFallback = () => <div className="min-h-screen bg-premium-page" aria-busy="true"><RouteWaitMark bare /></div>;

// Each route's lazy content in its own <Suspense>, so a route change never blanks the shell; it sits inside
// RouteErrorBoundary, so a failed chunk fetch shows the route-error UI instead of suspending forever.
const routeEl = (node: ReactElement, fallback: ReactElement = <RouteSuspenseFallback />) => (
  <Suspense fallback={fallback}>{node}</Suspense>
);

const AnimatedRoutes = forwardRef<HTMLDivElement>((_props, _ref) => {
  const location = useLocation();
  return (
    <Routes location={location}>
      {/* SIGNED-IN VISITORS SKIP THE MARKETING SITE (owner: once signed in, no references back to landing), so "/"
          bounces an authenticated visitor to /home. <MarketingRedirect> wraps OUTSIDE routeEl() on purpose: it renders
          `children` only for a guest, so a signed-in visitor never starts the Index chunk, and a guest's download starts
          on the same tick as before. Every other public route is deliberately NOT wrapped (see MarketingRedirect).
          fallback={<DashboardRouteSkeleton />}: the default blank fallback gave a token-holding visitor three
          different-shaped loading surfaces before the page (owner 2026-09-19 / 09-22: "go straight to the webpage");
          the skeleton is the shape of where they are GOING. Guests are untouched (hasPersistedAuthToken() is false).
          Full measurements: docs/archive/OPEN-history-2026-09.md. */}
      <Route path="/" element={<RouteErrorBoundary><MarketingRedirect fallback={<DashboardRouteSkeleton />}>{routeEl(<PageTransition><Index /></PageTransition>, <LandingPlainFallback />)}</MarketingRedirect></RouteErrorBoundary>} />
      <Route path="/login" element={<RouteErrorBoundary>{routeEl(<PageTransition><Login /></PageTransition>, <LoginRouteSkeleton />)}</RouteErrorBoundary>} />
      <Route path="/signup" element={<RouteErrorBoundary>{routeEl(<PageTransition><Signup /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/signup-pending" element={<RouteErrorBoundary>{routeEl(<PageTransition><SignupPending /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/complete-profile" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><CompleteProfile /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/account-banned" element={<RouteErrorBoundary>{routeEl(<PageTransition><AccountBanned /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/forgot-password" element={<RouteErrorBoundary>{routeEl(<PageTransition><ForgotPassword /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/reset-password" element={<RouteErrorBoundary>{routeEl(<PageTransition><ResetPassword /></PageTransition>)}</RouteErrorBoundary>} />
      {/* Q1655: public on purpose. An email's unsubscribe link lands here signed
          out; the signed link (e/sig/list) is the only credential. */}
      <Route path="/unsubscribe" element={<RouteErrorBoundary>{routeEl(<PageTransition><Unsubscribe /></PageTransition>)}</RouteErrorBoundary>} />
      {/* No approval review (Q193): every protected route is mounted the same
          way, with no per-route gate props (Q205a). Verification still gates
          the moments that require it (accept, payout) inside the components.
          Banned users are redirected, and an unverified EMAIL is redirected to
          /signup-pending on every protected route (Q180, Q193) — see ProtectedRoute. */}
      <Route path="/home" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute fallback={<DashboardRouteSkeleton />}><HomeDashboard /></ProtectedRoute>, <DashboardRouteSkeleton />)}</RouteErrorBoundary>} />
      <Route path="/profile" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute fallback={<ProfileRouteSkeleton />}><Profile /></ProtectedRoute>, <ProfileRouteSkeleton />)}</RouteErrorBoundary>} />
      <Route path="/post-job" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute fullProfile allowGuest><PostJob /></ProtectedRoute>)}</RouteErrorBoundary>} />{/* Owner 11-20: a guest can start a post (src/lib/guestPostDraft.ts) */}
      <Route path="/jobs" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute fallback={<JobsSectionSkeleton />}><JobsPage /></ProtectedRoute>, <JobsSectionSkeleton />)}</RouteErrorBoundary>} />
      <Route path="/explore" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute allowGuest><RedirectWait heading={wordInLang("nav.explore", "Explore")}><ExploreRedirect /></RedirectWait></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/posts" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute fallback={<JobsSectionSkeleton />}><PostsPage /></ProtectedRoute>, <JobsSectionSkeleton />)}</RouteErrorBoundary>} />
      <Route path="/payment-success" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><PaymentSuccess /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/user/:userId" element={<RouteErrorBoundary>{routeEl(<UserProfileRoute><UserProfile /></UserProfileRoute>)}</RouteErrorBoundary>} />
      <Route path="/admin" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><AdminRoute><Admin /></AdminRoute></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/admin/preview/declutter" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><AdminRoute><AdminDeclutterPreview /></AdminRoute></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/admin/preview/job" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><AdminRoute><AdminJobPreview /></AdminRoute></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/admin/preview/messages" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><AdminRoute><AdminMessagesPreview /></AdminRoute></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/admin/preview/onboarding" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><AdminRoute><AdminOnboardingPreview /></AdminRoute></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/admin/sponsors" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><AdminRoute><AdminSponsorsPage /></AdminRoute></ProtectedRoute>)}</RouteErrorBoundary>} />
      {/* 25 Days of Louisiana Giveaways: public (brands open it signed out from a pitch email). */}
      <Route path="/sponsor" element={<RouteErrorBoundary>{routeEl(<SponsorPage />)}</RouteErrorBoundary>} />
      <Route path="/25days" element={<RouteErrorBoundary>{routeEl(<SponsorPage />)}</RouteErrorBoundary>} />
      <Route path="/messages" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute fullProfile fallback={<MessagesRouteSkeleton />}><Messages /></ProtectedRoute>, <MessagesRouteSkeleton />)}</RouteErrorBoundary>} />
      <Route path="/declutter" element={<RouteErrorBoundary>{routeEl(<DeclutterGuestOrMember fallback={<DeclutterRouteSkeleton />}><DeclutterPage /></DeclutterGuestOrMember>, <DeclutterRouteSkeleton />)}</RouteErrorBoundary>} />
      <Route path="/declutter/sell" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute fullProfile allowGuest><DeclutterSellPage /></ProtectedRoute>)}</RouteErrorBoundary>} />{/* Owner 11-21: a guest can fill a listing (src/lib/guestSellDraft.ts) */}
      <Route path="/declutter/move" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute fullProfile><DeclutterMovePage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/declutter/wanted/new" element={<Navigate to="/declutter?tab=wanted&post=1" replace />} />{/* F130: was a 404; = wantedAskHref("") */}
      {/* F471/F415/F234 + F455 (audit 11-10): names people type or old emails use were 404s. /helpdesk is the Help
          center (Contact us stays /support); /settings and /profile/security open the matching Profile tab (a guest
          gets the Log in page and comes straight back, as ProtectedRoute does for every /profile link). */}
      <Route path="/helpdesk" element={<Navigate to="/help" replace />} />
      <Route path="/settings" element={<Navigate to="/profile?tab=settings" replace />} />
      <Route path="/profile/security" element={<Navigate to="/profile?tab=security" replace />} />
      <Route path="/declutter/how-it-works" element={<RouteErrorBoundary>{routeEl(<PageTransition><DeclutterHowItWorks /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/declutter/settings" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><DeclutterSettingsPage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/declutter/item/:id" element={<RouteErrorBoundary>{routeEl(<DeclutterGuestOrMember><DeclutterItemPage /></DeclutterGuestOrMember>)}</RouteErrorBoundary>} />
      <Route path="/quotes" element={routeEl(<QuotesHubRedirect />)} />
      <Route path="/quotes/request/:id" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><QuoteRequestPage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/tips/:tipId" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><TipMoment /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/quotes/send/:id" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute fullProfile><SendQuotePage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/shops" element={<RouteErrorBoundary>{routeEl(<ShopsGuestOrMember><ShopsPage /></ShopsGuestOrMember>)}</RouteErrorBoundary>} />
      <Route path="/shops/mine" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><ShopEditPage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/shops/orders" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><ShopOrdersPage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/shops/dashboard" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><ShopDashboardPage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      {/* SH2b (owner 2026-10-19): a shop page is open to anyone with the link;
          ShopPage picks the full or the public view. noindex via api/share.ts. */}
      <Route path="/shops/:id" element={<RouteErrorBoundary>{routeEl(<ShopPage />)}</RouteErrorBoundary>} />
      {/* /book/:userId: the old "Book me" link (B59) forwards to /u/<handle> (H5); BookHelprPage only until handle_for_user is live. */}
      <Route path="/book/:userId" element={<RouteErrorBoundary>{routeEl(<BookHelprRoute><BookHelprPage /></BookHelprRoute>)}</RouteErrorBoundary>} />
      {/* /u/:handle: a member's shareable profile, open to anyone (LEAD-PROFILE-LINK). Card via api/share.ts. */}
      <Route path="/u/:handle" element={<RouteErrorBoundary>{routeEl(<PublicProfilePage />)}</RouteErrorBoundary>} />
      <Route path="/rentals" element={<RouteErrorBoundary>{routeEl(<RentalsGuestGate><RentalsPage /></RentalsGuestGate>)}</RouteErrorBoundary>} />
      <Route path="/rentals/invite/:token" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><RentalsInvitePage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/rentals/requests/:id" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><MaintenanceRequestPage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/rentals/listings/new" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute fullProfile><ListingEditPage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/rentals/listings/:id" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><ListingPage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/rentals/listings/:id/edit" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute fullProfile><ListingEditPage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      {/* /support is linked from PolicyFooter (the card that closes the legal
          policy tabs AND the Help Center), and the account-banned screen, so it must resolve WITHOUT auth — a suspended or
          not-yet-approved account has no other route to a human. NOT from
          <Footer>: the site footer carries no /support link.
          It used to redirect to /help — a
          static FAQ whose only contact affordance was a raw `mailto:` (which
          does nothing inside the native app). It now renders a real contact
          form that works signed-out AND signed-in (prefilled from the profile).
          Authed users still get the same form as a Profile tab.
          It IS wrapped in PageTransition, as /legal and /help are: see the
          note directly below (Q965 corrected this; it used to say it was not).

          NOT wrapped in <MarketingRedirect>, even though /profile?tab=support
          renders the same form from the same shared copy (lib/supportTopics.ts).
          Two reasons it must stay on its own route: AccountBanned links here
          for the suspension appeal, and /profile is behind ProtectedRoute whose
          ban check fires on every protected route — a banned user would be thrown
          back to /account-banned, losing the only appeal path. It also carries
          ?topic= / ?subject= prefill that the Profile tab does not read. */}
      <Route path="/support" element={<RouteErrorBoundary>{routeEl(<PageTransition><Support /></PageTransition>)}</RouteErrorBoundary>} />

      {/* PageTransition's animated motion.div sets `will-change:
          transform`, which makes it the containing block for a
          `position: fixed` descendant such as the marketing Navbar. This
          comment used to say /legal and /help skip PageTransition for
          that reason; they do not: /legal, /terms, /privacy, /rules,
          /help and /support are all wrapped (read the routes). Whether
          the marketing Navbar still stays fixed while those pages
          scroll on the web is a browser check, recorded under Q965. */}
      {/* NOT wrapped in <MarketingRedirect>, and must not be.
          These are the only place the policy TEXT exists. The in-app Legal tab
          (/profile?tab=legal) is NOT a second copy of it — read LegalTab.tsx:
          it is a directory whose rows link to /rules, /terms, /privacy and to
          /legal?tab=…#anchor. Bouncing a signed-in reader there would land
          them on a page whose own links point straight back here, and they
          would never actually reach Terms.
          Legally load-bearing too: these are what the signup consent
          checkboxes link to, so they stay reachable in every auth state.
          Chrome is already handled — Legal.tsx renders inside AppShell on
          native and PublicLayout on web. */}
      <Route path="/legal" element={<RouteErrorBoundary>{routeEl(<PageTransition><Legal /></PageTransition>)}</RouteErrorBoundary>} />
      {/* Real routes, not redirects (owner, 2026-09-11): these used to be
          <Navigate to="/legal?tab=…" replace/>, so a fresh tab (the signup
          consent checkboxes open target="_blank" to /terms) cold-booted the
          whole SPA, matched /terms, client-redirected to /legal, and only
          then lazy-loaded the Legal chunk — a full routing round-trip plus a
          re-render on the coldest possible path. Rendering <Legal/> directly
          here, wrapped identically to the /legal route above, removes the
          hop. Legal.tsx reads the tab from the PATH when there is no ?tab=
          (see PATH_TAB there). Every property from the comment above the
          /legal route still applies — not MarketingRedirect, reachable in
          every auth state — since this is the same element, just mounted at
          a different path. */}
      <Route path="/terms" element={<RouteErrorBoundary>{routeEl(<PageTransition><Legal /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/privacy" element={<RouteErrorBoundary>{routeEl(<PageTransition><Legal /></PageTransition>)}</RouteErrorBoundary>} />
      {/* The same Terms and Privacy Policy as one open document each, nothing to tap (owner 2026-10-23, Twilio's A2P
          review). Public in every auth state, like the two routes above. */}
      <Route path="/terms/full" element={<RouteErrorBoundary>{routeEl(<PageTransition><LegalFullText doc="terms" /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/privacy/full" element={<RouteErrorBoundary>{routeEl(<PageTransition><LegalFullText doc="privacy" /></PageTransition>)}</RouteErrorBoundary>} />

      {/* A SHARED JOB LINK SHOWS THE JOB TO A GUEST (10-30 jobs audit, items 1 and 2).
          From 2026-09-02 this route was signed-in-only (owner's call then, to match
          the browse card), so someone tapping a job shared on Facebook met a login
          wall with no job, price or town. It now opens JobDetail's guest branch: the
          public masked view only, no poster, and every action goes to sign-up with
          the job carried. Signed-in visitors still pass every ProtectedRoute gate. */}
      {/* Jobs settings (lead decision 2026-10-19, option A): a static segment, so it ranks above /jobs/:id. */}
      <Route path="/search" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute allowGuest><SearchPage /></ProtectedRoute>)}</RouteErrorBoundary>} />
      {/* Q2437: Find a Helpr (browse by skill and town, offer a job at your price). */}
      <Route path="/helprs" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute allowGuest><FindHelprs /></ProtectedRoute>)}</RouteErrorBoundary>} />
      {/* Exec review E1 (12-7): guessed post-a-job URLs matched /jobs/:id and showed "This job isn't available". Static segments rank above :id. vercel.json redirects the same paths on the server. */}
      <Route path="/jobs/new" element={<Navigate to="/post-job" replace />} />
      <Route path="/jobs/post" element={<Navigate to="/post-job" replace />} />
      <Route path="/job/new" element={<Navigate to="/post-job" replace />} />
      <Route path="/new-job" element={<Navigate to="/post-job" replace />} />
      <Route path="/post-a-job" element={<Navigate to="/post-job" replace />} />
      <Route path="/jobs/settings" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute><PageTransition><JobsSettings /></PageTransition></ProtectedRoute>)}</RouteErrorBoundary>} />
      <Route path="/jobs/:id" element={<RouteErrorBoundary>{routeEl(<ProtectedRoute allowGuest><PageTransition><JobDetail /></PageTransition></ProtectedRoute>)}</RouteErrorBoundary>} />
      {/* Guest "home dashboard" — what iOS native users see before signing up.
          Mirrors /home's chrome and JobCard rendering, but every action
          routes to /signup. Public web visitors can hit it too if they want
          a no-account preview, though the marketing landing remains canonical.

          WRAPPED IN <MarketingRedirect>, like `/` and for the same reason.
          DashboardGuest DOES redirect a signed-in visitor to /home — but
          it decides that from `supabase.auth.getSession()`, INSIDE the route
          chunk, so the guest chunk and the Supabase client both had to
          download before the redirect could even be considered. Measured on a
          cold 375x812 slow-3G load: a signed-in user got the full guest browse
          page — chips row, guest header, "Log in / Sign up" — for ~10s, and
          then the entire screen swapped to the dashboard. The placeholder was
          not a placeholder; it was the wrong page.

          MarketingRedirect's synchronous `hasPersistedAuthToken()` probe
          answers on the first tick with no Supabase and no chunk, so a
          token-holding visitor never renders DashboardGuest at all. Its
          fallback is DashboardRouteSkeleton — the shape of where they are
          GOING, so the redirect lands in a frame it keeps.

          Guests are untouched: the probe returns false, `children` renders on
          exactly the same tick as before, and GuestBrowseSkeleton is still the
          chunk fallback. Native is untouched too — MarketingRedirect is a
          no-op there, and NativeLaunchRouter already owns that decision.
          DashboardGuest's own redirect stays as the floor under a stale or
          revoked token. */}
      <Route path="/browse" element={<RouteErrorBoundary><MarketingRedirect to="/jobs?tab=browse" keepQuery fallback={<DashboardRouteSkeleton />}>{routeEl(<PageTransition><DashboardGuest /></PageTransition>, <GuestBrowseSkeleton />)}</MarketingRedirect></RouteErrorBoundary>} />
      {/* Same exception as /terms and /privacy above — a policy document, not
          marketing. No signed-in bounce. Real route, not a redirect, for the
          same reason (owner, 2026-09-11) — see the comment above /terms. */}
      <Route path="/rules" element={<RouteErrorBoundary>{routeEl(<PageTransition><Legal /></PageTransition>)}</RouteErrorBoundary>} />
      {/* NO LEGACY REDIRECT ROUTES (owner, 2026-09-23, Q194: "The old address
          shouldn't be redirects, it should be direct"). /activity, /earnings,
          /warnings, /schedule, /availability, /saved-helprs, /saved-helpers,
          /gift-card, /help-center, /settings, /data-rights and the short-link
          shapes /j/:id, /u/:id, /m/:id, /messages/:id, /post-job/*, /legal/:tab
          were all redirect-only hops. Every emitter (client code, SQL
          functions, edge functions, gift email, stored notifications.link
          rows) now writes the current address instead, and the routes are
          gone: an old address is a 404. The app has not launched (owner), so no
          installed build or sent email carries one; the App Store metadata
          (fastlane/metadata/en-US/*_url.txt) names /privacy, /support and the
          root, never a redirect. src/test/everyLinkIsARealRoute.test.ts keeps
          both halves shut. */}
      {/* /analytics — Advanced Analytics, the perk printed on the $10 Pro card.
          It was a <Navigate> to the Earnings tab from 2026-08-23, and that was
          the right call at the time: the old page rendered the SAME body as the
          Earnings tab under a different title, so it was a second screen for one
          subject. This is not that page returning. An audit found the Pro bullet
          pointed at nothing — every free helper already had the tab it
          redirected to — and the owner chose to build the perk rather than drop
          the bullet. The new page answers "how do I earn more" (fee split,
          category vs market rates, application funnel, posting clock); the
          Earnings tab keeps "what did I make and where is the money". Half of
          this page's data is other people's jobs, which a helper cannot read at
          all, so it could never have lived on the Earnings tab.
          Gated in SQL: get_helper_analytics() returns entitled:false to
          non-subscribers and the page renders an upgrade offer, not a locked
          copy of the dashboard. */}
      {/* Public vertical landing pages */}

      {/* /become-a-partner, /enterprise and /how-it-works were retired, and
          their redirect stubs deleted in 2352466e. These comments used to say
          the links were redirected "so they don't 404" — they are not; all
          three now render NotFound. Left as a note rather than a promise:
          error_logs shows zero hits on any of them in 90 days and none appear
          in sitemap.xml, so no redirect is warranted. If that changes, add a
          real <Route>, not a comment claiming one exists. */}
      {/* NOT wrapped in <MarketingRedirect>. /help IS the in-app help screen
          already — PublicLayout swaps its marketing chrome for AppShell on
          native — and the Profile support tab links INTO it ("Browse the Help
          Center"), so it is upstream of the in-app surface, not a marketing
          duplicate of it. Support must stay reachable from anywhere. */}
      <Route path="/help" element={<RouteErrorBoundary>{routeEl(<PageTransition><HelpCenter /></PageTransition>)}</RouteErrorBoundary>} />
      {/* OPS-4: town + service pages for Google ("Handyman in Baton Rouge"), open to anyone; src/lib/townPages.ts. */}
      <Route path="/hire/:service/:town" element={<RouteErrorBoundary>{routeEl(<PageTransition><HireTownPage /></PageTransition>)}</RouteErrorBoundary>} />
      {/* Twilio A2P review (owner 2026-10-23): a public link to how members opt in to texts. */}
      <Route path="/sms-opt-in" element={<RouteErrorBoundary>{routeEl(<PageTransition><SmsOptIn /></PageTransition>)}</RouteErrorBoundary>} />
      {/* F255 (owner 2026-11-11): costs, safety; 11-16 Holiday gift guides (src/content/giftGuides.ts). */}
      <Route path="/fees" element={<RouteErrorBoundary>{routeEl(<PageTransition><Fees /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/safety" element={<RouteErrorBoundary>{routeEl(<PageTransition><Safety /></PageTransition>)}</RouteErrorBoundary>} />
      {/* Owner 2026-11-18: public gift guides (pins link to /gift-guides#<section id>); /gift-guides/<slug> opens one; 11-20 fun pages + printables. */}
      <Route path="/gift-guides" element={<RouteErrorBoundary>{routeEl(<PageTransition><GiftGuides /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/gift-guides/draw-names" element={<RouteErrorBoundary>{routeEl(<PageTransition><SecretSanta /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/gift-guides/secret-santa/:code/:token" element={<RouteErrorBoundary>{routeEl(<PageTransition><SecretSantaReveal /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/gift-guides/swipe" element={<RouteErrorBoundary>{routeEl(<PageTransition><SwipeGifts /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/gift-guides/planner" element={<RouteErrorBoundary>{routeEl(<PageTransition><GiftPlanner /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/gift-guides/printables" element={<RouteErrorBoundary>{routeEl(<PageTransition><Printables /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/gift-guides/printables/gift-tags" element={<RouteErrorBoundary>{routeEl(<PageTransition><Printables /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/gift-guides/printables/coloring-books" element={<RouteErrorBoundary>{routeEl(<PageTransition><Printables /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/gift-guides/printables/banners" element={<RouteErrorBoundary>{routeEl(<PageTransition><Printables /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/gift-guides/:slug" element={<RouteErrorBoundary>{routeEl(<PageTransition><GiftGuides /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/gift-guides/list/:code" element={<RouteErrorBoundary>{routeEl(<PageTransition><GiftGuides /></PageTransition>)}</RouteErrorBoundary>} />{/* 11-20: a shared wish list, no sign-in. */}
      {/* Louisiana Holiday Hub (owner-approved 2026-11-20): lights and events in one list (11-21) and holiday help; public
          and indexed. The old list pages redirect to /holidays with their filter preset. */}
      <Route path="/holidays" element={<RouteErrorBoundary>{routeEl(<PageTransition><HolidayHub /></PageTransition>)}</RouteErrorBoundary>} />
      <Route path="/holidays/lights" element={<RouteErrorBoundary>{routeEl(<HolidayLegacyRedirect />)}</RouteErrorBoundary>} />
      <Route path="/holidays/events" element={<RouteErrorBoundary>{routeEl(<HolidayLegacyRedirect />)}</RouteErrorBoundary>} />
      <Route path="/holidays/hire-a-helpr" element={<RouteErrorBoundary>{routeEl(<PageTransition><HolidayHire /></PageTransition>)}</RouteErrorBoundary>} />
      {/* Owner 2026-11-21: Louisiana small businesses ask to be featured free (admin approves first); public, signed out. */}
      {/* Retired with no redirect, so they fall to NotFound below (no outside citation; add a real <Route> if one
          appears): /parishes, /parish/:slug, /impact, /local-guide, /community, /browse-jobs and /evacuation
          (2352466e); /benefits (BenefitsPage, owner 2026-08-31: no partner agreements behind it). */}
      <Route path="*" element={<RouteErrorBoundary>{routeEl(<NotFound />)}</RouteErrorBoundary>} />
    </Routes>
  );
});
AnimatedRoutes.displayName = "AnimatedRoutes";

const App = () => (
  <ErrorBoundary>
    {/* Plain QueryClientProvider — see components/QueryCacheHydrator.tsx for why we
        don't use PersistQueryClientProvider. Returning users still see
        last-known dashboard/jobs/messages once IDB hydrates, but queries
        no longer wait on IDB before firing against the network. See
        src/lib/queryPersister.ts. */}
    <QueryClientProvider client={queryClient}>
      {/* Q2027: one icon weight on screen for every lucide icon (src/lib/iconWeight.ts). */}
      <LucideProvider strokeWidth={ICON_STROKE_PX} nonScalingStroke>
      <QueryCacheHydrator />
      {/* Toasters mount AFTER first paint via DeferredToasters — see comment
          on that component (components/DeferredToasters.tsx). Its lazy() wrappers keep
          the chunks out of the entry bundle. */}
      <DeferredToasters />
      <SkipToContent />
      {/* ForceUpdateGate sits OUTSIDE the router, above AppLockGate, and is
          the outermost thing in the tree that can replace the app.
          · Outside the router because it is not a route and has none: its only
            navigation is an external App Store link, so it must not depend on
            the router — or on any of the app it is refusing to run — to work.
          · Above AppLockGate because when both apply (an out-of-date install
            with Face ID enabled) this one must win. Demanding a biometric
            before telling someone their app is dead is the wrong first screen,
            and there is no account data on this one to protect.
          It renders children untouched on the web and on any native install
          that is up to date, gate-off, or unable to answer the question — see
          hooks/useVersionCheck.ts for why every uncertainty lets the user in. */}
      <ForceUpdateGate>
      <BrowserRouter>
        {/* Provider wraps the banner (publisher of its measured height) and
            the page content (AppShell reads the offset to reserve space).
            See src/lib/offlineBannerLayout.tsx. */}
        {/* AppLockGate wraps everything inside the router so the lock covers
            the entire authed surface (nav, banners, routes) — not just the
            page body. It renders children untouched unless the user opted in
            via Profile → Security, and only ever locks a signed-in session. */}
        <AppLockGate>
        <OfflineBannerLayoutProvider>
          <QuietBoundary source="ScrollToTop"><Suspense fallback={null}><ScrollToTop /></Suspense></QuietBoundary>
          <QuietBoundary source="SessionManager"><SessionManager /></QuietBoundary>
          <QuietBoundary source="NativeLaunchRouter"><NativeLaunchRouter /></QuietBoundary>
          {/* Writes the route NativeLaunchRouter reads back on a native
              resume. Order between the two does not matter: this records
              subsequent navigations, that one consumes the value once at
              mount. */}
          <QuietBoundary source="RouteMemory"><RouteMemory /></QuietBoundary>
          <QuietBoundary source="StaleClientWatch"><StaleClientWatch /></QuietBoundary>
          <QuietBoundary source="OfflineBanner"><OfflineBanner /></QuietBoundary>
          <SignedInOnly>
            <QuietBoundary source="StrikeBanner"><Suspense fallback={null}><StrikeBanner /></Suspense></QuietBoundary>
          </SignedInOnly>
          <SidePanelProvider>
          {/* F276a / F359p (audit 11-10): the desktop top bar (which holds the page's own Back, Share and menu,
              portalled into it by PageTitleBar) and the rail mount BEFORE <main>, so a keyboard reaches them in the
              order they are seen: top bar, rail, then the page. After <main> they came last, after the whole page.
              Both are position:fixed, so the DOM order moves nothing on screen. Phones never fetch their chunks (B86).
              Guard: src/test/desktopChromeBeforeMain.test.ts. */}
          <SignedInChrome>
            <WebDesktopOnly>
              <QuietBoundary source="DesktopTopNav"><Suspense fallback={<DesktopTopBarPending />}><DesktopTopNav /></Suspense></QuietBoundary>
              <QuietBoundary source="DesktopSidebarNav"><Suspense fallback={null}><DesktopSidebarNav /></Suspense></QuietBoundary>
            </WebDesktopOnly>
          </SignedInChrome>
          <main
            id="main-content"
            className="w-full max-w-full no-scrollbar"
          >
            <RoutedBoundary><TwoStepGate><AnimatedRoutes /></TwoStepGate></RoutedBoundary>
          </main>
          {/* A lazy chunk is fetched as soon as it renders, so these wait for a
              maybe-signed-in visitor: a guest draws none of them. The rationale
              dialog stays out: anyone can be asked for a device permission. */}
          {/* One Suspense per piece (B83, 11-01): under one shared boundary
              the dock waited for the slowest chunk beside it, and drew ~1.6 s
              after /home was ready on Slow 4G (lab, main and b78/b79 alike).
              The Terms and ID mounts are small chunks that fetch their dialogs only
              when one has to show. Guard: chromeWaitsOnlyForItsOwnCode. */}
          <SignedInChrome>
            <QuietBoundary source="MobileNav"><Suspense fallback={null}><MobileNav /></Suspense></QuietBoundary>
            <QuietBoundary source="NeedsYouMount"><Suspense fallback={null}><NeedsYouMount /></Suspense></QuietBoundary>
            <QuietBoundary source="EnRouteWatchMount"><Suspense fallback={null}><EnRouteWatchMount /></Suspense></QuietBoundary>
            <QuietBoundary source="DeliveryOnlinePill"><Suspense fallback={null}><DeliveryOnlinePill /></Suspense></QuietBoundary>
            {/* Terms re-consent is a gate, so it stays under the app-wide boundary: drawing nothing on a crash would let a member past it. */}
            <Suspense fallback={null}><TermsReconsentMount /></Suspense>
            <QuietBoundary source="IdentityCheckMount"><Suspense fallback={null}><IdentityCheckMount /></Suspense></QuietBoundary>
          </SignedInChrome>
          <QuietBoundary source="PermissionRationaleMount"><Suspense fallback={null}><PermissionRationaleMount /></Suspense></QuietBoundary>
          </SidePanelProvider>
          <QuietBoundary source="HomeShellLeaves"><HomeShellLeaves /></QuietBoundary>
          <QuietBoundary source="VercelInsights"><Suspense fallback={null}><VercelInsights /></Suspense></QuietBoundary>
        </OfflineBannerLayoutProvider>
        </AppLockGate>
      </BrowserRouter>
      </ForceUpdateGate>
      </LucideProvider>
    </QueryClientProvider>
  </ErrorBoundary>
);

export default App;
