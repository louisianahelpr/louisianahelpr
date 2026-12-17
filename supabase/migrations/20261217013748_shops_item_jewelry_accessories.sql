-- SHO-147 (deep audit 12-03): two common maker types for "Made by me". Jewelry (Mardi Gras and beaded jewelry
-- included) and bags/accessories had to be listed under Crafts. Both are new goods the maker made, so they take the
-- same "made" rules (made_by_me, new_not_used, not_for_children, not_skin_product, not_banned) and the same tax as
-- the other made types (tax_kind NULL: tangible goods). Positions follow art (105).
-- Replay-safe: ON CONFLICT (slug) DO NOTHING. Guarded so a replay before shop_item_subtypes exists is a no-op.
DO $mig$
BEGIN
  IF to_regclass('public.shop_item_subtypes') IS NULL THEN
    RETURN;
  END IF;
  INSERT INTO public.shop_item_subtypes (slug, kind, label, position, tax_kind) VALUES
    ('jewelry', 'made', 'Jewelry', 106, NULL),
    ('accessories', 'made', 'Bags and accessories', 107, NULL)
  ON CONFLICT (slug) DO NOTHING;
END
$mig$;
