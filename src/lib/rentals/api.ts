/**
 * Rentals S1 data access (20261017205605). Every write is an RPC; the tables
 * have no client write privilege. Reads go through RLS (landlord, tenant, or
 * admin for the ownership queue) and only work while the 'rentals' switch is
 * on for the member.
 */
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { unwrap } from "@/lib/supabaseResult";
import { isMissingRpcNamed } from "@/lib/missingRpc";
import { report } from "@/lib/errorLogger";
import { loadAdminRpcErrorCopy, rpcErrorMessage } from "@/lib/lifecycleErrors";
import { isStorageObjectPath } from "@/lib/storagePath";
import { IMMUTABLE_OBJECT_CACHE_CONTROL } from "@/lib/storageCacheControl";
import { RENTALS_PROOF_TYPES, RENTALS_REQUEST_PHOTO_TYPES, isAllowedUploadType, unsupportedUploadCopy } from "@/lib/uploadTypes";
import { RentalsCopyError } from "./copy";

type Tables = Database["public"]["Tables"];
/**
 * The rental_properties columns a client may read: every column but
 * ownership_reviewed_by. Which admin checked a landlord's proof is staff-only
 * (owner decision 2026-10-17: the landlord sees "Approved by Louisiana Helpr");
 * the migration grants authenticated exactly these columns, so `select("*")`
 * would be refused. Pinned against the GRANT by src/test/rentalsMaintenance.test.ts.
 */
export const RENTAL_PROPERTY_COLUMNS =
  "id, owner_id, label, street_address, city, zip_code, ownership_status, ownership_proof_path, ownership_submitted_at, ownership_reviewed_at, ownership_review_note, auto_approve_limit_cents, created_at, updated_at, listings_taken_down_at, listings_taken_down_reason";
export type RentalProperty = Omit<Tables["rental_properties"]["Row"], "ownership_reviewed_by">;
export type RentalUnit = Tables["rental_units"]["Row"];
export type MaintenanceRequest = Tables["maintenance_requests"]["Row"];
export type MaintenancePhoto = Tables["maintenance_request_photos"]["Row"];

/** Private bucket: owner-folder writes, owner + admin reads, plus the landlord-photo policy. */
const RENTALS_BUCKET = "user-documents";

/** Each call site names its RPC's words: rpcErrorMessage("<rpc>", e) (rpcErrorCopyCoverage). */
type Words = (e: unknown) => string | null;
const rpcVoid = async (p: PromiseLike<{ error: unknown }>, words: Words) => {
  const { error } = await p;
  if (error) throw new RentalsCopyError(words(error), error);
};
async function rpcValue<T>(p: PromiseLike<{ data: T | null; error: unknown }>, words: Words): Promise<T> {
  const { data, error } = await p;
  if (error) throw new RentalsCopyError(words(error), error);
  if (data == null) throw new Error("empty_response");
  return data;
}

