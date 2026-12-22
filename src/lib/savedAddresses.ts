import { supabase } from "@/integrations/supabase/client";
import { unwrap } from "@/lib/supabaseResult";
import { unwrapMutation } from "@/lib/mutationResult";
import { isNotDeployedYet } from "@/lib/notDeployedYet";

/**
 * V-324: the addresses a member keeps in Settings (public.saved_addresses, 20261222070201). Only the member can read or
 * change them. Post a job offers the first one saved before the places of earlier jobs (useSavedJobAddress).
 */
export interface SettingsAddress {
  id: string;
  street: string;
  city: string;
  zip: string;
}

/** The server's own limit (saved_addresses_cap), and how many places Post a job offers. */
export const SAVED_ADDRESSES_MAX = 4;

/** The key useSavedJobAddress reads under too, so one change refreshes Settings and Post a job. */
export const savedAddressesKey = (uid: string | null | undefined) => ["post-job-saved-address", uid ?? null, "settings"] as const;

/** First saved first. A database without the table yet (the web went out before the migration) has none. */
export async function readSavedAddresses(uid: string): Promise<SettingsAddress[]> {
  const res = await supabase
    .from("saved_addresses")
    .select("id, street, city, zip")
    .eq("user_id", uid)
    .order("created_at", { ascending: true })
    .limit(SAVED_ADDRESSES_MAX);
  if (isNotDeployedYet(res.error)) return [];
  return unwrap(res) ?? [];
}

type AddressFields = Omit<SettingsAddress, "id">;
const clean = (a: AddressFields): AddressFields => ({
  street: a.street.trim(),
  city: a.city.trim(),
  zip: a.zip.replace(/\D/g, "").slice(0, 5),
});

export async function saveAddress(uid: string, id: string | null, fields: AddressFields): Promise<void> {
  const row = clean(fields);
  const res = id
    ? await supabase.from("saved_addresses").update(row).eq("id", id).select("id")
    : await supabase.from("saved_addresses").insert({ user_id: uid, ...row }).select("id");
  unwrapMutation(res, { action: "save this address" });
}

export async function removeAddress(id: string): Promise<void> {
  unwrapMutation(await supabase.from("saved_addresses").delete().eq("id", id).select("id"), { action: "remove this address" });
}
