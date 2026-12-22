-- FTU-0361 (first-time-user audit): a pet care job told a Helpr nothing about the pets until they were hired, so they
-- could not judge the job. get_job_pets stays for the poster and the hired Helpr only.
--
-- What this does: NEW public.get_job_pet_summary(p_job_id) -> species, breed, weight for each pet on a job the caller
-- can see in Browse. Nothing else about the pet: no name, photo, age, markings, vet, medical, behaviour or feeding
-- notes, no owner id. The breed is typed by the owner, so a phone number or email in it is masked and it is cut to 40.
-- "Can see in Browse" is public.open_jobs_browse itself (open, unexpired, not blocked, not banned), never a copy of it.
-- Signed-in members only: with no account a job shows its title, town, pay and date (F268a).
-- Replay-safe: CREATE OR REPLACE. Proof: src/test/pglite/jobPetSummary.pglite.mjs (3x replay).

CREATE OR REPLACE FUNCTION public.get_job_pet_summary(p_job_id uuid)
RETURNS TABLE(species text, breed text, weight_lbs numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $fn$
  SELECT p.species::text,
         NULLIF(left(btrim(public.mask_guest_contact(p.breed)), 40), ''),
         p.weight_lbs::numeric
    FROM public.job_pets jp
    JOIN public.pet_profiles p ON p.id = jp.pet_id
   WHERE jp.job_id = p_job_id
     AND (SELECT auth.uid()) IS NOT NULL
     AND EXISTS (SELECT 1 FROM public.open_jobs_browse b WHERE b.id = p_job_id)
   ORDER BY p.species, p.weight_lbs DESC NULLS LAST, p.id
   LIMIT 20
$fn$;
REVOKE ALL ON FUNCTION public.get_job_pet_summary(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_job_pet_summary(uuid) TO authenticated, service_role;
COMMENT ON FUNCTION public.get_job_pet_summary(uuid) IS 'FTU-0361: species, breed and weight of the pets on a job the caller can see in Browse. Never a name, photo, vet or care note.';