export async function fetchMyProperties(uid: string): Promise<RentalProperty[]> {
  return (unwrap(await supabase.from("rental_properties").select(RENTAL_PROPERTY_COLUMNS).eq("owner_id", uid).order("created_at")) ?? []) as RentalProperty[];
}
/** Admin: the owners' properties under a Homes take-down (the ownership review shows that history, Q2187). */
export async function fetchTakenDownProperties(ownerIds: string[]): Promise<RentalProperty[]> {
  if (ownerIds.length === 0) return [];
  return (unwrap(
    await supabase.from("rental_properties").select(RENTAL_PROPERTY_COLUMNS).in("owner_id", ownerIds).not("listings_taken_down_at", "is", null),
  ) ?? []) as RentalProperty[];
}
/** Admin: a taken-down property (any owner's) at the same normalised address as a property under review (round 4 #2). */
export interface TakedownMatch {
  property_id: string;
  matched_property_id: string;
  matched_label: string;
  matched_street: string;
  matched_city: string;
  matched_zip: string;
  reason: string | null;
  taken_down_at: string;
  same_owner: boolean;
}
/** Admin: which of these properties sit at a taken-down address (asked in chunks of 200, the server's cap). */
export async function fetchTakedownMatches(propertyIds: string[]): Promise<TakedownMatch[]> {
  const out: TakedownMatch[] = [];
  for (let i = 0; i < propertyIds.length; i += 200) {
    const data = unwrap(await supabase.rpc("rentals_admin_takedown_matches", { p_property_ids: propertyIds.slice(i, i + 200) }));
    out.push(...((data ?? []) as unknown as TakedownMatch[]));
  }
  return out;
}
export async function fetchUnits(propertyIds: string[]): Promise<RentalUnit[]> {
  if (propertyIds.length === 0) return [];
  return (unwrap(await supabase.from("rental_units").select("*").in("property_id", propertyIds).order("label")) ?? []) as RentalUnit[];
}
/** A unit's live tenancy rows (landlord only: the query names landlord_id = the caller). */
export type UnitTenancy = Pick<Tables["rental_tenancies"]["Row"], "id" | "unit_id" | "status" | "accepted_at" | "invite_expires_at" | "created_at">;
export async function fetchLiveTenancies(uid: string): Promise<UnitTenancy[]> {
  return (unwrap(
    await supabase
      .from("rental_tenancies")
      .select("id, unit_id, status, accepted_at, invite_expires_at, created_at")
      .eq("landlord_id", uid)
      .in("status", ["invited", "joining", "active"])
      .order("created_at"),
  ) ?? []) as UnitTenancy[];
}
/** The person on the other side of one of my homes (HOM-02): first name and last initial, never more. */
export interface HomePerson {
  tenancy_id: string;
  side: "landlord" | "tenant";
  /** 'joining': they opened the invite and the landlord has not said it is them. */
  status: "joining" | "active" | "ended";
  name: string;
  label: string;
  unit_label: string;
  city: string;
  since: string | null;
}
export async function fetchMyPeople(): Promise<HomePerson[]> {
  const res = await supabase.rpc("rentals_my_people");
  if (res.error && isMissingRpcNamed(res.error, "rentals_my_people")) return [];
  return (unwrap(res) ?? []) as HomePerson[];
}
/** The landlord's answer about who joined: yes opens the home to them, no closes the link for good. */
export const confirmTenant = (tenancyId: string, yes: boolean) =>
  rpcVoid(supabase.rpc("rentals_confirm_tenant", { p_tenancy_id: tenancyId, p_yes: yes }), (e) => rpcErrorMessage("rentals_confirm_tenant", e));

/** What an invite link is, for the member who opened it (HOM-17). A dead link names nothing. */
export type InviteInfo =
  | { state: "dead" }
  | { state: "open" | "waiting" | "joined" | "own"; tenancy_id: string | null; label: string; unit_label: string; city: string; landlord_name: string };
/** null: an older server that can't say. The page then offers Join as it always did. */
export async function fetchInvite(token: string): Promise<InviteInfo | null> {
  const res = await supabase.rpc("rentals_invite", { p_token: token });
  if (res.error && isMissingRpcNamed(res.error, "rentals_invite")) return null;
  return unwrap(res) as unknown as InviteInfo;
}

