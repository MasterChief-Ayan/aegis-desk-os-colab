CREATE OR REPLACE FUNCTION public.assign_initial_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.user_roles (user_id, role)
  VALUES (
    NEW.id,
    CASE WHEN lower(coalesce(NEW.email, '')) = 'founder@example.invalid' THEN 'admin'::public.app_role ELSE 'staff'::public.app_role END
  )
  ON CONFLICT (user_id, role) DO NOTHING;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.assign_initial_role() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.assign_initial_role() TO supabase_auth_admin;
CREATE TRIGGER assign_initial_role_after_signup
AFTER INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.assign_initial_role();

CREATE OR REPLACE FUNCTION public.approve_mailroom_item(_item_id uuid, _user_id uuid, _confirmation text)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR auth.uid() <> _user_id THEN
    RAISE EXCEPTION 'Authenticated user mismatch';
  END IF;
  IF _confirmation <> 'I reviewed this item and accept responsibility for recording this decision.' THEN
    RAISE EXCEPTION 'Required responsibility confirmation missing';
  END IF;
  UPDATE public.mailroom_items
  SET status = 'approved', approved_by = _user_id, approved_at = now()
  WHERE id = _item_id AND status <> 'approved';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mailroom item not found or already approved';
  END IF;
  INSERT INTO public.audit_actions (mailroom_item_id, user_id, action, confirmation)
  VALUES (_item_id, _user_id, 'approved', _confirmation);
END;
$$;
REVOKE ALL ON FUNCTION public.approve_mailroom_item(uuid, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.approve_mailroom_item(uuid, uuid, text) TO authenticated, service_role;
