-- Hosting capacity: a few real numbers a trustee can give Civil Defence when
-- asked "can the marae host?". Marae-wide, entered by trustees, all optional.
--
-- Stored as plain integers (not free text) so the Readiness Summary and the
-- printed Emergency Guide can show them without guessing from equipment names.
-- Existing marae_settings policies already limit read and update to trustees.
--
-- Additive and nullable: safe to apply before or after the app release.

alter table marae_settings
  add column if not exists capacity_sleep_people integer
    check (capacity_sleep_people is null or capacity_sleep_people between 0 and 100000),
  add column if not exists capacity_seated_meal_people integer
    check (capacity_seated_meal_people is null or capacity_seated_meal_people between 0 and 100000),
  add column if not exists capacity_toilets integer
    check (capacity_toilets is null or capacity_toilets between 0 and 100000),
  add column if not exists capacity_water_litres integer
    check (capacity_water_litres is null or capacity_water_litres between 0 and 100000),
  add column if not exists capacity_generator_hours integer
    check (capacity_generator_hours is null or capacity_generator_hours between 0 and 100000),
  add column if not exists capacity_notes text,
  add column if not exists capacity_confirmed_on date;
