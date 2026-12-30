/**
 * /rentals, the HOMES section (owner, 2026-10-19): opens on Browse (leftmost);
 * "Renting" holds the homes you rent and "Owning" the properties you own
 * (PropertyCard.tsx), each led by what needs you (homesNeeds.tsx) under status
 * boxes that filter its groups. ?add=1 (the top bar's "+") opens Owning with
 * the add-property form open; ?home=<tenancy> (a notice's link, HOM-16) goes to
 * that home's card. One account, never role-based: everyone sees both lists.
 * Hidden unless the 'rentals' switch is on.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, KeyRound } from "lucide-react";
import { SectionActionPill } from "@/components/ui/SectionActionPill";
import { SectionScreen } from "@/components/sections/SectionScreen";
import { SectionTabs, useSectionTab } from "@/components/sections/SectionTabs";
import { SectionSearchBar } from "@/components/sections/SectionSearchBar";
import { SectionCreateFab } from "@/components/sections/SectionCreateFab";
import { HideSectionCreateFab } from "@/components/sections/createFabHidden";
import { StatusBoxes, useStatusFilter } from "@/components/sections/StatusBoxes";
import { useIsWebDesktop } from "@/hooks/useIsWebDesktop";
import { Button } from "@/components/ui/button";
import { ErrorState } from "@/components/ui/ErrorState";
import { EmptyState } from "@/components/ui/EmptyState";
import { useCurrentUser } from "@/hooks/useCurrentUser";
import { useAgeGate } from "@/hooks/useAgeGate";
import {
  fetchLiveTenancies,
  fetchMyHomes,
  fetchMyIdentity,
  fetchMyPeople,
  fetchMyProperties,
  fetchMyRequests,
  fetchUnits,
  type HomePerson,
  type MaintenanceRequest,
} from "@/lib/rentals/api";
import { homeName, requestStatusLabel, type HomeSide } from "@/lib/rentals/copy";
import { dayLabel, fetchMyEndedDeposits, type EndedDeposit } from "@/lib/rentals/rent";
import { fetchMyListings } from "@/lib/rentals/listings";
import { t, useLanguage } from "@/lib/i18n/language";
import "@/lib/i18n/enHomes";
import "@/lib/i18n/enRentalsGate";
import { homesTabs, HOMES_TAB_VALUES, myHomes, OWN_GROUPS, RENT_GROUPS, requestGroup } from "./homesTabs";
import { goToHome, NeedsList, useHomesNeeds } from "./homesNeeds";
import { HomesSubtitle, RENTALS_ITEM_CARD, RentalsCard, fmtDate, homeAnchor } from "./rentalsUi";
import { MaintenanceRequestForm } from "./MaintenanceRequestForm";
import { RentalsHomeSkeleton } from "./RentalsSkeletons";
import { EndTenancyButton } from "./EndTenancyButton";
import { HomeChatButton } from "./HomeChatButton";
import { HomeTalkFromLink } from "./listings/HomeTalk";
import { RentPanel } from "./RentPanel";
import { DepositPanel } from "./DepositPanel";
import { LeasePanel, SignedLeases } from "./LeasePanel";
import { HomesBrowse } from "./HomesBrowse";
import { PropertyCard } from "./PropertyCard";
import { PropertyForm } from "./PropertyForm";
import { IdStatusNotice, SendForReview, idPhotoNeeded } from "./LandlordIdReview";

function RequestRow({ r, side }: { r: MaintenanceRequest; side: HomeSide }) {
  const urgent = r.urgency === "emergency" ? `${t("hm.emergencyTag")}: ` : "";
  const words = r.details_pending ? t("hm.em.noDetailsYet") : r.description;
  return (
    <Link
      to={`/rentals/requests/${r.id}`}
      className="flex items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <span className="min-w-0">
        <span className="block font-medium truncate" title={`${urgent}${words}`}>
          {urgent}
          {words}
        </span>
        <span className="block text-xs text-muted-foreground">
          {homeName(r.property_label, r.unit_label)} · {fmtDate(r.created_at)}
        </span>
      </span>
      <span className="max-w-[45%] shrink-0 text-right text-xs font-semibold">{requestStatusLabel(r, side)}</span>
    </Link>
  );
}

/** D6: after move-out the live-tenancy card is gone, but the deposit still has to be settled (one month) and the rent record stays open to both sides for 90 days. HOM-32: when the landlord's account is gone, the tenant's own copy, for 3 years. */
function MovedOut({ items, people }: { items: EndedDeposit[]; people: HomePerson[] }) {
  return (
    <>
      {items.map((d) => {
        const who = people.find((p) => p.tenancy_id === d.tenancy_id);
        return (
          <div key={d.tenancy_id} id={homeAnchor(d.tenancy_id)} className={`${RENTALS_ITEM_CARD} scroll-mt-24 space-y-2`} data-testid="moved-out-deposit">
            <p className="font-semibold">
              {homeName(d.label, d.unit_label)} <span className="text-xs font-normal text-muted-foreground">· {t("hm.movedOut")}</span>
            </p>
            {who && (
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>{d.side === "landlord" ? who.name : t("hm.landlordName", { name: who.name })}</span>
                <HomeChatButton tenancyId={d.tenancy_id} name={who.name} />
              </div>
            )}
            {d.kept_until && <p className="rounded-xl bg-muted px-3 py-2 text-xs" data-testid="kept-record">{t("hm.kept", { when: dayLabel(d.kept_until) })}</p>}
            <RentPanel tenancyId={d.tenancy_id} />
            <DepositPanel tenancyId={d.tenancy_id} />
            {/* A kept record's signed lease is under Past leases: its tenancy is gone. */}
            {!d.kept_until && <LeasePanel tenancyId={d.tenancy_id} homeLabel={d.label} />}
          </div>
        );
      })}
    </>
  );
}

