-- ============================================================
-- A) FK-safe cleanup
-- ============================================================
DELETE FROM public.user_tiers t
 WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = t.user_id);
DELETE FROM public.user_recordings r
 WHERE NOT EXISTS (SELECT 1 FROM auth.users u WHERE u.id = r.user_id);

ALTER TABLE public.user_tiers
  ADD CONSTRAINT user_tiers_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
ALTER TABLE public.user_recordings
  ADD CONSTRAINT user_recordings_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;
CREATE INDEX IF NOT EXISTS user_recordings_user_id_idx ON public.user_recordings (user_id);

-- ============================================================
-- B) app_config: the ONE flag (enforce_tiers) plus limits
-- ============================================================
ALTER TABLE public.app_config
  ADD COLUMN IF NOT EXISTS free_recording_limit integer NOT NULL DEFAULT 3  CHECK (free_recording_limit >= 0),
  ADD COLUMN IF NOT EXISTS ai_cap_transcribe    integer NOT NULL DEFAULT 200 CHECK (ai_cap_transcribe >= 0),
  ADD COLUMN IF NOT EXISTS ai_cap_personalize   integer NOT NULL DEFAULT 20  CHECK (ai_cap_personalize >= 0),
  ADD COLUMN IF NOT EXISTS ai_cap_build_track   integer NOT NULL DEFAULT 30  CHECK (ai_cap_build_track >= 0);
GRANT SELECT ON public.app_config TO anon, authenticated;
GRANT ALL ON public.app_config TO service_role;

-- ============================================================
-- Subscriptions (written only by service role / SECURITY DEFINER code)
-- ============================================================
CREATE TABLE public.subscriptions (
  user_id                uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  plan                   text NOT NULL DEFAULT 'free'
                           CHECK (plan IN ('free','monthly','annual','founders')),
  status                 text NOT NULL DEFAULT 'none'
                           CHECK (status IN ('active','trialing','past_due','canceled','incomplete','none')),
  current_period_end     timestamptz,
  cancel_at_period_end   boolean NOT NULL DEFAULT false,
  stripe_customer_id     text UNIQUE,
  stripe_subscription_id text UNIQUE,
  source                 text NOT NULL DEFAULT 'none',
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT ON public.subscriptions TO authenticated;
GRANT ALL ON public.subscriptions TO service_role;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER ON public.subscriptions FROM anon, authenticated;
REVOKE ALL ON public.subscriptions FROM anon;
ALTER TABLE public.subscriptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own subscription" ON public.subscriptions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE TRIGGER update_subscriptions_updated_at
  BEFORE UPDATE ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ============================================================
-- AI usage counters (no client access at all)
-- ============================================================
CREATE TABLE public.ai_usage (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  fn      text NOT NULL,
  day     date NOT NULL,
  count   integer NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, fn, day)
);
REVOKE ALL ON public.ai_usage FROM anon, authenticated;
GRANT ALL ON public.ai_usage TO service_role;
ALTER TABLE public.ai_usage ENABLE ROW LEVEL SECURITY;

-- ============================================================
-- Effective tier helpers (internal)
-- ============================================================
CREATE OR REPLACE FUNCTION public._subscription_tier(p_uid uuid)
RETURNS public.user_tier
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((
    SELECT CASE
      WHEN s.plan IN ('monthly','annual')
           AND (s.status IN ('active','trialing')
                OR (s.status = 'past_due'
                    AND s.current_period_end IS NOT NULL
                    AND now() < s.current_period_end + interval '7 days'))
        THEN 'tier2'::public.user_tier
      WHEN s.plan = 'founders' AND s.status = 'active'
        THEN 'tier2'::public.user_tier
      ELSE 'free'::public.user_tier
    END
    FROM public.subscriptions s WHERE s.user_id = p_uid
  ), 'free'::public.user_tier)
