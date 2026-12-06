-- A maintenance schedule item can belong to an asset (a building, a heat pump, the generator).
-- Buildings are assets with category Building, so non-asset checks such as first aid kits
-- and fire extinguishers belong to their building. Additive and nullable; nothing existing changes.
alter table public.compliance_items
  add column if not exists asset_id uuid references public.assets(id) on delete set null;