export default function RentalsHomeView() {
  useLanguage();
  const [tab, setTab] = useSectionTab(HOMES_TAB_VALUES);
  const desktop = useIsWebDesktop();
  const [params, setParams] = useSearchParams();
  const [rentStatus, toggleRent] = useStatusFilter(RENT_GROUPS);
  const [ownStatus, toggleOwn] = useStatusFilter(OWN_GROUPS);
  const { user } = useCurrentUser();
  const uid = user?.id ?? "";
  const qc = useQueryClient();
  const [adding, setAdding] = useState(() => params.get("add") === "1");
  // The top bar's "+" lands on ?tab=own&add=1: open the form, then drop the flag.
  useEffect(() => {
    if (params.get("add") !== "1") return;
    setAdding(true);
    const next = new URLSearchParams(params);
    next.delete("add");
    setParams(next, { replace: true });
  }, [params, setParams]);
  // Q59: under 18 can't add a property, accept an invite or request a repair
  // (greyed out here; the server refuses too: rentals_assert_member).
  const { underAge } = useAgeGate();
  const data = useQuery({
    queryKey: ["rentals-home", uid],
    enabled: !!uid,
    queryFn: async () => {
      const [properties, homes, requests, tenancies, listings, identity, endedDeposits, people] = await Promise.all([
        fetchMyProperties(uid),
        fetchMyHomes(),
        fetchMyRequests(),
        fetchLiveTenancies(uid),
        fetchMyListings(uid),
        fetchMyIdentity(),
        fetchMyEndedDeposits(),
        fetchMyPeople(),
      ]);
      const units = await fetchUnits(properties.map((p) => p.id));
      return { properties, units, homes, requests, tenancies, listings, identity, endedDeposits, people };
    },
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["rentals-home", uid] });
  const needs = useHomesNeeds(data.data, uid);

  // HOM-16: a notice opens the home it is about. Once per link: scrolling away is the member's own choice after that.
  const home = params.get("home");
  const shownHome = useRef<string | null>(null);
  useEffect(() => {
    if (!home || !data.data || shownHome.current === home) return;
    if (goToHome(home)) shownHome.current = home;
  }, [home, data.data, tab]);

  // The page's own loading state is the gate's frame (RentalsSkeletons.tsx), so nothing moves between them.
  // PHONE (owner 11-08, the Vinted header): Browse's "City or ZIP" row draws itself in the bar (searchSlot) beside the
  // bell and the photo, Renting and Owning are in "My Homes" under the photo too, and "+ Add a property" floats.
  // V-482 (first-time user audit 12-03): the phone shows the same Browse | Renting | Owning tabs row as desktop, under
  // the bar, as Jobs (F152) and Declutter (F153) do since the owner's audit 11-09. It scrolls sideways if it must.
  const tabs = <SectionTabs label={t("nav.homes")} tabs={homesTabs()} value={tab} onChange={setTab} />;
  const phone = desktop ? {} : {
    search: tab === "browse" ? undefined : <SectionSearchBar noun="homes" home="/rentals" />,
    searchSlot: tab === "browse",
    mine: myHomes(needs && { rent: needs.tenant.length, own: needs.landlord.length }),
    // HOM-38: never over a renter's payment form. Browse and Owning are where a property is added.
    fab: tab === "rent" ? undefined : <SectionCreateFab section="homes" text={t("homes.empty.addProperty")} />,
  };
  const subtitle = <HomesSubtitle />; // V-480 (fix queue 12-03 Q3-08): what Homes is, under Browse's title.
  if (tab === "browse") {
    return (
      // ONE search on Browse (the listings' "City or ZIP" row), never Explore's above it (owner 2026-10-21).
      <SectionScreen section="homes" title={t("nav.homes")} subtitle={subtitle} tabs={tabs} globalSearch={false} {...phone}>
        <HomesBrowse />
      </SectionScreen>
    );
  }
  if (!data.isError && !data.data) return <RentalsHomeSkeleton />;
  const d = data.data;
  const mineAsTenant = d ? d.requests.filter((r) => r.tenant_id === uid) : [];
  const landlordOther = d ? d.requests.filter((r) => r.landlord_id === uid && r.status !== "submitted") : [];
  const showOwn = (g: (typeof OWN_GROUPS)[number]) => ownStatus === null || ownStatus === g;
  const tenantNeeds = needs?.tenant ?? [];
  const landlordNeeds = needs?.landlord ?? [];
  const showRepairs = mineAsTenant.filter((r) => rentStatus === null || requestGroup(r) === rentStatus);
  const waitingToJoin = d ? d.people.filter((p) => p.side === "tenant" && p.status === "joining") : [];
  return (
    <SectionScreen section="homes" title={t("nav.homes")} tabs={tabs} globalSearch={desktop} {...phone}>
      {data.isError || !d ? (
        <ErrorState onRetry={() => data.refetch()} />
      ) : (
        <div className="space-y-4">
          {underAge && (
            <p role="status" className="rounded-xl border border-border bg-muted p-3 text-sm">
              {t("hm.underAge")}
            </p>
          )}
          {tab === "rent" && (
          <>
          <StatusBoxes
            boxes={[
              { key: "needs" as const, label: t("hm.needsYou"), count: tenantNeeds.length, hot: true },
              { key: "waiting" as const, label: t("hm.box.waiting"), count: mineAsTenant.filter((r) => requestGroup(r) === "waiting").length },
              { key: "approved" as const, label: t("hm.box.inProgress"), count: mineAsTenant.filter((r) => requestGroup(r) === "approved").length },
              { key: "closed" as const, label: t("hm.box.closed"), count: mineAsTenant.filter((r) => requestGroup(r) === "closed").length },
            ]}
            value={rentStatus}
            onToggle={toggleRent}
          />
          {(rentStatus === null || rentStatus === "needs") && <NeedsList needs={tenantNeeds} />}
          {showRepairs.length > 0 && (
            <RentalsCard title={t("hm.yourRepairs")} bare>
              {showRepairs.map((r) => (
                <RequestRow key={r.id} r={r} side="tenant" />
              ))}
            </RentalsCard>
          )}
          <RentalsCard title={t("hm.homesYouRent")} bare>
            {waitingToJoin.map((p) => (
              <div key={p.tenancy_id} id={homeAnchor(p.tenancy_id)} className={`${RENTALS_ITEM_CARD} scroll-mt-24 space-y-2`} data-testid="waiting-to-join">
                <p className="font-semibold">{homeName(p.label, p.unit_label)}, {p.city}</p>
                <p role="status" className="text-sm">{t("hm.join.waiting", { name: p.name })}</p>
                <EndTenancyButton tenancyId={p.tenancy_id} kind="take-back" onDone={refresh} />
              </div>
            ))}
            {d.homes.length === 0 && waitingToJoin.length === 0 ? (
              <EmptyState
                variant="inline"
                icon={KeyRound}
                title={t("hm.noHome")}
                body={t("hm.noHomeBody")}
                action={
                  <Button asChild size="sm" variant="outline">
                    <Link to="/rentals">{t("hm.browseRent")}</Link>
                  </Button>
                }
              />
            ) : (
              d.homes.map((h) => {
                const landlord = d.people.find((p) => p.tenancy_id === h.tenancy_id);
                return (
                <div key={h.tenancy_id} id={homeAnchor(h.tenancy_id)} className={`${RENTALS_ITEM_CARD} scroll-mt-24 space-y-3`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="block font-semibold">{homeName(h.label, h.unit_label)}</span>
                      <span className="block text-xs text-muted-foreground">{h.street_address}, {h.city} {h.zip_code}</span>
                      {landlord && <span className="block text-xs text-muted-foreground">{t("hm.landlordName", { name: landlord.name })}</span>}
                    </span>
                    <HomeChatButton tenancyId={h.tenancy_id} name={landlord?.name ?? t("hm.yourLandlord")} />
                  </div>
                  <RentPanel tenancyId={h.tenancy_id} />
                  <DepositPanel tenancyId={h.tenancy_id} />
                  <LeasePanel tenancyId={h.tenancy_id} homeLabel={h.label} />
                  {!underAge && (
                    <div className="border-t border-border pt-3">
                      <MaintenanceRequestForm tenancyId={h.tenancy_id} uid={uid} onFiled={refresh} />
                    </div>
                  )}
                  {/* HOM-38: on its own line, away from "Request a repair". */}
                  <div className="border-t border-border pt-3">
                    <EndTenancyButton tenancyId={h.tenancy_id} kind="leave" onDone={refresh} />
                  </div>
                </div>
                );
              })
            )}
            <MovedOut items={d.endedDeposits.filter((x) => x.side === "tenant")} people={d.people} />
          </RentalsCard>
          </>
          )}

          {tab === "own" && (
          <>
          <StatusBoxes
            boxes={[
              { key: "needs", label: t("hm.needsYou"), count: landlordNeeds.length, hot: true },
              { key: "repairs", label: t("hm.box.repairs"), count: landlordOther.length },
              { key: "properties", label: t("hm.box.properties"), count: d.properties.length },
            ]}
            value={ownStatus}
            onToggle={toggleOwn}
          />
          {showOwn("needs") && <NeedsList needs={landlordNeeds} />}
          {showOwn("repairs") && landlordOther.length > 0 && (
            <RentalsCard title={t("hm.earlierRepairs")} bare>
              {landlordOther.map((r) => <RequestRow key={r.id} r={r} side="landlord" />)}
            </RentalsCard>
          )}
          {showOwn("properties") && (
          <RentalsCard
            title={t("hm.propertiesYouOwn")}
            bare
            action={
              !adding && !underAge && d.properties.length > 0 && (
                <SectionActionPill onClick={() => setAdding(true)}>
                  {t("homes.empty.addProperty")}
                </SectionActionPill>
              )
            }
          >
            {(d.properties.length > 0 || d.identity.idStatus !== null) && <IdStatusNotice id={d.identity} />}
            {/* The ID alone, when no property is waiting for its proof (e.g. a new photo after a rejection). */}
            {idPhotoNeeded(d.identity) && d.properties.length > 0
              && !d.properties.some((p) => p.ownership_status === "needs_proof" || p.ownership_status === "rejected") && (
              <div className={RENTALS_ITEM_CARD}>
                <SendForReview uid={uid} propertyId={null} needsId needsProof={false} onSent={refresh} />
              </div>
            )}
            {adding && !underAge && (
              <div className={RENTALS_ITEM_CARD}>
              <PropertyForm
                onCancel={() => setAdding(false)}
                onDone={() => {
                  setAdding(false);
                  refresh();
                }}
              />
              </div>
            )}
            {d.properties.length === 0 && !adding && (
              <EmptyState
                variant="inline"
                icon={Building2}
                title={t("hm.ownRental")}
                body={t("hm.ownRentalBody")}
                action={
                  !underAge && (
                    <>
                      <HideSectionCreateFab />
                      <Button type="button" size="sm" onClick={() => setAdding(true)}>
                        {t("homes.empty.addProperty")}
                      </Button>
                    </>
                  )
                }
              />
            )}
            {d.properties.map((p) => (
              <PropertyCard
                key={p.id}
                p={p}
                uid={uid}
                units={d.units.filter((u) => u.property_id === p.id)}
                tenancies={d.tenancies}
                people={d.people}
                listings={d.listings}
                onChange={refresh}
                identity={d.identity}
              />
            ))}
            <MovedOut items={d.endedDeposits.filter((x) => x.side === "landlord")} people={d.people} />
          </RentalsCard>
          )}
          </>
          )}

          {/* Signed leases whose tenancy is no longer on this screen (ended, or deleted): both people keep them,
              each on their own tab (Renting: as the tenant; Owning: as the landlord). */}
          {(tab === "rent" || tab === "own") && (
            <SignedLeases
              side={tab === "rent" ? "tenant" : "landlord"}
              shownTenancyIds={
                new Set([
                  ...d.homes.map((h) => h.tenancy_id),
                  ...d.tenancies.filter((x) => x.status === "active").map((x) => x.id),
                  ...d.endedDeposits.filter((x) => !x.kept_until).map((x) => x.tenancy_id),
                ])
              }
            />
          )}
        </div>
      )}
      <HomeTalkFromLink param="home_talk" />
    </SectionScreen>
  );
}
