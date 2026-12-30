/**
 * HOM-10 (owner yes 2026-12-30): every adult a lease names signs in their own account, and it counts as signed only then.
 * The server's half (who may sign, once each, the last one makes it signed) is src/test/pglite/homesLaw1230.pglite.mjs.
 * Here: the form reads the same adults as the server, and each screen says who signed and who hasn't.
 *
 * @mutate src/lib/rentals/leaseAdults.ts |     if (/^(jr\|sr\|ii\|iii\|iv\|esq)\.?$/i.test(name) && out.length > 0) out[out.length - 1] += ` ${name}`;\n    else out.push(name); |     out.push(name);
 * @mutate src/components/rentals/LeasePanel.tsx |         ) : open.you_signed ? ( |         ) : false ? (
 * @mutate src/components/rentals/LeasePanel.tsx | t(waiting.length > 1 ? "hm.lease.youSignedToast" : "hm.lease.signedToast") | t("hm.lease.signedToast")
 * @mutate src/components/rentals/LeasePanel.tsx |           !isOpenLease(open) && r.on_lease_with ? ( |           false ? (
 * @mutate src/components/rentals/LeaseEditor.tsx |  \|\| notAll !== null \|\| name.trim() |  \|\| name.trim()
 * @mutate src/components/rentals/LeaseSigned.tsx | tenantSignatures(l).length > 1 ? "hm.lease.signedByAll" : "hm.lease.signedByBoth" | "hm.lease.signedByBoth"
 * @mutate src/lib/rentals/leasePdf.ts |   for (const x of input.tenants) row("Tenant", x.name, x.at); |   row("Tenant", input.tenants[0].name, input.tenants[0].at);
 * @mutate supabase/migrations/20261230171104_rentals_every_adult_signs.sql | CREATE OR REPLACE FUNCTION public.rentals_lease_drop_orphan()\n RETURNS trigger\n LANGUAGE plpgsql\n SECURITY DEFINER\n | CREATE OR REPLACE FUNCTION public.rentals_lease_drop_orphan()\n RETURNS trigger\n LANGUAGE plpgsql\n
 * @mutate supabase/migrations/20261230171104_rentals_every_adult_signs.sql | CREATE OR REPLACE FUNCTION public.rentals_lease_tenancy_ended()\n RETURNS trigger\n LANGUAGE plpgsql\n SECURITY DEFINER\n | CREATE OR REPLACE FUNCTION public.rentals_lease_tenancy_ended()\n RETURNS trigger\n LANGUAGE plpgsql\n
 * @mutate supabase/functions/_shared/noticeEs.ts | We saved it as a draft with a tenant who is still there. | We saved it as a draft.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { LeaseRecord, OpenLease, SignedLease } from "@/lib/rentals/lease";
import { effectiveDefs } from "../helpers/effectiveFunctionDefs";
import { blankSqlComments } from "../helpers/blankNonCode";
import { readdirSync } from "../helpers/trackedFiles";
import { noticeInSpanish } from "@/lib/i18n/noticeEs";

const state: { rec: LeaseRecord } = { rec: undefined as unknown as LeaseRecord };
const signLease = vi.fn(async (..._a: unknown[]) => undefined);
const toast = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: Object.assign(toast, { error: vi.fn() }) }));
vi.mock("@/lib/rentals/lease", async (orig) => ({
  ...(await orig<typeof import("@/lib/rentals/lease")>()),
  fetchLease: async () => state.rec,
  fetchMyLeases: async () => [],
  signLease: (...a: unknown[]) => signLease(...a),
  saveLeaseDraft: async () => "L1",
}));

import { LeasePanel } from "@/components/rentals/LeasePanel";
import { leaseSections } from "@/lib/rentals/lease";
import { adultsAreClear, leaseAdults, nameKey } from "@/lib/rentals/leaseAdults";
import { buildLeasePdf } from "@/lib/rentals/leasePdf";
import { cleanLeaseFields, initialLeaseFields, leaseSha256, leaseText, type LeaseFields } from "@/lib/rentals/leaseTemplate";

const V = "la-2026-10-14";
const NAMES = "Sam Renter, Alex Roommate";
const FULL: LeaseFields = {
  ...initialLeaseFields(), lease_date: "2026-10-20", landlord_name: "Dana Landlord", tenant_names: NAMES, home_address: "123 Oak St, Lafayette, LA 70501",
  home_type: "house", bedrooms: "3", bathrooms: "2", home_includes: "yard", term_kind: "monthly", start_date: "2026-11-01", rent_amount: "1200", pay_methods: "Zelle", payee: "Dana",
  first_rent_amount: "1200", late_fee: "50", late_fee_cap: "$100", deposit_amount: "1200", tenant_utilities: "electric", occupants: "none", guest_days_six_months: "30",
  emergency_contact: "Pat, 337-555-0100", appliances: "stove", pest_control: "Landlord", detector_locations: "hall", key_count: "2", key_cost: "25", landlord_contact: "d@example.com",
  tenant_contact: "337-555-0101", landlord_address: "PO Box 1", insurance: "recommended", holdover_amount: "$40 per day", foreclosure: "none", flood_zone: "No", flooded_before: "No", mold: "No",
};
const clean = cleanLeaseFields(FULL);
const open = async (o: Partial<OpenLease> = {}): Promise<OpenLease> => ({
  id: "L1", status: "sent", template_version: V, fields: clean, change_request: null, body_sha256: await leaseSha256(leaseText(leaseSections(V, clean) ?? [])),
  landlord_signed_name: "Dana Landlord", landlord_signed_at: "2026-10-20T15:00:00Z", sent_at: "2026-10-20T15:00:00Z", updated_at: "2026-10-20T15:00:00Z",
  adults: ["Sam Renter", "Alex Roommate"], signed_by: [], you_signed: false, ...o,
});
const rec = (o: Partial<LeaseRecord>): LeaseRecord => ({ side: "tenant", tenancy_status: "active", can_edit: false, open: null, signed: [], ...o });
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <LeasePanel tenancyId="t1" homeLabel="Oak house" />
    </QueryClientProvider>,
  );
const SAM = { name: "Sam Renter", at: "2026-10-21T15:00:00Z" };

beforeEach(() => {
  signLease.mockClear();
  toast.mockClear();
});

describe("the adults a lease names", () => {
  it("are read the way the server reads them (the same names as the database proof)", () => {
    const proof = readFileSync(resolve(process.cwd(), "src/test/pglite/homesLaw1230.pglite.mjs"), "utf8").split("const READ = [")[1].split("];")[0];
    const cases = [...proof.matchAll(/\["([^"]*)", "([^"]*)"\]/g)].map((m) => [m[1], m[2]]);
    expect(cases.length).toBeGreaterThan(6);
    for (const [typed, want] of cases) expect(leaseAdults(typed).join(" + "), typed).toBe(want);
  });

  it("the two rules are the same text: what splits names, what belongs to the one before, what makes two alike", () => {
    const defs = effectiveDefs(resolve(process.cwd(), "supabase/migrations"));
    const ts = readFileSync(resolve(process.cwd(), "src/lib/rentals/leaseAdults.ts"), "utf8");
    expect(defs.get("rentals_lease_adults")?.stmt).toContain("'[,;&/\\n]|\\s(?:and|y)\\s', 'i'");
    expect(ts).toContain("/[,;&/\\n]|\\s(?:and|y)\\s/i");
    expect(defs.get("rentals_lease_adults")?.stmt).toContain("'^(jr|sr|ii|iii|iv|esq)\\.?$'");
    expect(ts).toContain("/^(jr|sr|ii|iii|iv|esq)\\.?$/i");
    expect(defs.get("rentals_name_key")?.stmt).toContain("'[^A-Za-z0-9]', '', 'g'");
    expect(nameKey(" Sam  Renter, Jr.")).toBe("samrenterjr");
  });

  it("two of them: each once, first and last name; one: any name", () => {
    expect(["Cher", "", NAMES].map(adultsAreClear)).toEqual([true, true, true]);
    expect(["Sam and Alex Renter", "Sam Renter, SAM RENTER"].map(adultsAreClear)).toEqual([false, false]);
  });
});

describe("the lease card says who signed and who hasn't", () => {
  it("a tenant is told everyone signs, signs with their own name, and is not told the lease is signed", async () => {
    state.rec = rec({ open: await open() });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Read and sign" }));
    expect((await screen.findByTestId("lease-each-adult")).textContent).toContain("Sam Renter, Alex Roommate");
    fireEvent.click(screen.getByLabelText("I agree to sign electronically"));
    fireEvent.change(screen.getByLabelText("Type your full name to sign"), { target: { value: "Sam Renter" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign the lease" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("You signed. The others on the lease still have to sign."));
    expect(signLease.mock.calls[0][2]).toBe("Sam Renter");
  });

  it("the last one to sign is told the lease is signed", async () => {
    state.rec = rec({ open: await open({ signed_by: [SAM] }) });
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Read and sign" }));
    fireEvent.click(await screen.findByLabelText("I agree to sign electronically"));
    fireEvent.change(screen.getByLabelText("Type your full name to sign"), { target: { value: "Alex Roommate" } });
    fireEvent.click(screen.getByRole("button", { name: "Sign the lease" }));
    await waitFor(() => expect(toast).toHaveBeenCalledWith("Lease signed. You both can download it any time."));
  });

  it("someone who signed waits for the others, with nothing left to press", async () => {
    state.rec = rec({ open: await open({ signed_by: [SAM], you_signed: true }) });
    show();
    expect((await screen.findByTestId("lease-waiting-others")).textContent).toContain("Waiting for: Alex Roommate.");
    expect(screen.queryByRole("button", { name: "Read and sign" })).toBeNull();
    expect(screen.queryByTestId("lease-signed")).toBeNull();
  });

  it("the landlord reads who is left, and on a housemate's card that they are on this lease", async () => {
    state.rec = rec({ side: "landlord", can_edit: true, adults_here: 2, open: await open({ signed_by: [SAM] }) });
    const { unmount } = show();
    expect(await screen.findByText(/It counts as signed once every adult signs\. Waiting for: Alex Roommate\./)).toBeTruthy();
    unmount();
    state.rec = rec({ side: "landlord", can_edit: true, adults_here: 2, on_lease_with: { sent_at: "2026-10-20T15:00:00Z", adults: ["Sam Renter", "Alex Roommate"] } });
    show();
    expect((await screen.findByTestId("lease-on-another-card")).textContent).toContain("Sam Renter, Alex Roommate");
    expect(screen.queryByRole("button", { name: "Write the lease" })).toBeNull();
  });

  it("the landlord can't sign and send a lease for an adult who hasn't joined, and is told what to do", async () => {
    const draft = await open({ status: "draft", body_sha256: null, landlord_signed_name: null, landlord_signed_at: null, sent_at: null });
    const walk = async (here: number) => {
      state.rec = rec({ side: "landlord", can_edit: true, adults_here: here, open: draft });
      const view = show();
      fireEvent.click(await screen.findByRole("button", { name: "Continue" }));
      const said = screen.getByTestId("lease-adults").textContent;
      for (let i = 0; i < 7; i++) {
        const step = Number(/^Step (\d+)/.exec(screen.getByText(/^Step \d/).textContent ?? "")?.[1]);
        fireEvent.click(screen.getByRole("button", { name: i === 6 ? "Save and read it" : "Save and next" }));
        // The next step (or, after the last, the place to sign) is on screen.
        if (i < 6) await screen.findByText(new RegExp(`^Step ${step + 1}\\b`));
        else await screen.findByLabelText("Type your full name to sign");
      }
      fireEvent.change(screen.getByLabelText("Type your full name to sign"), { target: { value: "Dana Landlord" } });
      fireEvent.click(screen.getByLabelText("I agree to sign electronically"));
      const off = (screen.getByRole("button", { name: "Sign and send" }) as HTMLButtonElement).disabled;
      view.unmount();
      return { said, off };
    };
    expect(await walk(1)).toEqual({ said: "Each adult on the lease signs in their own account. Invite everyone it names to this home first.", off: true });
    expect(await walk(2)).toEqual({ said: "Each of them signs in their own account: Sam Renter, Alex Roommate. The lease counts as signed once everyone has.", off: false });
  });

  it("a signed lease and its PDF carry every signature", async () => {
    const signed: SignedLease = {
      id: "S1", tenancy_id: "t1", side: "tenant", home_label: "Oak house", template_version: V, fields: clean, body_sha256: "a".repeat(64), landlord_signed_name: "Dana Landlord",
      landlord_signed_at: "2026-10-20T15:00:00Z", tenant_signed_name: "Sam Renter", tenant_signed_at: SAM.at, sent_at: "2026-10-20T15:00:00Z", signed_at: "2026-10-23T15:00:00Z",
      tenants: [SAM, { name: "Alex Roommate", at: "2026-10-23T15:00:00Z" }],
    };
    state.rec = rec({ signed: [signed] });
    show();
    expect((await screen.findByTestId("lease-signed")).textContent).toContain("Signed by everyone on Oct 23, 2026");
    const file = await buildLeasePdf({ sections: [{ heading: "1. Parties", paragraphs: ["x"] }], bodySha256: signed.body_sha256, landlordSignedName: "Dana Landlord",
      landlordSignedAt: signed.landlord_signed_at, tenants: signed.tenants ?? [], homeLabel: "Oak house" });
    const text = Buffer.from(file.base64, "base64").toString("latin1");
    for (const who of ["Dana Landlord", "Sam Renter", "Alex Roommate"]) expect(text, who).toContain(`/s/ ${who}`);
    expect(file.fileName).toBe("lease-oak-house-2026-10-23.pdf");
  });
});

describe("when someone on a lease goes", () => {
  const DIR = resolve(process.cwd(), "supabase/migrations");
  const defs = effectiveDefs(DIR);

  // Production is Postgres 17: an AFTER trigger set off by a foreign key runs as the role that deleted the account, which has
  // no rights on these tables, so the whole deletion fails. The database proof deletes accounts as that role.
  it("every AFTER trigger on a Homes table runs with its owner's rights, so an account can be deleted", () => {
    const used = new Set<string>();
    for (const f of readdirSync(DIR).filter((x) => x.endsWith(".sql"))) {
      const raw = readFileSync(resolve(DIR, f), "utf8");
      if (!raw.includes("rental_")) continue;
      for (const m of blankSqlComments(raw).matchAll(/CREATE\s+(?:OR\s+REPLACE\s+)?(?:CONSTRAINT\s+)?TRIGGER\s+\w+\s+AFTER\s[^;]*?\sON\s+(?:public\.)?rental\w*\s[^;]*?EXECUTE\s+(?:FUNCTION|PROCEDURE)\s+(?:public\.)?(\w+)/gi)) used.add(m[1]);
    }
    expect([...used]).toEqual(expect.arrayContaining(["rentals_lease_drop_orphan", "rentals_lease_tenancy_ended", "rentals_lease_signer_left"]));
    const header = (fn: string) => blankSqlComments(defs.get(fn)?.stmt ?? "").split(/AS\s+\$/)[0];
    expect([...used].filter((fn) => !/SECURITY\s+DEFINER/i.test(header(fn)) || !/SET\s+search_path/i.test(header(fn)))).toEqual([]);
  });

  it("what the landlord and the other tenants are told when the card's tenant leaves reads in Spanish", () => {
    const told = [...blankSqlComments(defs.get("rentals_lease_card_tenant_left")?.stmt ?? "").matchAll(/'([A-Z][^']{8,})'/g)].map((m) => m[1]);
    expect(told.length).toBe(6);
    expect(told.filter((t) => noticeInSpanish(t) === t)).toEqual([]);
  });
});