$$;
REVOKE ALL ON FUNCTION public._subscription_tier(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._subscription_tier(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public._effective_tier(p_uid uuid)
RETURNS public.user_tier
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_best public.user_tier := 'free';
  v_t    public.user_tier;
BEGIN
  IF p_uid IS NULL THEN RETURN 'free'; END IF;
  SELECT ut.tier INTO v_t FROM public.user_tiers ut WHERE ut.user_id = p_uid;
  IF v_t IS NOT NULL AND public.tier_rank(v_t) > public.tier_rank(v_best) THEN v_best := v_t; END IF;
  v_t := NULL;
  SELECT e.tier INTO v_t FROM public.user_entitlements e
   WHERE e.user_id = p_uid AND (e.expires_at IS NULL OR e.expires_at > now());
  IF v_t IS NOT NULL AND public.tier_rank(v_t) > public.tier_rank(v_best) THEN v_best := v_t; END IF;
  v_t := public._subscription_tier(p_uid);
  IF public.tier_rank(v_t) > public.tier_rank(v_best) THEN v_best := v_t; END IF;
  RETURN v_best;
END $$;
REVOKE ALL ON FUNCTION public._effective_tier(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public._effective_tier(uuid) TO service_role;

-- ============================================================
-- get_my_entitlement: existing columns kept, new columns appended
-- ============================================================
DROP FUNCTION IF EXISTS public.get_my_entitlement();
CREATE FUNCTION public.get_my_entitlement()
RETURNS TABLE (
  tier public.user_tier,
  purchased_tier public.user_tier,
  promo_tier public.user_tier,
  source text,
  promo_code text,
  is_founding_member boolean,
  expires_at timestamptz,
  promo_expired boolean,
  enforce_tiers boolean,
  plan text,
  sub_status text,
  current_period_end timestamptz,
  is_paid boolean,
  free_recording_limit integer,
  recordings_used integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_purchased public.user_tier := 'free';
  v_ent public.user_entitlements%ROWTYPE;
  v_sub public.subscriptions%ROWTYPE;
  v_sub_tier public.user_tier := 'free';
  v_promo_active boolean := false;
  v_promo_rank integer := 0;
  v_enforce boolean := false;
  v_limit integer := 3;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;
  SELECT ut.tier INTO v_purchased FROM public.user_tiers ut WHERE ut.user_id = v_uid;
  v_purchased := coalesce(v_purchased, 'free');
  SELECT * INTO v_ent FROM public.user_entitlements e WHERE e.user_id = v_uid;
  v_promo_active := v_ent.user_id IS NOT NULL AND (v_ent.expires_at IS NULL OR v_ent.expires_at > now());
  v_promo_rank := CASE WHEN v_promo_active THEN public.tier_rank(v_ent.tier) ELSE 0 END;
  SELECT * INTO v_sub FROM public.subscriptions s WHERE s.user_id = v_uid;
  v_sub_tier := public._subscription_tier(v_uid);
  SELECT c.enforce_tiers, c.free_recording_limit INTO v_enforce, v_limit FROM public.app_config c WHERE c.id;

  tier := public._effective_tier(v_uid);
  purchased_tier := v_purchased;
  promo_tier := CASE WHEN v_promo_active THEN v_ent.tier ELSE NULL END;
  source := CASE
    WHEN public.tier_rank(v_sub_tier) > greatest(public.tier_rank(v_purchased), v_promo_rank)
      THEN coalesce(nullif(v_sub.source, 'none'), 'subscription')
    WHEN v_promo_active AND public.tier_rank(v_ent.tier) > public.tier_rank(v_purchased)
      THEN v_ent.source
    WHEN v_purchased <> 'free' THEN 'purchase'
    ELSE 'default' END;
  promo_code := v_ent.promo_code;
  is_founding_member := coalesce(v_ent.is_founding_member, false);
  expires_at := v_ent.expires_at;
  promo_expired := v_ent.user_id IS NOT NULL AND NOT v_promo_active;
  enforce_tiers := coalesce(v_enforce, false);
  plan := coalesce(v_sub.plan, 'free');
  sub_status := coalesce(v_sub.status, 'none');
  current_period_end := v_sub.current_period_end;
  is_paid := tier <> 'free';
  free_recording_limit := coalesce(v_limit, 3);
  SELECT count(*)::integer INTO recordings_used FROM public.user_recordings r WHERE r.user_id = v_uid;
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION public.get_my_entitlement() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_entitlement() TO authenticated, service_role;

-- ============================================================
-- Free-tier recording limit (only when enforce_tiers is true)
-- ============================================================
CREATE OR REPLACE FUNCTION public.enforce_free_recording_limit()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_enforce boolean;
  v_limit integer;
  v_count integer;
BEGIN
  SELECT c.enforce_tiers, c.free_recording_limit INTO v_enforce, v_limit FROM public.app_config c WHERE c.id;
  IF NOT coalesce(v_enforce, false) THEN RETURN NEW; END IF;
  IF public._effective_tier(NEW.user_id) <> 'free' THEN RETURN NEW; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.user_id::text, 0));
  SELECT count(*) INTO v_count FROM public.user_recordings r WHERE r.user_id = NEW.user_id;
  IF v_count >= coalesce(v_limit, 3) THEN
    RAISE EXCEPTION 'free_limit_reached' USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.enforce_free_recording_limit() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS enforce_free_recording_limit ON public.user_recordings;
CREATE TRIGGER enforce_free_recording_limit
  BEFORE INSERT ON public.user_recordings
  FOR EACH ROW EXECUTE FUNCTION public.enforce_free_recording_limit();

CREATE OR REPLACE FUNCTION public.can_upload_recording(p_uid uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_enforce boolean;
  v_limit integer;
  v_rows integer;
  v_objects integer;
BEGIN
  IF p_uid IS NULL THEN RETURN false; END IF;
  IF auth.uid() IS DISTINCT FROM p_uid AND coalesce(auth.role(), '') <> 'service_role' THEN
    RETURN false;
  END IF;
  SELECT c.enforce_tiers, c.free_recording_limit INTO v_enforce, v_limit FROM public.app_config c WHERE c.id;
  IF NOT coalesce(v_enforce, false) THEN RETURN true; END IF;
  IF public._effective_tier(p_uid) <> 'free' THEN RETURN true; END IF;
  SELECT count(*) INTO v_rows FROM public.user_recordings r WHERE r.user_id = p_uid;
  SELECT count(*) INTO v_objects FROM storage.objects o
   WHERE o.bucket_id = 'recordings' AND o.name LIKE p_uid::text || '/%';
  RETURN greatest(v_rows, v_objects) < coalesce(v_limit, 3);
END $$;
REVOKE ALL ON FUNCTION public.can_upload_recording(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.can_upload_recording(uuid) TO authenticated, service_role;

DROP POLICY IF EXISTS "Users can upload recordings" ON storage.objects;
CREATE POLICY "Users can upload recordings" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'recordings'
    AND auth.uid() IS NOT NULL
    AND (storage.foldername(name))[1] = auth.uid()::text
    AND public.can_upload_recording(auth.uid())
  );

-- ============================================================
-- Per-user daily AI usage
-- ============================================================
CREATE OR REPLACE FUNCTION public.bump_ai_usage(p_fn text, p_limit integer, p_uid uuid DEFAULT NULL)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_count integer;
BEGIN
  IF p_uid IS NOT NULL AND p_uid IS DISTINCT FROM v_uid THEN
    IF coalesce(auth.role(), '') <> 'service_role' THEN
      RAISE EXCEPTION 'forbidden' USING ERRCODE = '42501';
    END IF;
    v_uid := p_uid;
  END IF;
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;
  IF p_fn IS NULL OR p_fn NOT IN ('transcribe-clip', 'personalize-prompts', 'build-track') THEN
    RAISE EXCEPTION 'invalid_fn' USING ERRCODE = '22023';
  END IF;
  IF p_limit IS NULL OR p_limit <= 0 THEN RETURN false; END IF;

  INSERT INTO public.ai_usage AS u (user_id, fn, day, count)
  VALUES (v_uid, p_fn, (now() AT TIME ZONE 'utc')::date, 1)
  ON CONFLICT (user_id, fn, day) DO UPDATE SET count = u.count + 1
    WHERE u.count < p_limit
  RETURNING u.count INTO v_count;
  RETURN v_count IS NOT NULL;
END $$;
REVOKE ALL ON FUNCTION public.bump_ai_usage(text, integer, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.bump_ai_usage(text, integer, uuid) TO authenticated, service_role;

-- ============================================================
-- Account deletion: remove ONE user's rows, atomically (service role only)
-- ============================================================
CREATE OR REPLACE FUNCTION public.delete_user_data(p_uid uuid)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email text;
  v_n integer;
  v_out jsonb := '{}'::jsonb;
BEGIN
  IF p_uid IS NULL THEN
    RAISE EXCEPTION 'missing_user' USING ERRCODE = '22023';
  END IF;
  SELECT lower(u.email) INTO v_email FROM auth.users u WHERE u.id = p_uid;

  DELETE FROM public.user_recordings   WHERE user_id = p_uid; GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('user_recordings', v_n);
  DELETE FROM public.user_tiers        WHERE user_id = p_uid; GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('user_tiers', v_n);
  DELETE FROM public.profiles          WHERE user_id = p_uid; GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('profiles', v_n);
  DELETE FROM public.user_entitlements WHERE user_id = p_uid; GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('user_entitlements', v_n);
  DELETE FROM public.promo_redemptions WHERE user_id = p_uid; GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('promo_redemptions', v_n);
  DELETE FROM public.promo_attempts    WHERE user_id = p_uid; GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('promo_attempts', v_n);
  DELETE FROM public.subscriptions     WHERE user_id = p_uid; GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('subscriptions', v_n);
  DELETE FROM public.ai_usage          WHERE user_id = p_uid; GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('ai_usage', v_n);

  IF v_email IS NOT NULL AND v_email <> '' THEN
    -- referral rows that point at this person's own lead rows must go first (FK)
    DELETE FROM public.referrals rf USING public.leads l
     WHERE rf.referred_lead_id = l.id AND lower(l.email) = v_email;
    GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('referrals', v_n);
    DELETE FROM public.leads l WHERE lower(l.email) = v_email;
    GET DIAGNOSTICS v_n = ROW_COUNT; v_out := v_out || jsonb_build_object('leads', v_n);
  END IF;
  RETURN v_out;
END $$;
REVOKE ALL ON FUNCTION public.delete_user_data(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.delete_user_data(uuid) TO service_role;

-- ============================================================
-- Carry over founding members whose access never expires
-- ============================================================
INSERT INTO public.subscriptions (user_id, plan, status, source)
SELECT e.user_id, 'founders', 'active', 'legacy_promo'
  FROM public.user_entitlements e
 WHERE e.is_founding_member = true AND e.expires_at IS NULL
ON CONFLICT (user_id) DO NOTHING;