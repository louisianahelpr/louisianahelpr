import { useState } from "react";
import { helperPlatformFeeDollars, isSettledForDisplay } from "@/lib/helperEarnings";
import { supabase } from "@/integrations/supabase/client";
import { report } from "@/lib/errorLogger";
import { Button } from "@/components/ui/button";
import { Download, Users, Briefcase, DollarSign, Receipt, Loader2, Tag } from "lucide-react";
import { toast } from "sonner";
import { AdminViewShell, AdminCard } from "@/components/admin/AdminViewShell";
import { saveOrShareFile } from "@/lib/fileExport";
import { userFacingError } from "@/lib/userFacingError";
import { unwrap } from "@/lib/supabaseResult";
import { SALES_TAX_CORRECTIONS_HEADER, salesTaxCorrectionLines, salesTaxCorrectionsPeriod, type SalesTaxCorrectionRow } from "@/lib/salesTaxCorrectionsCsv";
import { readEveryRow } from "./readEveryRow";
import { fetchDeclutterMoney } from "./declutterMoney";
import { mostPrivilegedRoleByUser } from "./adminAnalytics/adminAnalyticsHelpers";

/**
 * Hand a built CSV to the admin's device.
 *
 * This used to be `URL.createObjectURL` → `<a download>` → `.click()` →
 * `revokeObjectURL`, which is a NO-OP inside the shipped app: Capacitor serves
 * bundled `dist/` from WKWebView, which honours neither the `download`
 * attribute nor a `blob:` navigation. All three Export buttons on this screen
 * were therefore completely dead for any admin working from a phone — the click
 * fired, no file appeared, nothing was thrown and nothing was logged (owner,
 * 2026-08-30: "Download csv pdf etc does not work").
 *
 * `saveOrShareFile` picks the route the current platform actually supports —
 * native stages the file and opens the OS share sheet, web keeps the anchor
 * download — and toasts on every failure. See src/lib/fileExport.ts.
 *
 * `charset=utf-8` on the Blob is not cosmetic: these rows carry real names and
 * locations, and an unlabelled CSV is opened as the platform's legacy encoding
 * by Excel, which turns every accented character into mojibake.
 */
const downloadCSV = (dataset: string, header: string, rows: string[]) => {
  const blob = new Blob([header + "\n" + rows.join("\n")], { type: "text/csv;charset=utf-8" });
  return saveOrShareFile({
    blob,
    filename: `${dataset}-${new Date().toISOString().slice(0, 10)}.csv`,
    label: `the ${dataset} export`,
    source: `AdminExport.${dataset}`,
  });
};

const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
const usd = (cents: number) => (cents / 100).toFixed(2);

/*
 * ADM-14 (audit 2026-12-27). Each file below holds EVERY real row: read page by page (readEveryRow, the database stops one
 * read at 1,000 rows without saying so), and with test rows left out on the server. They used to sit in the file marked in a
 * "Test" column, so a total of the sheet counted them. A page that fails makes no file at all.
 */
const exportUsers = async () => {
  // profiles.role was dropped — fetch profile + user_roles separately and merge.
  const [people, roles] = await Promise.all([
    readEveryRow((from, to) => supabase.from("profiles").select("user_id, full_name, email, email_verified, ban_status, location, created_at, subscription_tier").eq("is_seed", false).order("created_at", { ascending: false }).order("user_id").range(from, to)),
    readEveryRow((from, to) => supabase.from("user_roles").select("user_id, role").order("id").range(from, to)),
  ]);
  if (!people.length) { toast.error("No data to export."); return; }
  // One role per person: the most privileged (admin > helper > customer).
  const roleByUser = mostPrivilegedRoleByUser(roles);
  // "Email Verified" replaced the approval "Status" column (Q205b): email
  // verification is the only entry gate.
  const header = "User ID,Name,Email,Role,Email Verified,Ban Status,Location,Created,Subscription";
  const rows = people.map((p) => [p.user_id, p.full_name, p.email, roleByUser.get(p.user_id) ?? "", p.email_verified ? "yes" : "no", p.ban_status, p.location, p.created_at, p.subscription_tier].map(esc).join(","));
  // Awaited: the native path stages a file and opens the share sheet, so the
  // button must stay in its spinner until the handoff resolves rather than
  // snapping back while the sheet is still coming up.
  await downloadCSV("users", header, rows);
};

