-- Offline quotations are not linked to a project. Skip project activity rows for them.
CREATE OR REPLACE FUNCTION public.log_quote_activity()
RETURNS TRIGGER
SECURITY DEFINER
SET search_path = public
LANGUAGE plpgsql
AS $$
DECLARE
  v_user_id uuid;
  v_user_name text;
  v_user_type text;
  v_description text;
  v_designer_rec record;
  v_customer_rec record;
BEGIN
  v_user_id := auth.uid();

  SELECT d.name, d.user_id INTO v_designer_rec
  FROM designers d
  WHERE d.id = NEW.designer_id
  LIMIT 1;

  IF TG_OP = 'UPDATE' AND OLD.customer_accepted IS DISTINCT FROM NEW.customer_accepted THEN
    IF NEW.customer_accepted = true THEN
      IF NEW.project_id IS NULL OR NEW.quote_type = 'offline' THEN
        RETURN NEW;
      END IF;

      v_description := 'Quote accepted by customer';
      v_user_type := 'customer';

      SELECT c.name INTO v_customer_rec
      FROM customers c
      WHERE c.id = NEW.project_id
      LIMIT 1;

      v_user_name := COALESCE(v_customer_rec.name, 'Customer');

      INSERT INTO project_activities (
        project_id, user_id, user_type, user_name, activity_type, description,
        old_values, new_values
      ) VALUES (
        NEW.project_id, v_user_id, v_user_type, v_user_name, 'QUOTE_ACCEPTED',
        v_description || ' (Quote #' || NEW.quote_number || ')',
        jsonb_build_object('customer_accepted', OLD.customer_accepted),
        jsonb_build_object('customer_accepted', NEW.customer_accepted)
      );
    END IF;
  ELSIF TG_OP = 'INSERT' THEN
    IF NEW.project_id IS NULL OR NEW.quote_type = 'offline' THEN
      RETURN NEW;
    END IF;

    v_user_type := 'designer';
    v_user_name := COALESCE(v_designer_rec.name, 'Designer');
    v_description := 'Quote generated';

    INSERT INTO project_activities (
      project_id, user_id, user_type, user_name, activity_type, description,
      old_values, new_values
    ) VALUES (
      NEW.project_id, v_designer_rec.user_id, v_user_type, v_user_name, 'QUOTE_CREATED',
      v_description || ' (Quote #' || NEW.quote_number || ')',
      NULL,
      jsonb_build_object('quote_id', NEW.id, 'total_amount', NEW.total_amount)
    );
  END IF;

  RETURN NEW;
END;
$$;
