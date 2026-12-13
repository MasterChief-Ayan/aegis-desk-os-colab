CREATE TYPE public.app_role AS ENUM ('admin', 'staff');

CREATE TABLE public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid REFERENCES auth.users(id) ON DELETE CASCADE NOT NULL,
  role public.app_role NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, role)
);
GRANT SELECT ON TABLE public.user_roles TO authenticated;
GRANT ALL ON TABLE public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view their own roles" ON public.user_roles FOR SELECT TO authenticated USING (auth.uid() = user_id);

CREATE OR REPLACE FUNCTION public.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role = _role
  );
$$;
REVOKE ALL ON FUNCTION public.has_role(uuid, public.app_role) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) TO authenticated, service_role;

CREATE TABLE public.mailroom_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  log_code text NOT NULL UNIQUE,
  counselor_email text NOT NULL,
  target_country text NOT NULL,
  subject text NOT NULL,
  folder_key text NOT NULL DEFAULT 'verified',
  fault_code text,
  fault_detail text,
  status text NOT NULL DEFAULT 'received',
  created_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid,
  approved_at timestamptz
);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.mailroom_items TO authenticated;
GRANT ALL ON TABLE public.mailroom_items TO service_role;
ALTER TABLE public.mailroom_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in staff can view mailroom items" ON public.mailroom_items FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY "Signed-in staff can add mailroom items" ON public.mailroom_items FOR INSERT TO authenticated WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Signed-in staff can update mailroom items" ON public.mailroom_items FOR UPDATE TO authenticated USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);
CREATE POLICY "Signed-in staff can delete mailroom items" ON public.mailroom_items FOR DELETE TO authenticated USING (auth.uid() IS NOT NULL);

CREATE TABLE public.custom_folders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_by uuid NOT NULL,
  name text NOT NULL,
  rule text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.custom_folders TO authenticated;
GRANT ALL ON TABLE public.custom_folders TO service_role;
ALTER TABLE public.custom_folders ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in staff can view custom folders" ON public.custom_folders FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY "Users can create custom folders" ON public.custom_folders FOR INSERT TO authenticated WITH CHECK (auth.uid() = created_by);
CREATE POLICY "Creators can update custom folders" ON public.custom_folders FOR UPDATE TO authenticated USING (auth.uid() = created_by) WITH CHECK (auth.uid() = created_by);
CREATE POLICY "Creators can delete custom folders" ON public.custom_folders FOR DELETE TO authenticated USING (auth.uid() = created_by);

CREATE TABLE public.support_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.support_messages TO authenticated;
GRANT ALL ON TABLE public.support_messages TO service_role;
ALTER TABLE public.support_messages ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Authors and admins can read support messages" ON public.support_messages FOR SELECT TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Users can send support messages" ON public.support_messages FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);
CREATE POLICY "Authors and admins can update support messages" ON public.support_messages FOR UPDATE TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin')) WITH CHECK (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Authors and admins can delete support messages" ON public.support_messages FOR DELETE TO authenticated USING (auth.uid() = user_id OR public.has_role(auth.uid(), 'admin'));

CREATE TABLE public.audit_actions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  mailroom_item_id uuid NOT NULL,
  user_id uuid NOT NULL,
  action text NOT NULL,
  confirmation text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT ON TABLE public.audit_actions TO authenticated;
GRANT ALL ON TABLE public.audit_actions TO service_role;
ALTER TABLE public.audit_actions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Signed-in staff can view audit actions" ON public.audit_actions FOR SELECT TO authenticated USING (auth.uid() IS NOT NULL);
CREATE POLICY "Users can create their own audit actions" ON public.audit_actions FOR INSERT TO authenticated WITH CHECK (auth.uid() = user_id);

CREATE TABLE public.ledger_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  agency_name text NOT NULL,
  authorized_domain text NOT NULL,
  milestone_1_status text NOT NULL DEFAULT 'PENDING',
  milestone_1_paid_at timestamptz,
  milestone_2_status text NOT NULL DEFAULT 'PENDING',
  net_lifetime_value text NOT NULL DEFAULT '₹0'
);
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.ledger_transactions TO authenticated;
GRANT ALL ON TABLE public.ledger_transactions TO service_role;
ALTER TABLE public.ledger_transactions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Only admins can read ledger transactions" ON public.ledger_transactions FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Only admins can add ledger transactions" ON public.ledger_transactions FOR INSERT TO authenticated WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Only admins can update ledger transactions" ON public.ledger_transactions FOR UPDATE TO authenticated USING (public.has_role(auth.uid(), 'admin')) WITH CHECK (public.has_role(auth.uid(), 'admin'));
CREATE POLICY "Only admins can delete ledger transactions" ON public.ledger_transactions FOR DELETE TO authenticated USING (public.has_role(auth.uid(), 'admin'));

-- Demo rows were moved to supabase/seed.sql (local development only).