export interface MyHome {
  tenancy_id: string;
  property_id: string;
  unit_id: string;
  label: string;
  unit_label: string;
  street_address: string;
  city: string;
  zip_code: string;
}
/** Homes I rent: name and address only (rentals_my_homes; the property row is the owner's). */
export async function fetchMyHomes(): Promise<MyHome[]> {
  return (unwrap(await supabase.rpc("rentals_my_homes")) ?? []) as MyHome[];
}
export async function fetchMyRequests(): Promise<MaintenanceRequest[]> {
  return (unwrap(await supabase.from("maintenance_requests").select("*").order("created_at", { ascending: false })) ?? []) as MaintenanceRequest[];
}
export async function fetchRequest(id: string): Promise<MaintenanceRequest | null> {
  return unwrap(await supabase.from("maintenance_requests").select("*").eq("id", id).maybeSingle()) as MaintenanceRequest | null;
}
export async function fetchRequestPhotos(requestId: string): Promise<MaintenancePhoto[]> {
  return (unwrap(await supabase.from("maintenance_request_photos").select("*").eq("request_id", requestId).order("position")) ?? []) as MaintenancePhoto[];
}
export interface RequestJobState {
  jobId: string | null;
  /** booked = funded; paying = a checkout that may still complete; refunding = money going back or contested;
   *  unpaid = open, never funded, no checkout running (cancel it to post again); none = settled (post again). */
  booking: "booked" | "paying" | "refunding" | "unpaid" | "none";
  jobStatus: string | null;
}
/** Q2058: the Helpr's proof photos of the request's booked job (proof-photos bucket paths), for both sides. */
export interface RequestJobPhoto {
  kind: "before" | "after";
  photo_path: string;
}
export async function fetchRequestJobPhotos(requestId: string): Promise<RequestJobPhoto[]> {
  return (unwrap(await supabase.rpc("rentals_request_job_photos", { p_request_id: requestId })) ?? []) as RequestJobPhoto[];
}
/** The linked job's state (rentals_request_job_state): "a job id is set" is not "booked". */
export async function fetchRequestJobState(requestId: string): Promise<RequestJobState> {
  const row = (unwrap(await supabase.rpc("rentals_request_job_state", { p_request_id: requestId })) ?? [])[0];
  return {
    jobId: row?.job_id ?? null,
    booking: (row?.booking as RequestJobState["booking"]) ?? "none",
    jobStatus: row?.job_status ?? null,
  };
}

/** A short-lived link to a private file (proof or request photo) the caller may read. */
export async function signedFileUrl(path: string): Promise<string> {
  // Only a storage path is ever signed (a stored URL is not one): signedUrlOnlyForStoragePaths.
  if (!isStorageObjectPath(path)) throw new Error("not_a_storage_path");
  // unwrap: this is reachable from the admin ownership queue's queryFn, so it throws through the retry policy's path.
  const data = unwrap(await supabase.storage.from(RENTALS_BUCKET).createSignedUrl(path, 600));
  if (!data?.signedUrl) throw new Error("signed_url_missing");
  return data.signedUrl;
}
/** Admin queue: properties waiting for an ownership check (admin RLS). */
export async function fetchPendingOwnership(): Promise<RentalProperty[]> {
  return (unwrap(
    await supabase.from("rental_properties").select(RENTAL_PROPERTY_COLUMNS).eq("ownership_status", "pending_review").order("ownership_submitted_at"),
  ) ?? []) as RentalProperty[];
}

const safeName = (name: string) => (name.replace(/[^A-Za-z0-9._-]/g, "_").slice(-80) || "file");

/**
 * Upload a file into the caller's own folder; returns the storage path.
 * The type is checked against `allowed` (inside user-documents' allowed_mime_types,
 * src/test/uploadMimeParity.test.ts) BEFORE uploading, so a refused type gets words,
 * not a raw storage error. Every key is new (a timestamp or a fresh batch id), so
 * the object never changes: cache it a year (Q655).
 */
async function uploadOwn(path: string, file: File, allowed: readonly string[], formats: string): Promise<string> {
  if (!isAllowedUploadType(file, allowed)) throw new RentalsCopyError(unsupportedUploadCopy(file, formats), new Error("unsupported_type"));
  const { error } = await supabase.storage.from(RENTALS_BUCKET).upload(path, file, {
    upsert: false,
    contentType: file.type,
    cacheControl: IMMUTABLE_OBJECT_CACHE_CONTROL,
  });
  if (error) throw error;
  return path;
}

export const createProperty = (label: string, street: string, city: string, zip: string) =>
  rpcValue(supabase.rpc("rentals_create_property", { p_label: label, p_street_address: street, p_city: city, p_zip_code: zip }), (e) => rpcErrorMessage("rentals_create_property", e));

