/**
 * EVERY SIGN-UP REACHES THE APP ONLY THROUGH AN 18+ BOX (owner, 2026-10-14
 * ~3 PM CT pop-up): Google/Apple sign-ups get the same "I confirm I am 18
 * years of age or older" box an email sign-up ticks on sign-up step 1, and
 * Complete Profile asks NO birthday and NO phone.
 *
 * Before: ProtectedRoute's gate (isProfileComplete) required a birthday from
 * every Google/Apple sign-up, because it never saw step 1's box, and Complete
 * Profile asked a birthday (required) and a phone (optional).
 *
 * The class, built from the app's own inventory:
 *   1. every social provider the app signs in with (SocialProvider in
 *      src/lib/socialAuth.ts) is refused by the gate until the box is on
 *      record (profiles.age_attested_at), and passes once it is; an email
 *      sign-up passes on its provider (complete-signup refuses it without
 *      step 1's box); a pre-2026-10-14 social account that gave a birthday
 *      is not sent back;
 *   2. Complete Profile's consent step (owner 11-14: the one short step a
 *      social sign-up sees before Home, completeProfile/ConsentStep.tsx) shows
 *      the box unticked, no birthday and no phone field, cannot be finished
 *      without the box, and saves the box (age_attested_at) with no phone and
 *      no birthday in the write;
 *   3. the only code that reads or writes age_attested_at is the exact list
 *      below, so a second writer cannot appear without being named here.
 *
 * @mutate src/components/ProtectedRoute.tsx |   return filled(profile.age_attested_at) \|\| filled(profile.date_of_birth); |   return true;
 * @mutate src/pages/auth/completeProfile/ConsentStep.tsx |   const ready = agreed && (adult \|\| !ageBoxShown); |   const ready = agreed;
 * @mutate src/pages/auth/completeProfile/ConsentStep.tsx |             ...(ageBoxShown && !profile?.age_attested_at ? { age_attested_at: nowIso } : {}), |
 * @mutate src/pages/auth/completeProfile/ConsentStep.tsx | <span id="age-confirm-label" className="leading-relaxed">{t("profileGate.ageConfirm")}</span> | <span id="age-confirm-label" className="leading-relaxed"></span>
 * @mutate src/pages/auth/CompleteProfile.tsx |   const ageBoxShown = user?.app_metadata?.provider !== "email"; |   const ageBoxShown = false;
 * @mutate src/pages/auth/CompleteProfile.tsx |   const ageBoxShown = user?.app_metadata?.provider !== "email"; |   const ageBoxShown = true;
 * @mutate src/components/postjob/CityAutocomplete.tsx |         required={required} |         required
 * @mutate src/pages/auth/completeProfile/ConsentStep.tsx | {ageBoxShown ? t("profileGate.agreeLead") : t("signup.agreeLead")} | {t("signup.agreeLead")}
 * @mutate src/pages/auth/CompleteProfile.tsx | <p className="text-center text-ds-13 text-muted-foreground" data-consent-delete=""> | <p className="text-center text-ds-13 text-destructive-ink" data-consent-delete="">
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { walkSource } from "./helpers/walkSource";
import { blankComments } from "./helpers/blankNonCode";
import { isProfileComplete } from "@/components/ProtectedRoute";

const ROOT = process.cwd();

/** The providers the app signs in with, read from its own type. */
function socialProviders(): string[] {
  const src = blankComments(readFileSync(join(ROOT, "src/lib/socialAuth.ts"), "utf8"));
  const m = src.match(/export type SocialProvider\s*=\s*([^;]+);/);
  return m ? [...m[1].matchAll(/"([a-z]+)"/g)].map((x) => x[1]) : [];
}

type GateProfile = Parameters<typeof isProfileComplete>[0];
const filledIn = {
  full_name: "Gee O",
  avatar_url: null,
  date_of_birth: null,
  age_attested_at: null,
  phone: null,
  location: "Abbeville",
  // The Terms record (owner 11-14: a city alone no longer counts as a finished sign-up; review finding 6).
  accepted_terms_at: "2026-10-14T19:00:00Z",
  is_legacy_user: false,
} as GateProfile;

