// SHO-484. The REAL declutter_notify_strict for Shops SQL proofs: the one writer of every Shops and Declutter bell row.
//
// The proofs used to define a stub that stored the caller's type as given. The real one stores declutter_notice_type's
// answer, so an order notice sent as 'work_status' lands as 'shops_orders', and the stub proved a row nobody ever gets.
// This loads the newest definition of the writer and of everything it calls, from the migrations.
//
// src/test/shopsProofsUseTheRealNotifier.test.ts fails when a Shops proof defines its own again.
import { newestDefinition } from "../../../scripts/declutter/slice3Harness.mjs";

const PARTS = [
  "declutter_notice_link", // SQL functions first: Postgres checks their bodies at CREATE
  "declutter_price_words",
  "declutter_notice_type",
  "declutter_notice_order_link",
  "declutter_notice_names_item",
  "declutter_notify_strict",
];

/**
 * Run after public.notifications and public.profiles exist. is_test_subject is made only when the proof has none of its
 * own (nobody is a test account), because the real one reads auth.users and the fixture lists.
 */
export function realNotifyStrictSql() {
  return `ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS declutter_ref uuid;
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS is_seed boolean NOT NULL DEFAULT false;
DO $own$ BEGIN
  IF to_regprocedure('public.is_test_subject(uuid)') IS NULL THEN
    CREATE FUNCTION public.is_test_subject(p_user_id uuid) RETURNS boolean LANGUAGE sql STABLE AS 'SELECT false';
  END IF;
END $own$;
${PARTS.map((name) => newestDefinition(name).stmt).join("\n")}`;
}