/** Fix a property (HOM-28). True: the address changed, so its proof has to be sent again. */
export const updateProperty = async (propertyId: string, label: string, street: string, city: string, zip: string): Promise<boolean> => {
  const res = await supabase.rpc("rentals_update_property", { p_property_id: propertyId, p_label: label, p_street_address: street, p_city: city, p_zip_code: zip });
  return rpcValue(Promise.resolve(res), (e) => rpcErrorMessage("rentals_update_property", e));
};
export const removeProperty = (propertyId: string) =>
  rpcVoid(supabase.rpc("rentals_remove_property", { p_property_id: propertyId }), (e) => rpcErrorMessage("rentals_remove_property", e));
export const renameUnit = (unitId: string, label: string) =>
  rpcVoid(supabase.rpc("rentals_rename_unit", { p_unit_id: unitId, p_label: label }), (e) => rpcErrorMessage("rentals_rename_unit", e));
export const removeUnit = (unitId: string) =>
  rpcVoid(supabase.rpc("rentals_remove_unit", { p_unit_id: unitId }), (e) => rpcErrorMessage("rentals_remove_unit", e));

export async function submitOwnershipProof(uid: string, propertyId: string, file: File): Promise<void> {
  const path = await uploadOwn(
    `${uid}/rentals/${propertyId}/${Date.now()}-${safeName(file.name)}`,
    file,
    RENTALS_PROOF_TYPES,
    "a JPEG, PNG or PDF",
  );
  await rpcVoid(supabase.rpc("rentals_submit_ownership_proof", { p_property_id: propertyId, p_storage_path: path }), (e) => rpcErrorMessage("rentals_submit_ownership_proof", e));
}

/**
 * The caller's identity for Homes (rentals_my_identity): verified by ANY route
 * (Stripe Identity, Stripe Connect's check in payout setup, or an admin-approved
 * ID photo: public.is_identity_verified, the one rule), and their ID review.
 */
export interface MyIdentity {
  verified: boolean;
  /** null: never sent an ID photo. */
  idStatus: "pending_review" | "approved" | "rejected" | null;
  reviewNote: string | null;
  submittedAt: string | null;
  reviewedAt: string | null;
}
export async function fetchMyIdentity(): Promise<MyIdentity> {
  const res = await supabase.rpc("rentals_my_identity");
  // Not deployed yet (before 20261019051407): read as not verified and nothing sent, never the screen's load error.
  // Only rentals_my_identity missing counts; one that exists with other arguments is a real bug (Q2190).
  if (res.error && isMissingRpcNamed(res.error, "rentals_my_identity")) {
    return { verified: false, idStatus: null, reviewNote: null, submittedAt: null, reviewedAt: null };
  }
  const row = (unwrap(res) ?? [])[0];
  const s = row?.id_status;
  return {
    verified: row?.verified === true,
    idStatus: s === "pending_review" || s === "approved" || s === "rejected" ? s : null,
    reviewNote: row?.review_note ?? null,
    submittedAt: row?.submitted_at ?? null,
    reviewedAt: row?.reviewed_at ?? null,
  };
}

/**
 * Send a photo of your ID (front; back optional) for an admin's review (owner
 * 2026-10-19: replaces the paid Stripe check; free). Both go into the caller's
 * own private user-documents folder under landlord-id/ (owner + admin read
 * only); the RPC checks the paths and that the files exist.
 */
