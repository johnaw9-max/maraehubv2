-- Non-assets (first aid kits, test and tag, extinguishers) are stored as assets with the
-- category 'Non-asset'. Widens the allowed categories; existing rows are unaffected.
alter table public.assets drop constraint if exists assets_category_check;
alter table public.assets add constraint assets_category_check
  check (category = any (array['Building','Equipment','Vehicle','Technology','Grounds','Other','Inventory','Non-asset']));
