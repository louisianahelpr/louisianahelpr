-- FTUD-102 (Declutter first-time-user audit 12-11, MEDIUM): the charity "Takes:" text a seller reads in Haul it away
-- (declutter_donation_partners_near) and the Helpr reads in the donation job (FTUD-104) carried phone numbers and
-- "free curbside pickup" / "mobile donation trailer" offers, right above a paid haul-away job. Each row keeps only what
-- the charity accepts; its hours move to their own line ("Hours: ..."), which the picker and the job show as a line.
-- No schema change, no function change. Admin edits stay in admin_declutter_save_donation_partner.
-- REPLAY-SAFE: each row is rewritten only while it still holds the exact old text (by id), so a second run, or a row an
-- admin has since edited, is left alone.
-- Proof: src/test/pglite/ftud102DonationTakesClean.pglite.mjs (3x replay) and src/test/ftudM5DonateHaulSellForMe.test.tsx.

UPDATE public.declutter_donation_partners AS p
   SET takes = v.new_takes, updated_at = now()
  FROM (VALUES
    -- Goodwill Acadiana thrift stores (Crowley, New Iberia, Opelousas, Breaux Bridge): drop the store-type sentence.
    ('b1cf5dd1-6bec-4f69-b40d-9f3691dc064d'::uuid,
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances. Goodwill Acadiana takes donations at its retail thrift stores.',
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances.'),
    ('422f15aa-f31b-43c9-8c94-254a9ec651a2'::uuid,
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances. Goodwill Acadiana takes donations at its retail thrift stores.',
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances.'),
    ('3f667896-53bb-4f65-b535-5310c29e2457'::uuid,
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances. Goodwill Acadiana takes donations at its retail thrift stores.',
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances.'),
    ('9b22943a-f29a-4f08-9f12-9425a28465e8'::uuid,
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances. Goodwill Acadiana takes donations at its retail thrift stores.',
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances.'),
    -- Habitat for Humanity ReStore North and Southeast (Baton Rouge): no pickup offer, no phone number; hours on their own line.
    ('895499ea-aae9-4708-b426-88466a706567'::uuid,
     'ReStore donations dropped off Tue-Sat 8:30am-4pm. Free curbside pickup for large donations; in-home pickup for a fee. Call (225) 315-0127 to schedule.',
     E'Donations dropped off at the ReStore.\nHours: Tue-Sat 8:30am-4pm'),
    ('adbac224-273a-4dae-ae43-6f1f0d33102e'::uuid,
     'ReStore donations dropped off Tue-Sat 8:30am-4pm. Free curbside pickup for large donations; in-home pickup for a fee. Call (225) 315-0127 to schedule.',
     E'Donations dropped off at the ReStore.\nHours: Tue-Sat 8:30am-4pm'),
    -- Salvation Army Family Store, Coursey Blvd.
    ('9ee6ba61-3d68-4624-89c1-e403e5de3d4b'::uuid,
     'Donated clothing and household goods. Mon-Sat 9am-5pm. Call (225) 355-4483 to schedule a household-goods pickup.',
     E'Clothing and household goods.\nHours: Mon-Sat 9am-5pm'),
    -- Goodwill Acadiana Donation Center, W. Congress: no trailer offer.
    ('8290d98d-162d-4018-a5a9-dac8e1a678d5'::uuid,
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances, vehicles. Attended donation center. Free mobile donation trailer can be reserved.',
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances, vehicles.'),
    -- Goodwill Acadiana Donation Centers, W. Pinhook and Abbeville.
    ('e5a56195-ed94-4229-be0c-d6300222b466'::uuid,
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances. Attended donation center, Mon-Sat 8am-6pm, Sun 9am-5pm.',
     E'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances.\nHours: Mon-Sat 8am-6pm, Sun 9am-5pm'),
    ('31be454d-9dc2-4e87-8f03-7d510ba0e94a'::uuid,
     'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances. Attended donation center, Mon-Sat 8am-6pm, Sun 9am-5pm.',
     E'Clothing, furniture (no cribs or car seats), household goods, sports equipment, small appliances.\nHours: Mon-Sat 8am-6pm, Sun 9am-5pm'),
    -- Lafayette Habitat for Humanity ReStore: no pickup offer.
    ('2cf3d0d4-e526-4fa4-8810-228269c63343'::uuid,
     'New and gently used furniture, appliances, home improvement products and building materials, plus household items. Donation pickup can be scheduled. Open Tue-Sat 9am-5pm.',
     E'New and gently used furniture, appliances, home improvement products and building materials, plus household items.\nHours: Tue-Sat 9am-5pm')
  ) AS v(id, old_takes, new_takes)
 WHERE p.id = v.id AND p.takes = v.old_takes;