export async function submitLandlordId(uid: string, front: File, back: File | null): Promise<void> {
  // Photos only (an ID is photographed): the same image list as request photos, inside the bucket's types.
  const stamp = Date.now();
  const uploaded: string[] = [];
  try {
    front = await readableIdPhoto(front);
    back = back && (await readableIdPhoto(back));
    const frontPath = await uploadOwn(`${uid}/landlord-id/${stamp}-front-${safeName(front.name)}`, front, RENTALS_REQUEST_PHOTO_TYPES, "a JPEG, PNG, WebP or HEIC photo");
    uploaded.push(frontPath);
    const backPath = back
      ? await uploadOwn(`${uid}/landlord-id/${stamp}-back-${safeName(back.name)}`, back, RENTALS_REQUEST_PHOTO_TYPES, "a JPEG, PNG, WebP or HEIC photo")
      : null;
    if (backPath) uploaded.push(backPath);
    await rpcVoid(
      supabase.rpc("rentals_submit_landlord_id", { p_front_path: frontPath, p_back_path: backPath as string }),
      (e) => rpcErrorMessage("rentals_submit_landlord_id", e),
    );
  } catch (e) {
    // An ID photo no review names would never reach the 30-day sweep: take it back
    // out now. Best effort; the original refusal is what the landlord sees, and a
    // failed removal is reported (a leftover is Q2202's case).
    if (uploaded.length > 0) {
      const { error: rmErr } = await supabase.storage.from(RENTALS_BUCKET).remove(uploaded);
      if (rmErr) report(rmErr, { tags: { source: "submitLandlordId.cleanup" }, context: { paths: uploaded.length } });
    }
    throw e;
  }
}

/**
 * HOM-29: an iPhone's HEIC is a broken picture on the computer our team reviews an ID on, so it goes up as a JPEG, at a size
 * that keeps the small print sharp. Any other photo is sent as it was picked, and so is a HEIC this phone can't turn into
 * one: the ID step never refuses a photo it took before.
 */
async function readableIdPhoto(f: File): Promise<File> {
  if (!/hei[cf]/i.test(f.type || f.name)) return f;
  try {
    const { cleanListingPhoto } = await import("@/lib/declutter/photos");
    return await cleanListingPhoto(f, 3200, 0.92);
  } catch (e) {
    report(e, { severity: "warning", tags: { source: "submitLandlordId.heic" } });
    return f;
  }
}

/** The landlord_id_reviews columns a client may read (every column but reviewed_by, staff-only). */
const LANDLORD_ID_COLUMNS = "user_id, status, front_path, back_path, submitted_at, reviewed_at, review_note, images_deleted_at, created_at, updated_at";
export type LandlordIdReview = Omit<Tables["landlord_id_reviews"]["Row"], "reviewed_by">;
/** Admin queue: ID photos waiting for a review (admin RLS). */
export async function fetchPendingLandlordIds(): Promise<LandlordIdReview[]> {
  return (unwrap(
    await supabase.from("landlord_id_reviews").select(LANDLORD_ID_COLUMNS).eq("status", "pending_review").order("submitted_at"),
  ) ?? []) as LandlordIdReview[];
}
/** Admin: the current ID review of these landlords (any status), for the ownership queue. */
export async function fetchLandlordIds(userIds: string[]): Promise<LandlordIdReview[]> {
  if (userIds.length === 0) return [];
  return (unwrap(await supabase.from("landlord_id_reviews").select(LANDLORD_ID_COLUMNS).in("user_id", userIds)) ?? []) as LandlordIdReview[];
}
/**
 * Admin-only (approve, or reject with a note); copy in ADMIN_RPC_ERROR_COPY, fetched only on a refusal.
 * `submittedAt` is the submission the admin opened: a newer photo is refused (review_changed).
 */
export async function reviewLandlordId(userId: string, approve: boolean, note: string, submittedAt: string): Promise<void> {
  const res = await supabase.rpc("rentals_admin_review_landlord_id", { p_user_id: userId, p_approve: approve, p_note: note, p_submitted_at: submittedAt });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcVoid(Promise.resolve(res), (e) => admin?.rpcErrorMessage("rentals_admin_review_landlord_id", e) ?? null);
}

/** Admin-only: its copy lives in ADMIN_RPC_ERROR_COPY and is fetched only on a refusal (loadAdminRpcErrorCopy). */
export async function reviewOwnership(propertyId: string, approve: boolean, note: string): Promise<void> {
  const res = await supabase.rpc("rentals_admin_review_property", { p_property_id: propertyId, p_approve: approve, p_note: note });
  const admin = res.error ? await loadAdminRpcErrorCopy() : null;
  return rpcVoid(Promise.resolve(res), (e) => admin?.rpcErrorMessage("rentals_admin_review_property", e) ?? null);
}

