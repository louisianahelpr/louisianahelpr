-- HOM-12 (homes audit 12-27; owner yes 2026-12-30): the fair housing word check catches the plain ways around it, in
-- English and Spanish, and stops flagging a white family room.
--
-- WHAT WAS WRONG
--   "Adults preferred", "Not suitable for children", "Must speak English", "God-fearing tenant", "No ESA or service dogs",
--   "childless couple" and "Solo adultos, no niños" went live. "Bright white family room with new floors" was refused as
--   race. Nothing in Spanish was read at all.
--
-- THE LAW, read on 2026-12-30
--   42 U.S.C. 3604(c) (law.cornell.edu): no notice, statement or advertisement for a sale or rental "that indicates any
--   preference, limitation, or discrimination based on race, color, religion, sex, handicap, familial status, or
--   national origin". 3604(f)(3)(B): refusing a reasonable accommodation in rules (an assistance animal) discriminates.
--   La. R.S. 51:2606(A)(3) (legis.la.gov, as amended by Acts 2025, No. 100): the same, with military status and natural,
--   protective, or cultural hairstyle.
--   Neither names housing vouchers: flagging "no Section 8" is the owner's own rule (Q61), kept here with the same meaning
--   said the other way round ("Section 8 not accepted").
--
-- FIX
--   rentals_listing_wording_flags reads the text without accents, first drops white or black said of a ROOM or a piece of
--   furniture by its whole name ("white family room", "black family sofa"; never "white family area"), then looks for each
--   kind of phrase in both languages. The phrase names it answers are the same, so a listing saved before keeps its flags' meaning. "One language only" is not new: it
--   is still answered as 'english only'.
--   homes_sale_wording_flags (Buy) starts from this function, so a sale listing gets the same check.
--
-- What it does NOT do: judge a listing already live (it is read again at its next save or renewal), or send doubtful words
-- to a person. MONEY: none. AUTHZ: server-only, unchanged. REPLAY-SAFE: applied 3x.
-- Proof: src/test/pglite/homesLaw1230.pglite.mjs (SKIP=fair_housing red).

