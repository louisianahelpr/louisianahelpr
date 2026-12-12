-- OWN-10 (owner 2026-12-11 "Everything for declutter should be on for everyone", relayed by the lead: a Declutter
-- buyer may have a small item shipped to any US address; the seller still ships from Louisiana).
--
-- Spec decision 3 (docs/specs/shipping-draft.md, 2026-10-20) was "Louisiana addresses only", enforced three ways:
-- ship-rates (shipToFromBody), and the ship_to CHECKs on public.shipping_quotes (20261030012052) and public.shipments
-- (20261020024605). This migration moves the two CHECKs to the 50 states and DC, the same set as
-- supabase/functions/_shared/easypostRates.ts and src/lib/shipping/policy.ts US_SHIP_STATES
-- (src/test/shipAnyUsAddress.test.ts keeps the three equal).
--   * shipping_quotes is Declutter only (ship-rates is its one writer): any state in the set + a 5-digit ZIP.
--   * shipments also has a shop_order_id column. Shops is NOT part of this change: a Shops shipment keeps the Louisiana
--     ZIP rule exactly as before; a Declutter shipment takes the US rule. A redacted address (account deletion keeps
--     only the ZIP, 20261020024605) still passes for either.
-- COALESCE(.., false) as before: a CHECK that evaluates to NULL passes, so a missing state or ZIP must be refused.
-- Prod read 2026-12-11 (SELECT count(*)): 0 rows in shipping_quotes and 0 in shipments, so the new CHECKs validate at once.
-- Replay-safe: DROP CONSTRAINT IF EXISTS before each ADD; touches nothing else.

ALTER TABLE public.shipping_quotes DROP CONSTRAINT IF EXISTS shipping_quotes_ship_to_check;
ALTER TABLE public.shipping_quotes ADD CONSTRAINT shipping_quotes_ship_to_check CHECK (
  jsonb_typeof(ship_to) = 'object'
  AND COALESCE(ship_to ->> 'zip' ~ '^[0-9]{5}(-[0-9]{4})?$' AND ship_to ->> 'zip' !~ '^00000', false)
  AND COALESCE(ship_to ->> 'state' = ANY (ARRAY[
    'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME',
    'MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI',
    'SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY']), false)
  AND pg_column_size(ship_to) <= 2048);

ALTER TABLE public.shipments DROP CONSTRAINT IF EXISTS shipments_ship_to_check;
ALTER TABLE public.shipments ADD CONSTRAINT shipments_ship_to_check CHECK (
  jsonb_typeof(ship_to) = 'object'
  AND (
    COALESCE(ship_to -> 'redacted' = 'true'::jsonb, false)
    OR (shop_order_id IS NOT NULL
        AND COALESCE(ship_to ->> 'zip' ~ '^(70[013-8]|71[0-4])[0-9]{2}(-[0-9]{4})?$', false))
    OR (shop_order_id IS NULL
        AND COALESCE(ship_to ->> 'zip' ~ '^[0-9]{5}(-[0-9]{4})?$' AND ship_to ->> 'zip' !~ '^00000', false)
        AND COALESCE(ship_to ->> 'state' = ANY (ARRAY[
          'AL','AK','AZ','AR','CA','CO','CT','DE','DC','FL','GA','HI','ID','IL','IN','IA','KS','KY','LA','ME',
          'MD','MA','MI','MN','MS','MO','MT','NE','NV','NH','NJ','NM','NY','NC','ND','OH','OK','OR','PA','RI',
          'SC','SD','TN','TX','UT','VT','VA','WA','WV','WI','WY']), false))
  )
  AND pg_column_size(ship_to) <= 2048);
