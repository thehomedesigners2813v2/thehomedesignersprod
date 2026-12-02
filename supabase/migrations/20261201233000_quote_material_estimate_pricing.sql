-- Add editable unit rates and line amounts to material estimate items.
-- Amount is stored as quantity * unit_rate so saved estimates keep a clear cost snapshot.

ALTER TABLE public.quote_material_estimate_items
  ADD COLUMN IF NOT EXISTS unit_rate numeric(12,2) NOT NULL DEFAULT 0
    CHECK (unit_rate >= 0),
  ADD COLUMN IF NOT EXISTS amount numeric(14,2) NOT NULL DEFAULT 0
    CHECK (amount >= 0),
  ADD COLUMN IF NOT EXISTS rate_source text NOT NULL DEFAULT 'manual'
    CHECK (rate_source IN ('catalog', 'manual', 'ai_estimate'));

COMMENT ON COLUMN public.quote_material_estimate_items.unit_rate IS
  'Per-unit purchase rate used for the materials cost estimate.';
COMMENT ON COLUMN public.quote_material_estimate_items.amount IS
  'Line amount = quantity * unit_rate at save/generate time.';
COMMENT ON COLUMN public.quote_material_estimate_items.rate_source IS
  'Where unit_rate came from: catalog match, designer edit, or AI estimate.';