const exportJobs = async () => {
  const jobs = await readEveryRow((from, to) => supabase
    .from("jobs")
    .select("id, title, category, status, budget, platform_fee_amount, customer_id, helper_id, date_needed, created_at, payment_status, department, business_id")
    .eq("is_seed", false)
    .order("created_at", { ascending: false })
    .order("id")
    .range(from, to));
  if (!jobs.length) { toast.error("No data to export."); return; }
  const header = "Job ID,Title,Category,Status,Budget,Platform Fee,Customer ID,Helpr ID,Date Needed,Created,Payment Status,Department,Business ID";
  const rows = jobs.map((j) => [
    j.id, j.title, j.category, j.status, j.budget, j.platform_fee_amount, j.customer_id, j.helper_id,
    j.date_needed, j.created_at, j.payment_status, j.department ?? "", j.business_id ?? "",
  ].map(esc).join(","));
  await downloadCSV("jobs", header, rows);
};

const exportEarnings = async () => {
  // helper_fee_percent, is_group_job and helpers_needed are selected because
  // the stamped fee alone is not the truth — see the header note below.
  const jobs = await readEveryRow((from, to) => supabase.from("jobs")
    .select("id, title, budget, platform_fee_amount, platform_fee_percent, helper_fee_percent, helper_fee_flat_cents, is_group_job, helpers_needed, helper_id, customer_id, status, updated_at, payment_status, urgent_fee")
    .eq("is_seed", false)
    .eq("status", "completed")
    .order("created_at", { ascending: false })
    .order("id")
    .range(from, to));
  if (!jobs.length) { toast.error("No data to export."); return; }
  // WHY THIS CSV CARRIES TWO FEE COLUMNS.
  //
  // `jobs.platform_fee_amount` / `helper_fee_percent` are stamped at ESCROW —
  // before a helper exists — from the global platform_settings rate. An Elite
  // helper actually pays 8%, but a job funded before they were assigned is
  // recorded as 10%. Money moves correctly and the app already shows the
  // right figure (helperEarnings.isSettledForDisplay works around it), but
  // this export read the raw column and therefore OVERSTATED retained
  // commission — on the file labelled tax/earnings.
  //
  // Both are exported deliberately. "Platform Fee (stamped)" is the ledger
  // value an auditor reconciles against; "Platform Fee (resolved)" is what
  // was actually retained. "Fee Settled" says which one to trust: on a
  // settled row the stamp IS the record of what the payout deducted, and the
  // two agree.
  const FEE_FALLBACK_PERCENT = 10;
  const header =
    "Job ID,Title,Budget,Platform Fee (stamped),Platform Fee (resolved),Fee %,Helpr Fee %,Fee Settled,Urgent Fee,Helpr ID,Customer ID,Payment Status,Completed At";
  const rows = jobs.map((j) => {
    const settled = isSettledForDisplay(j as Parameters<typeof isSettledForDisplay>[0]);
    const resolved = helperPlatformFeeDollars(
      j as Parameters<typeof helperPlatformFeeDollars>[0],
      FEE_FALLBACK_PERCENT,
    );
    return [
      j.id, j.title, j.budget,
      j.platform_fee_amount,
      resolved.toFixed(2),
      j.platform_fee_percent,
      j.helper_fee_percent,
      settled ? "yes" : "no",
      j.urgent_fee, j.helper_id, j.customer_id, j.payment_status, j.updated_at,
    ].map(esc).join(",");
  });
  await downloadCSV("earnings", header, rows);
};

/** ADM-09: every paid Declutter sale and bump, the same lines the home and Analytics add up. */
const exportDeclutter = async () => {
  const { lines } = await fetchDeclutterMoney();
  if (!lines.length) { toast.error("No paid Declutter sales yet."); return; }
  const header = "Kind,ID,Paid At,Status,Item Price,Delivery,Sales Tax,Paid In,Sent Back,Our Fee,Seller ID,Buyer ID";
  const rows = lines.map((l) => [
    l.kind, l.id, l.at, l.status, usd(l.items_cents), usd(l.delivery_cents), usd(l.tax_cents), usd(l.charged_cents),
    usd(l.refunded_cents), usd(l.fees_cents), l.seller_id, l.buyer_id,
  ].map(esc).join(","));
  await downloadCSV("declutter-sales", header, rows);
};

