DROP POLICY IF EXISTS "Signed-in staff can view mailroom items" ON public.mailroom_items;
DROP POLICY IF EXISTS "Signed-in staff can add mailroom items" ON public.mailroom_items;
DROP POLICY IF EXISTS "Signed-in staff can update mailroom items" ON public.mailroom_items;
DROP POLICY IF EXISTS "Signed-in staff can delete mailroom items" ON public.mailroom_items;

CREATE POLICY "Staff and admins can view mailroom items"
ON public.mailroom_items FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'staff'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Staff and admins can add mailroom items"
ON public.mailroom_items FOR INSERT TO authenticated
WITH CHECK (public.has_role(auth.uid(), 'staff'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Staff and admins can update mailroom items"
ON public.mailroom_items FOR UPDATE TO authenticated
USING (public.has_role(auth.uid(), 'staff'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role))
WITH CHECK (public.has_role(auth.uid(), 'staff'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

CREATE POLICY "Staff and admins can delete mailroom items"
ON public.mailroom_items FOR DELETE TO authenticated
USING (public.has_role(auth.uid(), 'staff'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Signed-in staff can view custom folders" ON public.custom_folders;
CREATE POLICY "Staff and admins can view custom folders"
ON public.custom_folders FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'staff'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Signed-in staff can view audit actions" ON public.audit_actions;
CREATE POLICY "Staff and admins can view audit actions"
ON public.audit_actions FOR SELECT TO authenticated
USING (public.has_role(auth.uid(), 'staff'::public.app_role) OR public.has_role(auth.uid(), 'admin'::public.app_role));