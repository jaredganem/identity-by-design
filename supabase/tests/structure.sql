-- Structure and privilege checks for account + paid access.
-- Read-only. Run:  psql -X -At -f supabase/tests/structure.sql
-- Every line of output starts with PASS or FAIL.
WITH checks(name, ok) AS (
  VALUES
  -- subscriptions: RLS on, exactly one policy (SELECT own row), no client writes
  ('subscriptions has RLS enabled',
     (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.subscriptions'::regclass)),
  ('subscriptions has exactly one policy',
     (SELECT count(*) = 1 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'subscriptions')),
  ('subscriptions only policy is SELECT for authenticated on auth.uid() = user_id',
     (SELECT bool_and(cmd = 'SELECT' AND roles = '{authenticated}' AND qual ~ 'auth\.uid\(\) = user_id')
        FROM pg_policies WHERE schemaname = 'public' AND tablename = 'subscriptions')),
  ('authenticated can SELECT subscriptions', has_table_privilege('authenticated', 'public.subscriptions', 'SELECT')),
  ('authenticated cannot INSERT subscriptions', NOT has_table_privilege('authenticated', 'public.subscriptions', 'INSERT')),
  ('authenticated cannot UPDATE subscriptions', NOT has_table_privilege('authenticated', 'public.subscriptions', 'UPDATE')),
  ('authenticated cannot DELETE subscriptions', NOT has_table_privilege('authenticated', 'public.subscriptions', 'DELETE')),
  ('anon has no access to subscriptions',
     NOT has_table_privilege('anon', 'public.subscriptions', 'SELECT')
     AND NOT has_table_privilege('anon', 'public.subscriptions', 'INSERT')
     AND NOT has_table_privilege('anon', 'public.subscriptions', 'UPDATE')
     AND NOT has_table_privilege('anon', 'public.subscriptions', 'DELETE')),
  ('service_role can write subscriptions', has_table_privilege('service_role', 'public.subscriptions', 'INSERT,UPDATE,DELETE')),
  ('subscriptions.user_id cascades from auth.users',
     (SELECT count(*) = 1 FROM pg_constraint WHERE conrelid = 'public.subscriptions'::regclass
        AND contype = 'f' AND confrelid = 'auth.users'::regclass AND confdeltype = 'c')),
  ('subscriptions plan check allows only free/monthly/annual/founders',
     (SELECT count(*) = 1 FROM pg_constraint WHERE conrelid = 'public.subscriptions'::regclass AND contype = 'c'
        AND pg_get_constraintdef(oid) ~ 'free' AND pg_get_constraintdef(oid) ~ 'monthly'
        AND pg_get_constraintdef(oid) ~ 'annual' AND pg_get_constraintdef(oid) ~ 'founders')),
  ('subscriptions has updated_at trigger',
     (SELECT count(*) = 1 FROM pg_trigger WHERE tgrelid = 'public.subscriptions'::regclass AND tgname = 'update_subscriptions_updated_at')),

  -- stripe_events: webhook idempotency log, service role only
  ('stripe_events has RLS enabled', (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.stripe_events'::regclass)),
  ('stripe_events has no policies', (SELECT count(*) = 0 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'stripe_events')),
  ('anon and authenticated have no access to stripe_events',
     NOT has_table_privilege('anon', 'public.stripe_events', 'SELECT,INSERT,UPDATE,DELETE')
     AND NOT has_table_privilege('authenticated', 'public.stripe_events', 'SELECT,INSERT,UPDATE,DELETE')),
  ('service_role can write stripe_events', has_table_privilege('service_role', 'public.stripe_events', 'INSERT,DELETE')),

  -- ai_usage: RLS on, no policies, no client access
  ('ai_usage has RLS enabled', (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.ai_usage'::regclass)),
  ('ai_usage has no policies', (SELECT count(*) = 0 FROM pg_policies WHERE schemaname = 'public' AND tablename = 'ai_usage')),
  ('authenticated cannot read or write ai_usage',
     NOT has_table_privilege('authenticated', 'public.ai_usage', 'SELECT')
     AND NOT has_table_privilege('authenticated', 'public.ai_usage', 'INSERT')
     AND NOT has_table_privilege('authenticated', 'public.ai_usage', 'UPDATE')
     AND NOT has_table_privilege('authenticated', 'public.ai_usage', 'DELETE')),
  ('anon cannot read ai_usage', NOT has_table_privilege('anon', 'public.ai_usage', 'SELECT')),

  -- functions
  ('bump_ai_usage is SECURITY DEFINER', (SELECT prosecdef FROM pg_proc WHERE oid = 'public.bump_ai_usage(text,integer,uuid)'::regprocedure)),
  ('anon cannot call bump_ai_usage', NOT has_function_privilege('anon', 'public.bump_ai_usage(text,integer,uuid)', 'EXECUTE')),
  ('authenticated can call bump_ai_usage', has_function_privilege('authenticated', 'public.bump_ai_usage(text,integer,uuid)', 'EXECUTE')),
  ('authenticated cannot call delete_user_data', NOT has_function_privilege('authenticated', 'public.delete_user_data(uuid)', 'EXECUTE')),
  ('anon cannot call delete_user_data', NOT has_function_privilege('anon', 'public.delete_user_data(uuid)', 'EXECUTE')),
  ('service_role can call delete_user_data', has_function_privilege('service_role', 'public.delete_user_data(uuid)', 'EXECUTE')),
  ('authenticated cannot call _effective_tier directly', NOT has_function_privilege('authenticated', 'public._effective_tier(uuid)', 'EXECUTE')),
  ('anon cannot call get_my_entitlement', NOT has_function_privilege('anon', 'public.get_my_entitlement()', 'EXECUTE')),
  ('get_my_entitlement keeps old columns and adds the new ones',
     (SELECT pg_get_function_result('public.get_my_entitlement()'::regprocedure) ~
        'tier user_tier, purchased_tier user_tier, promo_tier user_tier, source text, promo_code text, is_founding_member boolean, expires_at timestamp with time zone, promo_expired boolean, enforce_tiers boolean, plan text, sub_status text, current_period_end timestamp with time zone, is_paid boolean, free_recording_limit integer, recordings_used integer')),
  ('free limit trigger function is SECURITY DEFINER with search_path public',
     (SELECT prosecdef AND proconfig @> ARRAY['search_path=public'] FROM pg_proc WHERE oid = 'public.enforce_free_recording_limit()'::regprocedure)),
  ('user_recordings has the BEFORE INSERT free limit trigger',
     (SELECT count(*) = 1 FROM pg_trigger WHERE tgrelid = 'public.user_recordings'::regclass
        AND tgname = 'enforce_free_recording_limit' AND (tgtype & 2) = 2 AND (tgtype & 4) = 4)),
  ('can_upload_recording is SECURITY DEFINER', (SELECT prosecdef FROM pg_proc WHERE oid = 'public.can_upload_recording(uuid)'::regprocedure)),
  ('storage upload policy calls can_upload_recording',
     (SELECT count(*) = 1 FROM pg_policies WHERE schemaname = 'storage' AND tablename = 'objects'
        AND cmd = 'INSERT' AND roles = '{authenticated}' AND with_check ~ 'can_upload_recording')),

  -- app_config
  ('app_config.enforce_tiers is false (launch mode)', (SELECT NOT enforce_tiers FROM public.app_config WHERE id)),
  ('app_config.free_recording_limit defaults to 3', (SELECT free_recording_limit = 3 FROM public.app_config WHERE id)),
  ('app_config AI caps default to 200 / 20 / 30',
     (SELECT ai_cap_transcribe = 200 AND ai_cap_personalize = 20 AND ai_cap_build_track = 30 FROM public.app_config WHERE id)),
  ('authenticated cannot UPDATE app_config', NOT has_table_privilege('authenticated', 'public.app_config', 'UPDATE')),

  -- FK-safe cleanup
  ('user_tiers.user_id cascades from auth.users',
     (SELECT count(*) = 1 FROM pg_constraint WHERE conrelid = 'public.user_tiers'::regclass
        AND contype = 'f' AND confrelid = 'auth.users'::regclass AND confdeltype = 'c')),
  ('user_recordings.user_id cascades from auth.users',
     (SELECT count(*) = 1 FROM pg_constraint WHERE conrelid = 'public.user_recordings'::regclass
        AND contype = 'f' AND confrelid = 'auth.users'::regclass AND confdeltype = 'c')),
  ('no orphan user_tiers rows',
     (SELECT count(*) = 0 FROM public.user_tiers t WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = t.user_id))),
  ('no orphan user_recordings rows',
     (SELECT count(*) = 0 FROM public.user_recordings r WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.user_id))),

  -- founders carry-over
  ('at least one founding-member entitlement with no expiry exists',
     (SELECT count(*) >= 1 FROM public.user_entitlements e WHERE e.is_founding_member AND e.expires_at IS NULL)),
  ('every such entitlement has a founders / active / legacy_promo subscription',
     (SELECT count(*) = 0 FROM public.user_entitlements e
       WHERE e.is_founding_member AND e.expires_at IS NULL
         AND NOT EXISTS (SELECT 1 FROM public.subscriptions s WHERE s.user_id = e.user_id
                          AND s.plan = 'founders' AND s.status = 'active' AND s.source = 'legacy_promo'))),
  ('time-limited entitlements were not turned into founders',
     (SELECT count(*) = 0 FROM public.subscriptions s JOIN public.user_entitlements e USING (user_id)
       WHERE s.source = 'legacy_promo' AND e.expires_at IS NOT NULL)),

  -- recordings bucket limits
  ('recordings bucket file_size_limit is 20971520',
     (SELECT file_size_limit = 20971520 FROM storage.buckets WHERE id = 'recordings')),
  ('recordings bucket allows exactly the 8 audio types',
     (SELECT allowed_mime_types @> ARRAY['audio/webm','audio/mp4','audio/mpeg','audio/wav','audio/x-wav','audio/ogg','audio/aac','audio/x-m4a']
             AND array_length(allowed_mime_types, 1) = 8 FROM storage.buckets WHERE id = 'recordings')),
  ('recordings bucket is private', (SELECT NOT public FROM storage.buckets WHERE id = 'recordings'))
)
SELECT CASE WHEN coalesce(ok, false) THEN 'PASS' ELSE 'FAIL' END || ' - ' || name FROM checks;
