/**
 * "Needs you" on both sides of Homes (HOM-25). It counted a landlord's unanswered repairs only: a rent payment to
 * confirm, a lease to sign and a visit time to OK waited with nothing pointing at them. Every step that waits for the
 * member is one row here, first on the page, and the number on the "Needs you" chip and in My Homes is this list's length.
 *
 *   Landlord: someone asks to join, a repair to answer, a repair the tenant says isn't fixed, a payment to confirm,
 *             lease changes asked for, a deposit to return.
 *   Tenant:   a lease to sign, a visit time to answer, "Was it fixed?", an emergency with no details.
 *
 * Rent, lease and deposit rows come from the same reads the home's card makes (same keys), so nothing is asked twice.
 */
import { useQueries } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { fetchRequestJobState, type HomePerson, type MaintenanceRequest, type MyHome, type UnitTenancy } from "@/lib/rentals/api";
import { categoryLabel, homeName } from "@/lib/rentals/copy";
import { fetchDeposit, fetchRentLedger, money, dayLabel, type EndedDeposit } from "@/lib/rentals/rent";
import { fetchLease, isOpenLease } from "@/lib/rentals/lease";
import { t } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import { homeAnchor } from "./rentalsUi";

export interface HomeNeed {
  key: string;
  text: string;
  where: string;
  /** A page, or the card of a home on this page. */
  to?: string;
  home?: string;
  urgent?: boolean;
}

interface NeedsInput {
  requests: MaintenanceRequest[];
  homes: MyHome[];
  tenancies: UnitTenancy[];
  people: HomePerson[];
  endedDeposits: EndedDeposit[];
}

/** A repair whose tenant still has to say if it was fixed: the landlord closed it, or the job's work is done. */
const askFixed = (r: MaintenanceRequest, jobStatus: string | null | undefined): boolean =>
  r.tenant_answered_at == null
  && ((r.status === "done" && r.closed_at != null && Date.now() - Date.parse(r.closed_at) < 60 * 24 * 3600 * 1000)
    || (r.status === "approved" && (jobStatus === "pending_approval" || jobStatus === "completed")));