CREATE OR REPLACE FUNCTION public.rentals_listing_wording_flags(p_text text)
RETURNS text[]
LANGUAGE sql
IMMUTABLE
SET search_path TO 'public', 'pg_temp'
AS $fn$
  WITH said AS (
    -- Lower case, no accents, curly quotes and long dashes made plain; then a color said of a room or furniture goes.
    SELECT regexp_replace(
             translate(lower(normalize(COALESCE(p_text, ''), NFC)), 'áàâéèêíìîóòôúùûüñ–—’', 'aaaeeeiiiooouuuun--'''),
             -- Whole names of a room or a piece of furniture only ("family room", "family living room", "family-size kitchen"),
             -- never a word on its own (living, area, space, style), and never as an offer of the room ("... room for rent").
             '(\m(white|black)\s+family[\s-]+(sized?\s+)?((room|(living|dining|laundry|play)[\s-]?rooms?)(?!\s+(mates?|(is\s+|now\s+)*available))|bath[\s-]?rooms?|den|kitchens?|(kitchen|dining|coffee)\s+tables?|dining\s+(sets?|chairs?)|tables?|sofas?|couch|furniture)'
             || '|\m(sala|mesa)\s+de\s+(la\s+)?familia\s+(blanca|negra))\M'
             || '(?![ \t]+(only|preferred|wanted|needed|welcome|for\s+(rent|lease)|to\s+(rent|let)|solamente|unicamente|preferida|en\s+renta|se\s+(renta|alquila|busca)))',
             ' ', 'g') AS words
  )
  SELECT COALESCE(array_agg(hit.phrase ORDER BY hit.ord), '{}'::text[])
    FROM (
      SELECT w.ord, w.phrase
        FROM said, (VALUES
          -- fair housing words BEGIN
          (1,  'no kids', '\mno\s+((small|young|little)\s+)?(kids?|children|child|toddlers?)\M'),
          (1,  'no kids', '\m(not|isn''?t|un)\s*(suitable|suited|appropriate|ideal|recommended|good)\s+for\s+((small|young|little)\s+)?(kids?|children|a\s+child|toddlers?|infants?|babies|families|a\s+family)\M'),
          (1,  'no kids', '\m(kids|children)\s+(are\s+)?(not\s+(allowed|permitted|accepted|welcome)|prohibited)\M|\mwithout\s+(any\s+)?(kids|children)\M|\m(child|kid)[-\s]*(free|less)\M'),
          (1,  'no kids', '\m(no|sin)\s+(se\s+(aceptan?|permiten?|admiten?|quieren?|rentan?\s+a|alquilan?\s+a)\s+|(acepto|aceptamos|permitimos|queremos|quiero)\s+|con\s+)?(ninos?|ninas?|hijos|menores(?!\s+(a|de)\s+\S+\s+(mes|meses|dias|semanas)))\M'),
          (1,  'no kids', '\mno\s+(es\s+)?(apt[oa]|adecuad[oa]|ideal|recomendad[oa]|buen[oa]?)\s+para\s+(ninos|ninas|menores|bebes|familias|una\s+familia)\M|\mninos\s+no(\s*$|\s*[.,!]|\s+(se\s+)?(aceptados|permitidos|aceptan|permiten)\M)'),
          (2,  'adults only', '\madults?[\s-]+(only|preferred)\M|\m(only|prefer(s|red|ring)?|seeking)\s+(quiet\s+|mature\s+|working\s+)?adults?\M|\madult\s+(tenants?|renters?)\s+(only|preferred)\M'),
          (2,  'adults only', '\m(solo|solamente|unicamente|exclusivo\s+para|se\s+prefieren?|prefiero|preferimos|preferible(mente)?|de\s+preferencia)\s+(para\s+)?(personas\s+)?adult[oa]s?\M|\madultos\s+(solo|solamente|unicamente|preferidos|de\s+preferencia|sin\s+ninos)\M'),
          (3,  'no families', '\mno\s+famil(y|ies)\M|\mfamilies\s+not\s+(allowed|accepted|welcome)\M'),
          (3,  'no families', '\m(no|sin)\s+(se\s+(aceptan?|permiten?|admiten?|rentan?\s+a|alquilan?\s+a)\s+|(acepto|aceptamos|queremos)\s+)?familias?\M'),
          (4,  'singles only', '\msingles?\s+(only|preferred)\M|\msingle\s+(person|professional)\s+(only|preferred)\M'),
          (4,  'singles only', '\m(solo|solamente|unicamente|se\s+prefieren?|prefiero|preferimos)\s+(para\s+)?(personas?\s+)?(solter[oa]s?|sin\s+pareja)\M|\msolter[oa]s?\s+(solamente|unicamente)\M'),
          (5,  'couples only', '\mcouples?\s+(only|preferred)\M|\mmarried\s+couples?\M'),
          (5,  'couples only', '\m(solo|solamente|unicamente|se\s+prefieren?|prefiero|preferimos)\s+(para\s+)?(parejas?|matrimonios?)\M|\mparejas?\s+(solamente|unicamente|casadas?)\M'),
          (6,  'perfect for', '\m(ideal|perfect)\s+for\s+(a\s+|an\s+)?(single|couple|bachelor|retiree|professional|student|young|adult)'),
          (6,  'perfect for', '\m(ideal|perfect[oa])\s+para\s+(una?\s+)?(persona\s+sola|solter[oa]|pareja|jubilad[oa]|retirad[oa]|profesional|estudiante|joven|jovenes|adult[oa])'),
          (7,  'mature', '\mmature\s+(person|persons|adult|adults|tenant|tenants|couple)\M'),
          (7,  'mature', '\m(personas?|inquilin[oa]s?|parejas?|adult[oa]s?)\s+madur[oa]s?\M'),
          (8,  'seniors only', '\m(seniors?|retirees?|55\+?)\s+(only|preferred)\M'),
          (8,  'seniors only', '\m(solo|solamente|unicamente|se\s+prefieren?)\s+(para\s+)?(jubilad[oa]s?|personas?\s+(mayores|de\s+(la\s+)?tercera\s+edad)|gente\s+mayor)\M'),
          (9,  'men or women only', '\m(males?|females?|men|women|ladies|gentlemen|girls|guys)\s+(only|preferred)\M|\mno\s+(males?|females?|men|women)\M'),
          (9,  'men or women only', '\m(solo|solamente|unicamente|se\s+prefieren?|prefiero|preferimos)\s+(para\s+|a\s+)?(una?\s+)?(hombres?|mujer(es)?|damas?|caballeros?|senoras?|senores|senoritas?|muchach[oa]s?|chic[oa]s?|varon(es)?)\M|\m(hombres|mujeres|damas|caballeros|senoritas|varones)\s+(solamente|unicamente)\M'),
          (10, 'religion', '\m(christians?|catholics?|jewish|muslims?|baptists?|protestants?|hindus?|mormons?)\s+(only|preferred|tenants?|home|household|family|families|couple|landlord|owners?|values)\M|\mchurch\s*goers?\M|\mchurchgoing\M|\mgod[-\s]*fearing\M'),
          (10, 'religion', '\mno\s+(muslims|jews|christians|catholics|hindus|atheists)\M'),
          (10, 'religion', '\m(solo|solamente|unicamente|se\s+prefieren?|prefiero|preferimos|no)\s+(para\s+|a\s+)?(cristian[oa]s?|catolic[oa]s?|judi[oa]s?|musulman(es|as?)?|evangelic[oa]s?|ateos?)\M|\m(familias?|hogar|casa|inquilin[oa]s?|parejas?|duen[oa]s?|arrendador(a|es)?|personas?|valores)\s+(cristian[oa]s?|catolic[oa]s?|judi[oa]s?|musulman(es|as?)?|evangelic[oa]s?)\M|\mtemeros[oa]s?\s+de\s+dios\M'),
          (11, 'race or origin', '\m(whites?|blacks?|hispanics?|latin[oa]s?|asians?|mexicans?|africans?|caucasians?)[\s-]+(only|preferred|tenants?|neighborhood|family|families|people)\M'),
          (11, 'race or origin', '\mno\s+(whites|blacks|hispanics|latin[oa]s|asians|mexicans|africans|arabs|haitians|indians)\M'),
          (11, 'race or origin', '\m(solo|solamente|unicamente|se\s+prefieren?|prefiero|preferimos|no)\s+(se\s+aceptan\s+)?(para\s+|a\s+)?(hispan[oa]s|latin[oa]s|mexican[oa]s|negr[oa]s|asiatic[oa]s|american[oa]s|haitian[oa]s|arabes|(gente|personas|inquilinos)\s+(blanc[oa]s?|negr[oa]s?))\M|\mfamilias?\s+(blancas?|negras?|hispanas?|latinas?|mexicanas?|asiaticas?|americanas?)\M|\m(hispanos|latinos|mexicanos|americanos)\s+(solamente|unicamente|preferidos)\M'),
          (12, 'citizens only', '\m(citizens?|americans?)\s+only\M|\mno\s+(immigrants?|foreigners?)\M'),
          (12, 'citizens only', '\m(solo|solamente|unicamente)\s+(para\s+)?ciudadan[oa]s\M|\mciudadan[oa]s\s+(solamente|unicamente)\M|\mno\s+(se\s+aceptan\s+|aceptamos\s+)?(inmigrantes|extranjer[oa]s|indocumentad[oa]s)\M'),
          (13, 'english only', '\menglish\s+(only|speakers?|speaking)\M|\m(must|need\s+to|has\s+to|have\s+to)\s+(be\s+able\s+to\s+)?(speak|read|know|understand)\s+(good\s+|fluent\s+)?(english|spanish)\M|\menglish\s+(is\s+)?(required|a\s+must|preferred)\M|\mfluent\s+(in\s+)?english\M|\mspanish\s+(speakers?|speaking)\s+(only|preferred)\M'),
          (13, 'english only', '\m(solo|solamente|unicamente)\s+(se\s+habla\s+)?(ingles|espanol|hispanohablantes)\M|\m(deben?|tienen?\s+que|hay\s+que|necesitan?|que)\s+(saber\s+|hablar\s+|hablen?\s+|sepan?\s+)+(bien\s+)?(ingles|espanol)\M|\mingles\s+(es\s+)?(requerido|obligatorio|necesario|indispensable)\M'),
          (14, 'no disabilities', '\mno\s+(disabled|handicapped|wheelchairs?|mental(ly)?\s+ill(ness)?)\M|\mable[-\s]+bodied\M|\mmust\s+(be\s+able\s+to\s+)?(climb|walk)\M'),
          (14, 'no disabilities', '\mno\s+((pets?|esas?|dogs?|animals?)\s+(or|and|nor)\s+)?(esas?|emotional\s+support|support\s+(animals?|dogs?)|service\s+(animals?|dogs?|pets?)|assistance\s+(animals?|dogs?))\M|\m(esas?|(service|support|assistance)\s+(animals?|dogs?))\s+(are\s+)?not\s+(allowed|accepted|permitted|welcome)\M'),
          (14, 'no disabilities', '\mno\s+(se\s+(aceptan?|permiten?|admiten?)\s+|aceptamos\s+)?(discapacitad[oa]s?|minusvalid[oa]s?|sillas?\s+de\s+ruedas|personas?\s+con\s+discapacidad(es)?|enferm[oa]s?\s+mentales|(animales|perros|mascotas)\s+de\s+(servicio|apoyo|asistencia))\M|\m(debe|tiene\s+que)\s+(poder\s+)?(subir|caminar)\M'),
          (15, 'no vouchers', '\mno\s+(section\s*(8|eight)|(housing\s+)?vouchers?|hud)\M|\m(section\s*(8|eight)|vouchers?|hud)\s+(is\s+|are\s+)?not\s+(accepted|allowed|taken|welcome)\M|\m(do\s+not|don''?t|won''?t|will\s+not|not)\s+(accept(ing)?|tak(e|ing))\s+(section\s*(8|eight)|(housing\s+)?vouchers?|hud)\M'),
          (15, 'no vouchers', '\mno\s+(se\s+(aceptan?|recibe[n]?)\s+|acepto\s+|aceptamos\s+)?(la\s+)?(seccion\s*8|section\s*8|vales|cupones|vouchers?|hud)\M'),
          (16, 'no military', '\mno\s+(military|soldiers?|service\s+members?|veterans?|active[-\s]+duty)\M|\mmilitary\s+(is\s+)?not\s+(accepted|allowed|welcome)\M'),
          (16, 'no military', '\mno\s+(se\s+aceptan?\s+|se\s+rentan?\s+a\s+|aceptamos\s+)?(militares|soldados|veteranos)\M'),
          (17, 'hairstyle', '\mno\s+(dreadlocks|locs|braids|afros?|cornrows)\M'),
          (17, 'hairstyle', '\m(no|sin)\s+(se\s+aceptan?\s+)?(rastas|trenzas)\M'),
          (18, 'no pregnant', '\mno\s+(pregnant|babies|infants|teenagers|teens)\M'),
          (18, 'no pregnant', '\m(no|sin)\s+(se\s+(aceptan?|permiten?)\s+|aceptamos\s+)?((mujeres\s+)?embarazadas|bebes|adolescentes)\M')
          -- fair housing words END
        ) AS w(ord, phrase, re)
       WHERE said.words ~ w.re
       GROUP BY w.ord, w.phrase
    ) AS hit;
$fn$;
REVOKE ALL ON FUNCTION public.rentals_listing_wording_flags(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.rentals_listing_wording_flags(text) TO service_role;