describe("the gate: a social sign-up gets in only through the 18+ box", () => {
  const providers = socialProviders();

  it("reads the social providers from src/lib/socialAuth.ts (cannot pass vacuously)", () => {
    expect(providers.length).toBeGreaterThan(1);
  });

  it.each(providers)("%s: refused without the box, let in with it", (provider) => {
    const user = { app_metadata: { provider } };
    expect(isProfileComplete(filledIn, user)).toBe(false);
    expect(isProfileComplete({ ...filledIn!, age_attested_at: "2026-10-14T20:00:00Z" }, user)).toBe(true);
    // No birthday and no phone needed once the box is on record.
    expect(isProfileComplete({ ...filledIn!, age_attested_at: "2026-10-14T20:00:00Z", date_of_birth: null, phone: null }, user)).toBe(true);
    // A blank stamp is not a tick.
    expect(isProfileComplete({ ...filledIn!, age_attested_at: "  " }, user)).toBe(false);
    // An account that finished Complete Profile before 2026-10-14 gave a birthday.
    expect(isProfileComplete({ ...filledIn!, date_of_birth: "1990-01-01" }, user)).toBe(true);
  });

  it("no session or no provider is never let in without the box", () => {
    expect(isProfileComplete(filledIn, null)).toBe(false);
    expect(isProfileComplete(filledIn, { app_metadata: {} })).toBe(false);
  });

  it("an email sign-up passes on its provider (step 1's box, enforced by complete-signup)", () => {
    expect(isProfileComplete(filledIn, { app_metadata: { provider: "email" } })).toBe(true);
    // ... but only with the Terms record complete-signup writes; a city alone is not it.
    expect(isProfileComplete({ ...filledIn!, accepted_terms_at: null }, { app_metadata: { provider: "email" } })).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Complete Profile, rendered: the box, no birthday, no phone.
// ---------------------------------------------------------------------------
const updates: Array<Record<string, unknown>> = [];
const socialUser = { id: "u-social", email: "gee@example.com", app_metadata: { provider: "google" } as { provider: string }, user_metadata: {} };
const socialProfile = {
  user_id: "u-social",
  full_name: "Gee O",
  phone: null,
  date_of_birth: null,
  age_attested_at: null,
  location: "Abbeville",
  zip_code: "70510",
  bio: null,
  avatar_url: null,
  accepted_terms_at: "2026-10-14T19:00:00Z",
  is_legacy_user: false,
};

vi.mock("@/hooks/useCurrentUser", () => ({
  useCurrentUser: () => ({ user: socialUser, profile: socialProfile, isLoading: false, refresh: async () => {} }),
  // socialUser.app_metadata.provider is switched to "email" by one case below.
}));
vi.mock("@/hooks/useSignOutAction", () => ({ useSignOutAction: () => ({ signingOut: false, signOut: () => {} }) }));
vi.mock("@/hooks/useDeleteAccount", () => ({ useDeleteAccount: () => ({ mutate: () => {}, isPending: false }) }));
vi.mock("@/hooks/useParishForZip", () => ({ useParishForZip: () => ({ parish: "Vermilion", unknownZip: false }), UNKNOWN_ZIP_MESSAGE: "" }));
vi.mock("@/lib/errorLogger", () => ({ report: () => {} }));
vi.mock("@/pages/auth/completeProfile/uploadProfileFiles", () => ({
  uploadProfileFiles: async (_userId: string, _file: unknown, save: (f: { avatarUrl: string | null }) => Promise<unknown>) => ({
    saved: await save({ avatarUrl: null }),
    staleAvatarObjects: [],
  }),
}));
vi.mock("@/integrations/supabase/client", () => {
  const builder = (table: string) => {
    let payload: Record<string, unknown> | null = null;
    const q: Record<string, unknown> = {};
    for (const k of ["select", "eq", "order", "limit", "maybeSingle", "single", "in", "insert"]) q[k] = () => q;
    q.update = (p: Record<string, unknown>) => {
      payload = p;
      if (table === "profiles") updates.push(p);
      return q;
    };
    q.then = (resolve: (v: unknown) => unknown) =>
      resolve(payload ? { data: [{ ...socialProfile, ...payload }], error: null } : { data: null, error: null });
    return q;
  };
  return {
    supabase: {
      rpc: async () => ({ data: null, error: null }),
      from: (table: string) => builder(table),
      auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: socialUser }, error: null }) },
      storage: { from: () => ({ upload: async () => ({ data: null, error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
      functions: { invoke: async () => ({ data: null, error: null }) },
    },
  };
});

import CompleteProfile from "@/pages/auth/CompleteProfile";

/** Owner 11-14: the full form is drawn only on the way to a commitment route, once the consent step is done. */
const TO_POST_JOB = "/complete-profile?next=%2Fpost-job";
function renderPage(entry = "/complete-profile") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[entry]}>
        <CompleteProfile />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe("Complete Profile: the 18+ box, no birthday, no phone", () => {
  it("shows the box unticked and asks no birthday and no phone", () => {
    const { container } = renderPage();
    const box = screen.getByRole("checkbox", { name: /I confirm I am 18 years of age or older/ });
    expect(box).toHaveAttribute("aria-checked", "false");
    expect(container.querySelector("#dob")).toBeNull();
    expect(container.querySelector("#phone")).toBeNull();
    expect(container.querySelector('input[type="tel"]')).toBeNull();
    expect(screen.queryByText(/date of birth/i)).toBeNull();
    expect(screen.queryByText(/^Phone/)).toBeNull();
  });

  // Design audit area 09 M12: 18+ is asked once (the box above, its exact words); the Terms box does not repeat it,
  // and Delete account is a muted "Not for you?" line, not a red button.
  it("says 18+ once, and Delete account is a muted line", () => {
    const { container } = renderPage();
    const step = screen.getByTestId("complete-profile-consent-step");
    expect(step.textContent!.match(/18/g) ?? []).toHaveLength(1);
    expect(screen.getAllByRole("checkbox")).toHaveLength(2);
    const del = container.querySelector("[data-consent-delete]")!;
    expect(del.textContent).toMatch(/^Not for you\? Delete account$/);
    expect(del.className).toContain("text-muted-foreground");
    expect(del.className).not.toMatch(/destructive/);
  });

  it("cannot be finished without the box, and saves it with no phone and no birthday", async () => {
    updates.length = 0;
    renderPage();
    const enter = screen.getByRole("button", { name: /Continue/ });
    // FTU-0024 (audit 12-16): Continue stays tappable; a tap with the box unticked names the box and saves nothing.
    fireEvent.click(enter);
    await new Promise((r) => setTimeout(r, 10));
    expect(updates).toHaveLength(0);

    fireEvent.click(screen.getByRole("checkbox", { name: /I confirm I am 18 years of age or older/ }));
    expect(enter).toBeEnabled();
    fireEvent.click(enter);

    await waitFor(() => expect(updates).toHaveLength(1));
    const saved = updates[0];
    expect(typeof saved.age_attested_at).toBe("string");
    expect(Number.isNaN(Date.parse(String(saved.age_attested_at)))).toBe(false);
    expect(saved).not.toHaveProperty("phone");
    expect(saved).not.toHaveProperty("date_of_birth");
  });

  it("an email sign-up (step 1's box already ticked) is not asked twice", () => {
    // An email account only lands here with a gate field missing: since City
    // left the gate (owner 2026-10-26), that is the name.
    socialUser.app_metadata.provider = "email";
    const name = socialProfile.full_name;
    socialProfile.full_name = "";
    try {
      renderPage(TO_POST_JOB);
      expect(screen.getByRole("button", { name: /^Finish$/ })).toBeInTheDocument(); // the page, not a redirect
      expect(screen.queryByRole("checkbox", { name: /18 years of age or older/ })).toBeNull();
      expect(screen.queryByTestId("complete-profile-consent-step")).toBeNull();
    } finally {
      socialUser.app_metadata.provider = "google";
      socialProfile.full_name = name;
    }
  });
});

// A3-100 (audit 11-01): "City (optional)" was required by the browser (CityAutocomplete hard-coded `required`), so
// "Enter App" stopped at "Please fill out this field." and no save was sent. City is optional (owner 2026-10-26).
describe("Complete Profile: an empty optional City never blocks Enter App", () => {
  it("the City box is not required, and the form is valid and saves with City empty", async () => {
    updates.length = 0;
    const was = { location: socialProfile.location, zip: socialProfile.zip_code, age: socialProfile.age_attested_at, name: socialProfile.full_name };
    socialProfile.full_name = ""; // the full form is drawn for the missing name, on the way to posting
    socialProfile.location = "";
    socialProfile.zip_code = "";
    socialProfile.age_attested_at = "2026-10-14T20:00:00Z" as never; // the consent step is done (owner 11-14)
    try {
      const { container } = renderPage(TO_POST_JOB);
      // FTU-0114 (Q3-35): City, ZIP and About wait behind "Add more (optional)"; open it to reach City.
      fireEvent.click(screen.getByRole("button", { name: "Add more (optional)" }));
      const city = container.querySelector<HTMLInputElement>("#city");
      expect(city).not.toBeNull();
      expect(city!.required).toBe(false);
      expect(city!.validity.valueMissing).toBe(false);
      expect(container.querySelector("form")!.checkValidity()).toBe(true);
      fireEvent.change(container.querySelector("#firstName")!, { target: { value: "Gee" } });
      fireEvent.change(container.querySelector("#lastName")!, { target: { value: "O" } });
      fireEvent.click(screen.getByRole("button", { name: /^Finish$/ }));
      await waitFor(() => expect(updates).toHaveLength(1));
    } finally {
      socialProfile.location = was.location;
      socialProfile.zip_code = was.zip;
      socialProfile.age_attested_at = was.age;
      socialProfile.full_name = was.name;
    }
  });
});

// ---------------------------------------------------------------------------
// The exact list of code that touches the record.
// ---------------------------------------------------------------------------
const TOUCHES_AGE_ATTESTED_AT: Record<string, string> = {
  "src/pages/auth/CompleteProfile.tsx": "the box: reads it to pre-tick the consent step's 18+ box",
  "src/pages/auth/completeProfile/ConsentStep.tsx": "the box: the writer (the consent step, owner 11-14)",
  "src/pages/auth/completeProfile/saveCompletedProfile.ts": "the box: kept on the full form's save (Q806) for a profile that reaches it unattested",
  "src/pages/auth/completeProfile/types.ts": "Complete Profile's update type",
  "src/components/ProtectedRoute.tsx": "the gate: the only reader that lets an account in",
  "src/integrations/supabase/types.ts": "generated column types",
  "src/pages/admin/preview/OnboardingPreviewPage.tsx": "admin preview's sample unfinished profile (null, in the preview's own cache; never written)",
  "supabase/functions/complete-signup/index.ts": "the email sign-up's 18+ tick, saved at account creation like the social paths (one-screen sign-up 11-23)",
};

describe("only the named code touches profiles.age_attested_at", () => {
  const found = new Set<string>();
  for (const dir of ["src", "supabase/functions"]) {
    for (const abs of walkSource([join(ROOT, dir)])) {
      const rel = relative(ROOT, abs);
      if (/\.(test|spec)\.[tj]sx?$/.test(rel) || rel.startsWith("src/test/")) continue;
      if (!/\.(ts|tsx)$/.test(rel)) continue;
      if (/age_attested_at/.test(blankComments(readFileSync(abs, "utf8")))) found.add(rel);
    }
  }

  it("finds the readers and writers from the source (cannot pass vacuously)", () => {
    expect(found.size).toBeGreaterThan(3);
  });

  it("matches the exact list", () => {
    expect([...found].sort()).toEqual(Object.keys(TOUCHES_AGE_ATTESTED_AT).sort());
  });
});