export const addUnit = (propertyId: string, label: string) =>
  rpcValue(supabase.rpc("rentals_add_unit", { p_property_id: propertyId, p_label: label }), (e) => rpcErrorMessage("rentals_add_unit", e));

export const setAutoApprove = (propertyId: string, limitCents: number | null) =>
  rpcVoid(supabase.rpc("rentals_set_auto_approve", { p_property_id: propertyId, p_limit_cents: limitCents as number }), (e) => rpcErrorMessage("rentals_set_auto_approve", e));

export const inviteTenant = (unitId: string) => rpcValue(supabase.rpc("rentals_invite_tenant", { p_unit_id: unitId }), (e) => rpcErrorMessage("rentals_invite_tenant", e));

/**
 * Either side: active -> ended (a tenant leaves, or the landlord cuts off a former tenant); invited -> revoked (cancel an unused invite).
 * A live tenancy needs the day the lease ended (HOM-13): the deposit deadline counts from it. An invite has none.
 */
export const endTenancy = (tenancyId: string, leaseEndedOn?: string) =>
  rpcVoid(supabase.rpc("rentals_end_tenancy", { p_tenancy_id: tenancyId, ...(leaseEndedOn ? { p_lease_ended_on: leaseEndedOn } : {}) }), (e) => rpcErrorMessage("rentals_end_tenancy", e));

export const acceptInvite = (token: string) => rpcValue(supabase.rpc("rentals_accept_invite", { p_token: token }), (e) => rpcErrorMessage("rentals_accept_invite", e));

export interface NewRequest {
  tenancyId: string;
  category: string;
  description: string;
  urgency: "emergency" | "soon" | "whenever";
  accessWindows: string;
  petsOnSite: boolean;
  okToEnterAlone: boolean;
  accessNotes: string;
  photos: File[];
}

/**
 * HOM-29: a repair photo as a JPEG with no location in it (the listing photo cleaner, fetched only here). An iPhone's
 * HEIC sent as it was is a broken picture on the landlord's computer, and it carried where it was taken.
 */
async function cleanRequestPhoto(f: File): Promise<File> {
  const { cleanListingPhoto } = await import("@/lib/declutter/photos");
  try {
    return await cleanListingPhoto(f);
  } catch (e) {
    const { ListingPhotoError } = await import("@/lib/declutter/errors");
    throw new RentalsCopyError(e instanceof ListingPhotoError ? e.message : null, e);
  }
}

async function uploadRequestPhotos(uid: string, photos: File[]): Promise<string[]> {
  const picked = photos.slice(0, 10);
  // Check and clean every photo before uploading any, so a refused one leaves no orphan objects behind.
  const refused = picked.find((f) => !isAllowedUploadType(f, RENTALS_REQUEST_PHOTO_TYPES));
  if (refused) throw new RentalsCopyError(unsupportedUploadCopy(refused, "a JPEG, PNG, WebP or HEIC photo"), new Error("unsupported_type"));
  const clean: File[] = [];
  for (const f of picked) clean.push(await cleanRequestPhoto(f));
  const batch = crypto.randomUUID();
  const paths: string[] = [];
  for (const f of clean) {
    paths.push(await uploadOwn(`${uid}/rentals/requests/${batch}/${paths.length}-photo.jpg`, f, RENTALS_REQUEST_PHOTO_TYPES, "a JPEG, PNG, WebP or HEIC photo"));
  }
  return paths;
}

/** What rentals_tell_emergency says went out to the landlord. `phone` = a phone or browser that takes our alerts. */
export interface EmergencyTold {
  at: string;
  app: boolean;
  phone: boolean;
  email: boolean;
}
export function readTold(v: unknown): EmergencyTold | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Record<string, unknown>;
  return { at: typeof o.at === "string" ? o.at : "", app: o.app === true, phone: o.phone === true, email: o.email === true };
}