export function useHomesNeeds(d: NeedsInput | undefined, uid: string): { tenant: HomeNeed[]; landlord: HomeNeed[] } | undefined {
  const active = (d?.tenancies ?? []).filter((x) => x.status === "active").map((x) => x.id);
  const rented = (d?.homes ?? []).map((h) => h.tenancy_id);
  const toSettle = (d?.endedDeposits ?? []).filter((x) => x.side === "landlord" && !x.settled).map((x) => x.tenancy_id);
  const withJob = (d?.requests ?? []).filter((r) => r.tenant_id === uid && r.status === "approved" && r.job_id && r.tenant_answered_at == null);
  const rent = useQueries({ queries: active.map((id) => ({ queryKey: ["rent-ledger", id], queryFn: () => fetchRentLedger(id) })) });
  const leases = useQueries({ queries: [...active, ...rented].map((id) => ({ queryKey: ["rent-lease", id], queryFn: () => fetchLease(id) })) });
  const deposits = useQueries({ queries: toSettle.map((id) => ({ queryKey: ["rent-deposit", id], queryFn: () => fetchDeposit(id) })) });
  const jobs = useQueries({ queries: withJob.map((r) => ({ queryKey: ["rentals-request-job", r.id], queryFn: () => fetchRequestJobState(r.id) })) });
  if (!d) return undefined;

  const person = (id: string) => d.people.find((p) => p.tenancy_id === id);
  const placeOf = (id: string) => {
    const p = person(id);
    return p ? homeName(p.label, p.unit_label) : "";
  };
  const repair = (r: MaintenanceRequest, key: string, text: string, urgent = false): HomeNeed =>
    ({ key: `${key}-${r.id}`, text, where: homeName(r.property_label, r.unit_label), to: `/rentals/requests/${r.id}`, urgent });
  const landlord: HomeNeed[] = [];
  const tenant: HomeNeed[] = [];

  for (const r of d.requests) {
    if (r.landlord_id === uid && r.status === "submitted") {
      const urgent = r.urgency === "emergency";
      // An emergency goes out before its details: until they come there is no kind to name ("Emergency: Something else").
      landlord.push(repair(r, "answer", urgent && (r.details_pending || r.category === "other") ? t("hm.need.emergencyPlain") : t(urgent ? "hm.need.emergency" : "hm.need.repair", { what: categoryLabel(r.category) }), urgent));
    } else if (r.landlord_id === uid && r.status === "landlord_handling" && r.tenant_says_fixed === false) {
      landlord.push(repair(r, "notfixed", t("hm.need.notFixed", { what: categoryLabel(r.category) })));
    }
    if (r.tenant_id !== uid) continue;
    if (r.details_pending && r.job_id == null && (r.status === "submitted" || r.status === "approved")) tenant.push(repair(r, "details", t("hm.need.details"), true));
    if (r.status === "approved" && r.visit_proposed_for && !r.visit_confirmed_at && r.visit_job_id === r.job_id) tenant.push(repair(r, "visit", t("hm.need.visit")));
    else if (askFixed(r, jobs[withJob.indexOf(r)]?.data?.jobStatus)) tenant.push(repair(r, "fixed", t("hm.need.fixed", { what: categoryLabel(r.category) })));
  }
  for (const p of d.people) {
    if (p.side === "landlord" && p.status === "joining") landlord.push({ key: `join-${p.tenancy_id}`, text: t("hm.need.join", { name: p.name }), where: homeName(p.label, p.unit_label), home: p.tenancy_id });
  }
  active.forEach((id, i) => {
    for (const pay of rent[i]?.data?.payments ?? []) {
      if (pay.status === "reported") landlord.push({ key: `pay-${pay.id}`, text: t("hm.need.payment", { name: person(id)?.name ?? t("hm.yourTenant"), amount: money(pay.amount_cents) }), where: placeOf(id), home: id });
    }
    const open = leases[i]?.data?.open;
    if (open && open.status === "draft" && open.change_request) landlord.push({ key: `leasechange-${id}`, text: t("hm.need.leaseChange"), where: placeOf(id), home: id });
  });
  rented.forEach((id, i) => {
    const open = leases[active.length + i]?.data?.open ?? null;
    if (isOpenLease(open) && open.status === "sent") {
      const h = d.homes[i];
      tenant.push({ key: `lease-${id}`, text: t("hm.need.lease"), where: homeName(h.label, h.unit_label), home: id });
    }
  });
  toSettle.forEach((id, i) => {
    const dep = deposits[i]?.data?.deposit;
    if (dep && !dep.settled_at) landlord.push({ key: `deposit-${id}`, text: t("hm.need.deposit", { when: dep.return_by ? dayLabel(dep.return_by) : "" }), where: placeOf(id), home: id });
  });
  const first = (a: HomeNeed, b: HomeNeed) => Number(b.urgent ?? false) - Number(a.urgent ?? false);
  return { tenant: tenant.sort(first), landlord: landlord.sort(first) };
}

/** Takes the page to a home's card and puts the keyboard there. */
export function goToHome(tenancyId: string): boolean {
  const el = document.getElementById(homeAnchor(tenancyId));
  if (!el) return false;
  el.scrollIntoView?.({ block: "start" });
  el.setAttribute("tabindex", "-1");
  el.focus({ preventScroll: true });
  return true;
}

export function NeedsList({ needs }: { needs: HomeNeed[] }) {
  if (needs.length === 0) return null;
  const row = "flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  return (
    <section className="space-y-2" aria-label={t("hm.needsYou")} data-testid="homes-needs">
      <h2 className="px-1 text-ds-13 font-bold uppercase tracking-[0.06em] text-muted-foreground">{t("hm.needsYou")}</h2>
      {needs.map((n) => {
        const words = (
          <>
            <span className="min-w-0">
              <span className={`block font-semibold ${n.urgent ? "text-destructive-ink" : ""}`}>{n.text}</span>
              {n.where && <span className="block text-xs text-muted-foreground">{n.where}</span>}
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          </>
        );
        return n.to ? (
          <Link key={n.key} to={n.to} className={row}>{words}</Link>
        ) : (
          // A card further down this page: a link to its anchor, so it works with no script and reads as a link.
          <a key={n.key} href={`#${homeAnchor(n.home ?? "")}`} className={row} onClick={(e) => { if (goToHome(n.home ?? "")) e.preventDefault(); }}>{words}</a>
        );
      })}
    </section>
  );
}