// Q1918 + Q2148 (2): what to subtract from Stripe's Tax report (lost chargebacks and part-captured holds on
// Checkout-taxed charges). The RPC returns only live, non-seed rows; it is admin-only on the server.
const exportTaxCorrections = async () => {
  const { from, to } = salesTaxCorrectionsPeriod(new Date());
  const rows = (unwrap(await supabase.rpc("admin_sales_tax_adjustments", { p_from: from, p_to: to })) ?? []) as SalesTaxCorrectionRow[];
  if (!rows.length) { toast.error("No sales-tax corrections this year: Stripe’s Tax report needs none."); return; }
  await downloadCSV("sales-tax-corrections", SALES_TAX_CORRECTIONS_HEADER, salesTaxCorrectionLines(rows));
};

// One row per dataset, so the cards are provably identical instead
// of hand-copied blocks that could drift apart the next time one is
// edited (they had already drifted from every other admin card by carrying
// a bare `font-semibold` h3 instead of the shared header treatment).
const DATASETS = [
  { key: "users", icon: Users, title: "Users", body: "Everyone with an account, with their role and where they are.", label: "Export Users", run: exportUsers },
  { key: "jobs", icon: Briefcase, title: "Jobs", body: "All jobs with status, budgets, and assignment details.", label: "Export Jobs", run: exportJobs },
  { key: "earnings", icon: DollarSign, title: "Job fees", body: "Completed jobs and the fee on each one. Declutter has its own file.", label: "Export Job Fees", run: exportEarnings },
  { key: "declutter", icon: Tag, title: "Declutter sales", body: "Every paid sale and bump: what came in, what went back, and our fee. Not in it: extra added later to raise a Helpr's delivery pay.", label: "Export Declutter Sales", run: exportDeclutter },
  { key: "tax", icon: Receipt, title: "Sales tax corrections", body: "Tax Stripe's report still counts but we did not keep (lost chargebacks, holds captured in part). Subtract these when you file.", label: "Export Tax Corrections", run: exportTaxCorrections },
] as const;

const AdminExport = () => {
  const [exporting, setExporting] = useState<string | null>(null);

  const start = async (key: string, run: () => Promise<void>) => {
    setExporting(key);
    try {
      await run();
    } catch (error) {
      report(error, { tags: { source: `AdminExport.${key}` } });
      toast.error(userFacingError(error, "Couldn’t export that. Try again."));
    } finally {
      setExporting(null);
    }
  };

  return (
    <AdminViewShell>
      <AdminCard
        title="Data exports"
        subtitle="Spreadsheet files of everything on record. Test accounts and test jobs are left out."
        contentClassName="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3"
      >
        {DATASETS.map(({ key, icon: Icon, title, body, label, run }) => (
          /* `flex-col` + `mt-auto` on the button: the descriptions are
             different lengths, so "Users" wrapped to two lines and its Export
             button sat a line lower than its two siblings — three buttons on
             three different baselines across one row. The button now pins to
             the bottom of every card regardless of copy length. `gap-3`, not
             `space-y-3`: space-y's sibling margin-top outranks `mt-auto`, so the
             pin never applied (measured 11-04: 4 cards at 1440, the tax card's
             button 32px below the other three). */
          <div key={key} className="flex flex-col gap-3 rounded-ds-md border border-border/60 bg-background/40 p-4">
            <div className="w-9 h-9 rounded-ds-sm bg-primary/10 flex items-center justify-center">
              <Icon className="w-4 h-4 text-primary" />
            </div>
            <div className="space-y-1">
              <h3 className="font-display font-semibold text-foreground text-ds-13">{title}</h3>
              <p className="text-ds-11 text-muted-foreground">{body}</p>
            </div>
            <Button size="sm" className="mt-auto self-start" onClick={() => void start(key, run)} disabled={!!exporting}>
              {exporting === key ? <Loader2 className="w-3 h-3 mr-1 animate-spin" /> : <Download className="w-3 h-3 mr-1" />}
              {label}
            </Button>
          </div>
        ))}
      </AdminCard>
    </AdminViewShell>
  );
};

export default AdminExport;