/** What the landlord reads when an emergency is reported and nothing else is typed yet (the server's own line). */
const EMERGENCY_NO_DETAILS = "Emergency reported. No details yet.";

/**
 * HOM-03: the one tap that tells the landlord. `told` is null when an older server took it (it has no answer to give).
 * The details follow with addRequestDetails.
 */
export async function reportEmergency(uid: string, tenancyId: string, category: string): Promise<{ requestId: string; told: EmergencyTold | null }> {
  const res = await supabase.rpc("rentals_report_emergency", { p_tenancy_id: tenancyId, p_category: category || "other" });
  // Not deployed yet: the full request, with the server's own line for its words, still tells the landlord now.
  if (res.error && isMissingRpcNamed(res.error, "rentals_report_emergency")) {
    const requestId = await fileRequest(uid, {
      tenancyId, category: category || "other", description: EMERGENCY_NO_DETAILS, urgency: "emergency",
      accessWindows: "", petsOnSite: false, okToEnterAlone: false, accessNotes: "", photos: [],
    });
    return { requestId, told: null };
  }
  const data = await rpcValue(Promise.resolve(res), (e) => rpcErrorMessage("rentals_report_emergency", e));
  const row = data as unknown as { request_id?: string; told?: unknown };
  if (!row.request_id) throw new Error("empty_response");
  return { requestId: row.request_id, told: readTold(row.told) };
}

export type RequestDetails = Omit<NewRequest, "tenancyId" | "urgency">;
/** The rest of an emergency the landlord already knows about. */
export async function addRequestDetails(uid: string, requestId: string, r: RequestDetails): Promise<void> {
  const paths = await uploadRequestPhotos(uid, r.photos);
  await rpcVoid(
    supabase.rpc("rentals_add_request_details", {
      p_request_id: requestId,
      p_category: r.category,
      p_description: r.description,
      p_access_windows: r.accessWindows,
      p_pets_on_site: r.petsOnSite,
      p_ok_to_enter_alone: r.okToEnterAlone,
      p_access_notes: r.accessNotes,
      p_photo_paths: paths,
    }),
    (e) => rpcErrorMessage("rentals_add_request_details", e),
  );
}

export async function fileRequest(uid: string, r: NewRequest): Promise<string> {
  const paths = await uploadRequestPhotos(uid, r.photos);
  return rpcValue(
    supabase.rpc("rentals_file_request", {
      p_tenancy_id: r.tenancyId,
      p_category: r.category,
      p_description: r.description,
      p_urgency: r.urgency,
      p_access_windows: r.accessWindows,
      p_pets_on_site: r.petsOnSite,
      p_ok_to_enter_alone: r.okToEnterAlone,
      p_access_notes: r.accessNotes,
      p_photo_paths: paths,
    }), (e) => rpcErrorMessage("rentals_file_request", e)
  );
}

export const approveRequest = (id: string) => rpcVoid(supabase.rpc("rentals_approve_request", { p_request_id: id }), (e) => rpcErrorMessage("rentals_approve_request", e));
export const declineRequest = (id: string, code: string, text: string) =>
  rpcVoid(supabase.rpc("rentals_decline_request", { p_request_id: id, p_reason_code: code, p_reason_text: text }), (e) => rpcErrorMessage("rentals_decline_request", e));
export const withdrawRequest = (id: string) => rpcVoid(supabase.rpc("rentals_withdraw_request", { p_request_id: id }), (e) => rpcErrorMessage("rentals_withdraw_request", e));
/** Cancel the request's open, never-paid job (no checkout running) so the landlord can post again (slice 3). */
export const cancelRequestJob = (requestId: string) =>
  rpcVoid(supabase.rpc("rentals_cancel_request_job", { p_request_id: requestId }), (e) => rpcErrorMessage("rentals_cancel_request_job", e));
