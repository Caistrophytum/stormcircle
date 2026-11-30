INSERT INTO auth.users (id, instance_id, aud, role, email, encrypted_password, email_confirmed_at, created_at, updated_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, confirmation_token, email_change, email_change_token_new, recovery_token)
VALUES ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000000','authenticated','authenticated','climate-bot@stormcircle.net',
  crypt(gen_random_uuid()::text, gen_salt('bf')), now(), now(), now(),
  '{"provider":"system","providers":["system"]}'::jsonb, '{"username":"Climate Bot"}'::jsonb, false, '', '', '', '')
ON CONFLICT (id) DO NOTHING;

INSERT INTO public.profiles (id, username, email, badge)
VALUES ('00000000-0000-0000-0000-000000000003', 'Climate Bot', 'climate-bot@stormcircle.net', 'System')
ON CONFLICT (id) DO UPDATE SET username = EXCLUDED.username, badge = EXCLUDED.badge;

DROP POLICY IF EXISTS "Logged in users can insert" ON public.messages;
CREATE POLICY "Logged in users can insert"
ON public.messages FOR INSERT TO authenticated
WITH CHECK (
  auth.uid() = user_id
  AND user_id NOT IN (
    '00000000-0000-0000-0000-000000000000'::uuid,
    '00000000-0000-0000-0000-000000000001'::uuid,
    '00000000-0000-0000-0000-000000000002'::uuid,
    '00000000-0000-0000-0000-000000000003'::uuid
  )
);