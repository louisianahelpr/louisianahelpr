import type { AdminNavItem } from "@/components/admin/AdminSidebar";
import {
  Activity,
  AlarmClock,
  AlertTriangle,
  Award,
  Banknote,
  BarChart3,
  BellRing,
  Briefcase,
  CalendarHeart,
  ClipboardCheck,
  ClipboardList,
  Download,
  FileCheck,
  Gavel,
  Gift,
  Headphones,
  LayoutDashboard,
  Mail,
  Scale,
  ScrollText,
  Settings,
  Share2,
  Link2,
  ListPlus,
  MonitorPlay,
  Package,
  ShieldAlert,
  ShieldCheck,
  Store,
  Users,
} from "lucide-react";

/**
 * THE admin section list — one definition, two consumers.
 *
 * It lived inside Admin.tsx, which was fine while the page owned the only rail
 * that rendered it. The side panel now shows the same sections nested under
 * "Admin" (owner: "the side panel should be identical to a non-admin user,
 * just add the admin sections under the Admin in the sidebar"), so a second
 * copy would be two lists drifting apart — a section added to one and missing
 * from the other, which is the defect class this codebase keeps hitting.
 *
 * Every `id` is a `?view=` value that /admin already deep-links on, so the side
 * panel links straight to `/admin?view=<id>` with no new routing.
 */
/**
 * AUD31-48 (audit 10-31, 375): a phone's admin top bar has room for about "Notification logs"; "License & insur…"
 * and "Exception que…" were cut. These views take a shorter title in that bar only; the desktop bar, the rail and
 * the tab title keep the full name.
 */
export const ADMIN_PHONE_TITLES: Readonly<Record<string, string>> = {
  credentials: "Licenses",
  exceptions: "Exceptions",
  // Design audit area 10 #38 (11-18): two more titles cut on a phone.
  payouts: "Payouts",
  notiflogs: "Notif. logs",
  // ADM-25 (audit 2026-12-27): "My notifications" was 227 px of title in 189.
  notifications: "My alerts",
};

export const adminNavGroups: { title: string; items: AdminNavItem[] }[] = [
  {
    title: "Overview",
    items: [
      // "home" is already a real view (VIEW_LABELS.home === "Dashboard") and is
      // where every section's back arrow lands, but it had no rail row — so the
      // console's landing screen was the one screen you could not navigate TO,
      // only back to. Listing it makes the rail a complete map of the console.
      { id: "home", label: "Dashboard", icon: LayoutDashboard },
      { id: "analytics", label: "Analytics", icon: BarChart3 },
    ],
  },
  {
    title: "Directory",
    items: [
      { id: "people", label: "Users", icon: Users },
      { id: "jobs", label: "Jobs", icon: Briefcase },
    ],
  },
  {
    // The review queues, together. These are the recurring daily shift —
    // someone is waiting on a decision in each — so they earn their own heading
    // rather than being rows lost inside a nine-row "Operations" list.
    //
    // "Identity Verify" was removed 2026-08-27 because it listed EVERY ID
    // upload and offered a manual approve on a review nobody performed —
    // a human stamp with no human behind it, feeding a badge strangers trust.
    //
    // "Identity review" (2026-08-29) is not that screen coming back. It lists
    // only `manual_review` and `failed` — people Stripe BILLED for their one
    // attempt and could not verify — and exists because 2f650f35 stopped
    // making that outcome a permanent posting ban. Stripe still owns the pass;
    // this owns the appeal, and its approvals are badged "Admin Verified".
    title: "Queues",
    items: [
      { id: "idvreview", label: "Identity review", icon: ShieldCheck },
      { id: "credentials", label: "License & insurance", icon: FileCheck },
      { id: "exceptions", label: "Exception queue", icon: ClipboardList },
      // The human end of the stalled-completion sweep (migration
      // 20260919143637). A job stuck `in_progress` that nobody marks done
      // holds its escrow forever; at +48h past its scheduled end the sweep
      // escalates it here for a person to decide. It shipped with no screen at
      // all, so the escalation existed only as an admin_alert notification and
      // a Slack line — an alert that scrolls away, about held money.
      { id: "stalled", label: "Stuck jobs", icon: AlarmClock },
      // Design audit area 10 #2 (11-18): the Declutter problems queue, claims due, meetup spots, partners and
      // funnel, moved out of the bottom of Settings. Its badge is open problems plus claims due.
      { id: "declutter", label: "Declutter", icon: Package },
      // SHO-459 (fix queue 12-03): the one Shops queue (problems, held items, paperwork, payouts that need a person,
      // refunds, strikes), a Queues row like Declutter's. It was "Shops orders" under Revenue. Its badge is open
      // problems plus held items plus paperwork waiting.
      { id: "shops", label: "Shops", icon: Store },
    ],
  },
  {
    // Everything where a human is unhappy and someone must adjudicate.
    title: "Trust & Safety",
    items: [
      { id: "fraud", label: "Fraud", icon: ShieldAlert },
      { id: "banreview", label: "Ban review", icon: Gavel },
      { id: "disputes", label: "Disputes", icon: Scale },
      { id: "reports", label: "Reports", icon: AlertTriangle },
      { id: "support", label: "Support", icon: Headphones },
    ],
  },
  {
    title: "Revenue",
    items: [
      { id: "referrals", label: "Referrals", icon: Gift },
      { id: "payouts", label: "Payout batches", icon: Banknote },
      { id: "tiers", label: "Helpr tiers", icon: Award },
    ],
  },
  {
    title: "Engagement",
    items: [
      { id: "notiflogs", label: "Notification logs", icon: ClipboardCheck },
      { id: "marketing", label: "Marketing", icon: Mail },
      // Email campaigns are "Marketing" above; this is the Facebook/Instagram
      // auto-poster, which is a different system with its own kill switch.
      { id: "social", label: "Social posts", icon: Share2 },
      // B59: matchmaker "Post this job" links and who brings customers (Book me links).
      { id: "growth", label: "Growth links", icon: Link2 },
      // Design audit area 10 #3 (11-18): the 25 Days sponsor admin (/admin/sponsors) had no menu or ⌘K row.
      { id: "sponsors", label: "25 Days", icon: CalendarHeart },
      // Gift lists (owner 11-21): gifts added from any store, waiting for our affiliate link.
      { id: "wishlinks", label: "Wish list links", icon: ListPlus },
    ],
  },
  {
    title: "System",
    items: [
      { id: "settings", label: "Settings", icon: Settings },
      // Design audit area 10 #7 (11-18): this screen is the admin's OWN alert preferences, not a member-notifications
      // tool, so it says so and sits under System (it was "Notifications" under Engagement).
      { id: "notifications", label: "My notifications", icon: BellRing },
      { id: "audit", label: "Audit log", icon: ScrollText },
      { id: "health", label: "Health", icon: Activity },
      { id: "export", label: "Export", icon: Download },
      // Design audit area 10 #3: the four stage previews, in one list (they were stray buttons on Reports and Jobs).
      { id: "previews", label: "Stage previews", icon: MonitorPlay },
    ],
  },
];