/** Visit time (owner Q41): the hired Helpr proposes, the tenant confirms the exact time on file. */
export const proposeVisit = (jobId: string, at: string) =>
  rpcVoid(supabase.rpc("rentals_propose_visit", { p_job_id: jobId, p_at: at }), (e) => rpcErrorMessage("rentals_propose_visit", e));
export const confirmVisit = (requestId: string, at: string) =>
  rpcVoid(supabase.rpc("rentals_confirm_visit", { p_request_id: requestId, p_at: at }), (e) => rpcErrorMessage("rentals_confirm_visit", e));
/** HOM-35: that time doesn't work. The note goes to the Helpr, who offers another. */
export const declineVisit = (requestId: string, at: string, note: string) =>
  rpcVoid(supabase.rpc("rentals_decline_visit", { p_request_id: requestId, p_at: at, p_note: note }), (e) => rpcErrorMessage("rentals_decline_visit", e));
/** HOM-14: the landlord marks a repair done. The tenant is asked if it was fixed. */
export const closeRequest = (requestId: string) =>
  rpcVoid(supabase.rpc("rentals_close_request", { p_request_id: requestId }), (e) => rpcErrorMessage("rentals_close_request", e));
export interface JobVisit {
  requestId: string;
  proposedFor: string | null;
  confirmedAt: string | null;
}
/** The visit for a job, for its Helpr or poster (rentals_visit_for_job). Null when the job came from no request. */
export async function fetchVisitForJob(jobId: string): Promise<JobVisit | null> {
  const row = (unwrap(await supabase.rpc("rentals_visit_for_job", { p_job_id: jobId })) ?? [])[0];
  if (!row) return null;
  return { requestId: row.request_id, proposedFor: row.proposed_for ?? null, confirmedAt: row.confirmed_at ?? null };
}
export const answerFixed = (id: string, fixed: boolean, note: string) =>
  rpcVoid(supabase.rpc("rentals_tenant_answer_fixed", { p_request_id: id, p_fixed: fixed, p_note: note }), (e) => rpcErrorMessage("rentals_tenant_answer_fixed", e));

interface FixedAnswer {
  requestId: string;
  saysFixed: boolean;
  note: string | null;
  answeredAt: string;
  /**
   * Q2069: the answer was given before the landlord's latest revision request (jobs.revision_requested_at), so it is
   * about the work before the rework, not the work now waiting for release.
   */
  beforeRework: boolean;
}
/**
 * The tenant's latest "Was it fixed?" answer on the request this job was
 * posted from, for the landlord's release decision (CompletionChoiceSheet).
 * Landlord only: the query names landlord_id = the caller, and RLS adds the
 * 'rentals' switch. Null when the job came from no request or nobody answered.
 * Display only: it is never wired into release.
 */
export async function fetchFixedAnswerForJob(jobId: string, uid: string): Promise<FixedAnswer | null> {
  const row = unwrap(
    await supabase
      .from("maintenance_requests")
      .select("id, tenant_says_fixed, tenant_fixed_note, tenant_answered_at")
      .eq("job_id", jobId)
      .eq("landlord_id", uid)
      .maybeSingle(),
  ) as Pick<MaintenanceRequest, "id" | "tenant_says_fixed" | "tenant_fixed_note" | "tenant_answered_at"> | null;
  if (!row || row.tenant_says_fixed == null || !row.tenant_answered_at) return null;
  // The poster reads their own job (jobs RLS). A failed read throws, and the card then shows nothing (display only).
  const job = unwrap(await supabase.from("jobs").select("revision_requested_at").eq("id", jobId).maybeSingle()) as { revision_requested_at: string | null } | null;
  const reworkAt = job?.revision_requested_at ? Date.parse(job.revision_requested_at) : NaN;
  const beforeRework = Number.isFinite(reworkAt) && Date.parse(row.tenant_answered_at) < reworkAt;
  return { requestId: row.id, saysFixed: row.tenant_says_fixed, note: row.tenant_fixed_note, answeredAt: row.tenant_answered_at, beforeRework };
}
