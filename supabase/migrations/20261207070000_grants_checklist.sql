-- Grant Application checklist (REACT_APP_GRANT_CHECKLIST). Additive: one column holding which
-- checklist rows a trustee has ticked, as { "rowId": true }. Existing rows get an empty object.
-- Safe to leave in place if the feature is switched off. Revert: ALTER TABLE public.grants DROP COLUMN checklist;
ALTER TABLE public.grants
  ADD COLUMN IF NOT EXISTS checklist jsonb NOT NULL DEFAULT '{}'::jsonb;
COMMENT ON COLUMN public.grants.checklist IS 'Ticks on the grant Application checklist: { rowId: true }. Funders usually ask for these items; always check the funder.';
