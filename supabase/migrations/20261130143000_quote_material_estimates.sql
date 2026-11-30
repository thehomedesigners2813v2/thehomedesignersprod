-- Designer-only material takeoff estimates for saved quotations.
-- Generated via OpenAI from quote item measurements; editable and saved by the designer.

CREATE TABLE IF NOT EXISTS public.quote_material_estimates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  quote_id uuid NOT NULL REFERENCES public.designer_quotes(id) ON DELETE CASCADE,
  designer_id uuid NOT NULL REFERENCES public.designers(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'saved')),
  assumptions text[] NOT NULL DEFAULT '{}'::text[],
  model text,
  provider_usage jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (quote_id)
);

CREATE TABLE IF NOT EXISTS public.quote_material_estimate_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  estimate_id uuid NOT NULL REFERENCES public.quote_material_estimates(id) ON DELETE CASCADE,
  catalog_material_id uuid REFERENCES public.designer_material_prices(id) ON DELETE SET NULL,
  material_name text NOT NULL,
  category text NOT NULL DEFAULT 'General',
  quantity numeric(12,2) NOT NULL CHECK (quantity >= 0),
  unit text NOT NULL DEFAULT 'Nos',
  notes text,
  source text NOT NULL DEFAULT 'ai' CHECK (source IN ('ai', 'manual')),
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_quote_material_estimates_designer
  ON public.quote_material_estimates (designer_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_quote_material_estimate_items_estimate
  ON public.quote_material_estimate_items (estimate_id, sort_order);

ALTER TABLE public.quote_material_estimates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quote_material_estimate_items ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.quote_material_estimates FROM PUBLIC, anon;
REVOKE ALL ON public.quote_material_estimate_items FROM PUBLIC, anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quote_material_estimates TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.quote_material_estimate_items TO authenticated;
GRANT ALL ON public.quote_material_estimates TO service_role;
GRANT ALL ON public.quote_material_estimate_items TO service_role;

DROP POLICY IF EXISTS "designers manage own quote material estimates" ON public.quote_material_estimates;
CREATE POLICY "designers manage own quote material estimates"
  ON public.quote_material_estimates
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.designers d
      WHERE d.id = quote_material_estimates.designer_id
        AND d.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.designers d
      WHERE d.id = quote_material_estimates.designer_id
        AND d.user_id = (SELECT auth.uid())
    )
    AND EXISTS (
      SELECT 1 FROM public.designer_quotes q
      WHERE q.id = quote_material_estimates.quote_id
        AND q.designer_id = quote_material_estimates.designer_id
    )
  );

DROP POLICY IF EXISTS "designers manage own quote material estimate items" ON public.quote_material_estimate_items;
CREATE POLICY "designers manage own quote material estimate items"
  ON public.quote_material_estimate_items
  FOR ALL
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.quote_material_estimates e
      JOIN public.designers d ON d.id = e.designer_id
      WHERE e.id = quote_material_estimate_items.estimate_id
        AND d.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.quote_material_estimates e
      JOIN public.designers d ON d.id = e.designer_id
      WHERE e.id = quote_material_estimate_items.estimate_id
        AND d.user_id = (SELECT auth.uid())
    )
  );

-- Consume one AI credit for material estimates without an ai_quotation_jobs row.
CREATE OR REPLACE FUNCTION public.consume_ai_credit_for_estimate(
  p_designer_id uuid,
  p_idempotency_key text
)
RETURNS TABLE(credit_period_id uuid, ledger_id uuid)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_period public.ai_credit_periods%ROWTYPE;
  v_subscription public.designer_ai_subscriptions%ROWTYPE;
  v_standard public.designer_subscriptions%ROWTYPE;
  v_ledger_id uuid;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.designers WHERE id = p_designer_id AND user_id = auth.uid()
  ) THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  SELECT * INTO v_standard
  FROM public.designer_subscriptions
  WHERE designer_id = p_designer_id
    AND status = 'active'
    AND (subscription_end_date IS NULL OR subscription_end_date > now())
  LIMIT 1;
  IF v_standard.id IS NULL THEN
    RAISE EXCEPTION 'STANDARD_SUBSCRIPTION_REQUIRED';
  END IF;

  SELECT * INTO v_subscription
  FROM public.designer_ai_subscriptions
  WHERE designer_id = p_designer_id
    AND status IN ('active', 'trial')
    AND (subscription_end_date IS NULL OR subscription_end_date > now())
  LIMIT 1;
  IF v_subscription.id IS NULL THEN
    RAISE EXCEPTION 'AI_SUBSCRIPTION_REQUIRED';
  END IF;

  SELECT * INTO v_period
  FROM public.ai_credit_periods
  WHERE designer_id = p_designer_id
    AND period_start <= now()
    AND period_end > now()
  FOR UPDATE;

  IF v_period.id IS NULL THEN
    INSERT INTO public.ai_credit_periods (
      designer_id, ai_subscription_id, period_start, period_end, credits_granted
    )
    SELECT
      p_designer_id,
      v_subscription.id,
      date_trunc('month', now()),
      date_trunc('month', now()) + interval '1 month',
      monthly_credits
    FROM public.ai_subscription_plans
    WHERE id = v_subscription.ai_plan_id
    RETURNING * INTO v_period;
  END IF;

  IF EXISTS (SELECT 1 FROM public.ai_credit_ledger WHERE idempotency_key = p_idempotency_key) THEN
    SELECT id INTO v_ledger_id FROM public.ai_credit_ledger WHERE idempotency_key = p_idempotency_key;
    RETURN QUERY SELECT v_period.id, v_ledger_id;
    RETURN;
  END IF;

  IF v_period.credits_granted - v_period.credits_consumed < 1 THEN
    RAISE EXCEPTION 'AI_CREDITS_EXHAUSTED';
  END IF;

  UPDATE public.ai_credit_periods
  SET credits_consumed = credits_consumed + 1, updated_at = now()
  WHERE id = v_period.id;

  INSERT INTO public.ai_credit_ledger (
    designer_id, credit_period_id, job_id, event_type, amount, idempotency_key
  )
  VALUES (
    p_designer_id, v_period.id, NULL, 'consume', -1, p_idempotency_key
  )
  RETURNING id INTO v_ledger_id;

  RETURN QUERY SELECT v_period.id, v_ledger_id;
END;
$$;

REVOKE ALL ON FUNCTION public.consume_ai_credit_for_estimate(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.consume_ai_credit_for_estimate(uuid, text) TO authenticated;
