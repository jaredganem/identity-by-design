CREATE TABLE IF NOT EXISTS public.promo_codes (
  code               text PRIMARY KEY CHECK (code = upper(code)),
  legacy_key         text UNIQUE,
  grants_tier        public.user_tier NOT NULL,
  duration_days      integer CHECK (duration_days IS NULL OR duration_days > 0),
  is_founding_member boolean NOT NULL DEFAULT false,
  active             boolean NOT NULL DEFAULT true,
  max_redemptions    integer CHECK (max_redemptions IS NULL OR max_redemptions > 0),
  redemption_count   integer NOT NULL DEFAULT 0,
  valid_until        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.promo_codes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promo_codes FROM anon, authenticated;

INSERT INTO public.promo_codes (code, legacy_key, grants_tier, duration_days, is_founding_member) VALUES
  ('VIP',         'vip',          'tier2', NULL, true),
  ('FOUNDERSVIP', 'founders_vip', 'tier2', NULL, true),
  ('VIPALL',      'vip_all',      'tier2', NULL, true),
  ('VIPMID',      'vip_mid',      'tier1', NULL, false),
  ('VIPBASIC',    'vip_basic',    'free',  NULL, false),
  ('FREE3',       '3mo_free',     'tier1', 90,   false),
  ('FREE6',       '6mo_free',     'tier2', 180,  false),
  ('EARLYACCESS', 'early_access', 'tier2', 90,   false),
  ('FOUNDERS10',  'founders10',   'tier2', 90,   true)
ON CONFLICT (code) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.user_entitlements (
  user_id            uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  tier               public.user_tier NOT NULL DEFAULT 'free',
  source             text NOT NULL CHECK (source IN ('promo','legacy_promo','admin')),
  promo_code         text REFERENCES public.promo_codes(code),
  is_founding_member boolean NOT NULL DEFAULT false,
  starts_at          timestamptz NOT NULL DEFAULT now(),
  expires_at         timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.user_entitlements ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own entitlement" ON public.user_entitlements
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
CREATE POLICY "Admins can view all entitlements" ON public.user_entitlements
  FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
REVOKE INSERT, UPDATE, DELETE ON public.user_entitlements FROM anon, authenticated;

CREATE TRIGGER update_user_entitlements_updated_at
  BEFORE UPDATE ON public.user_entitlements
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

CREATE TABLE IF NOT EXISTS public.promo_redemptions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  code        text NOT NULL REFERENCES public.promo_codes(code),
  redeemed_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, code)
);
ALTER TABLE public.promo_redemptions ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Users can view own redemptions" ON public.promo_redemptions
  FOR SELECT TO authenticated USING (auth.uid() = user_id);
REVOKE INSERT, UPDATE, DELETE ON public.promo_redemptions FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.promo_attempts (
  id           bigserial PRIMARY KEY,
  user_id      uuid NOT NULL,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS promo_attempts_user_time ON public.promo_attempts (user_id, attempted_at);
ALTER TABLE public.promo_attempts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.promo_attempts FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.app_config (
  id             boolean PRIMARY KEY DEFAULT true CHECK (id),
  enforce_tiers  boolean NOT NULL DEFAULT false,
  updated_at     timestamptz NOT NULL DEFAULT now()
);
INSERT INTO public.app_config (id, enforce_tiers) VALUES (true, false) ON CONFLICT (id) DO NOTHING;
ALTER TABLE public.app_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Anyone can read app config" ON public.app_config FOR SELECT USING (true);
REVOKE INSERT, UPDATE, DELETE ON public.app_config FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.tier_rank(t public.user_tier)
RETURNS integer LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE t WHEN 'tier2' THEN 2 WHEN 'tier1' THEN 1 ELSE 0 END
$$;

CREATE OR REPLACE FUNCTION public.get_my_entitlement()
RETURNS TABLE (
  tier public.user_tier,
  purchased_tier public.user_tier,
  promo_tier public.user_tier,
  source text,
  promo_code text,
  is_founding_member boolean,
  expires_at timestamptz,
  promo_expired boolean,
  enforce_tiers boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_purchased public.user_tier := 'free';
  v_ent public.user_entitlements%ROWTYPE;
  v_promo_active boolean := false;
  v_enforce boolean := false;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'not_authenticated' USING ERRCODE = '28000';
  END IF;
  SELECT ut.tier INTO v_purchased FROM public.user_tiers ut WHERE ut.user_id = v_uid;
  v_purchased := coalesce(v_purchased, 'free');
  SELECT * INTO v_ent FROM public.user_entitlements e WHERE e.user_id = v_uid;
  v_promo_active := v_ent.user_id IS NOT NULL AND (v_ent.expires_at IS NULL OR v_ent.expires_at > now());
  SELECT c.enforce_tiers INTO v_enforce FROM public.app_config c WHERE c.id;

  tier := CASE WHEN v_promo_active AND public.tier_rank(v_ent.tier) > public.tier_rank(v_purchased)
               THEN v_ent.tier ELSE v_purchased END;
  purchased_tier := v_purchased;
  promo_tier := CASE WHEN v_promo_active THEN v_ent.tier ELSE NULL END;
  source := CASE WHEN v_promo_active AND public.tier_rank(v_ent.tier) > public.tier_rank(v_purchased)
                 THEN v_ent.source
                 WHEN v_purchased <> 'free' THEN 'purchase' ELSE 'default' END;
  promo_code := v_ent.promo_code;
  is_founding_member := coalesce(v_ent.is_founding_member, false);
  expires_at := v_ent.expires_at;
  promo_expired := v_ent.user_id IS NOT NULL AND NOT v_promo_active;
  enforce_tiers := coalesce(v_enforce, false);
  RETURN NEXT;
END $$;
REVOKE ALL ON FUNCTION public.get_my_entitlement() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_my_entitlement() TO authenticated;

CREATE OR REPLACE FUNCTION public._apply_promo_entitlement(
  p_user uuid, p_code public.promo_codes, p_source text, p_starts timestamptz)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_expires timestamptz := CASE WHEN p_code.duration_days IS NULL THEN NULL
                                ELSE p_starts + make_interval(days => p_code.duration_days) END;
BEGIN
  INSERT INTO public.user_entitlements AS e
    (user_id, tier, source, promo_code, is_founding_member, starts_at, expires_at)
  VALUES (p_user, p_code.grants_tier, p_source, p_code.code, p_code.is_founding_member, p_starts, v_expires)
  ON CONFLICT (user_id) DO UPDATE SET
    tier = EXCLUDED.tier, source = EXCLUDED.source, promo_code = EXCLUDED.promo_code,
    is_founding_member = e.is_founding_member OR EXCLUDED.is_founding_member,
    starts_at = EXCLUDED.starts_at, expires_at = EXCLUDED.expires_at
  WHERE
    (e.expires_at IS NOT NULL AND e.expires_at <= now())
    OR public.tier_rank(EXCLUDED.tier) > public.tier_rank(e.tier)
    OR (public.tier_rank(EXCLUDED.tier) = public.tier_rank(e.tier)
        AND e.expires_at IS NOT NULL
        AND (EXCLUDED.expires_at IS NULL OR EXCLUDED.expires_at > e.expires_at));
  IF p_code.is_founding_member THEN
    UPDATE public.user_entitlements SET is_founding_member = true WHERE user_id = p_user;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public._apply_promo_entitlement(uuid, public.promo_codes, text, timestamptz) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.redeem_promo_code(p_code text)
RETURNS TABLE (ok boolean, error text, tier public.user_tier, expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_promo public.promo_codes%ROWTYPE;
  v_confirmed timestamptz;
  v_recent_failures integer;
BEGIN
  IF v_uid IS NULL THEN
    RETURN QUERY SELECT false, 'not_authenticated', NULL::public.user_tier, NULL::timestamptz; RETURN;
  END IF;
  SELECT u.email_confirmed_at INTO v_confirmed FROM auth.users u WHERE u.id = v_uid;
  IF v_confirmed IS NULL THEN
    RETURN QUERY SELECT false, 'email_not_verified', NULL::public.user_tier, NULL::timestamptz; RETURN;
  END IF;
  SELECT count(*) INTO v_recent_failures FROM public.promo_attempts a
   WHERE a.user_id = v_uid AND a.attempted_at > now() - interval '1 hour';
  IF v_recent_failures >= 10 THEN
    RETURN QUERY SELECT false, 'too_many_attempts', NULL::public.user_tier, NULL::timestamptz; RETURN;
  END IF;
  IF length(v_code) = 0 OR length(v_code) > 50 THEN
    INSERT INTO public.promo_attempts (user_id) VALUES (v_uid);
    RETURN QUERY SELECT false, 'invalid_code', NULL::public.user_tier, NULL::timestamptz; RETURN;
  END IF;

  SELECT * INTO v_promo FROM public.promo_codes pc WHERE pc.code = v_code FOR UPDATE;
  IF NOT FOUND OR NOT v_promo.active
     OR (v_promo.valid_until IS NOT NULL AND v_promo.valid_until <= now())
     OR (v_promo.max_redemptions IS NOT NULL AND v_promo.redemption_count >= v_promo.max_redemptions) THEN
    INSERT INTO public.promo_attempts (user_id) VALUES (v_uid);
    RETURN QUERY SELECT false, 'invalid_code', NULL::public.user_tier, NULL::timestamptz; RETURN;
  END IF;

  BEGIN
    INSERT INTO public.promo_redemptions (user_id, code) VALUES (v_uid, v_promo.code);
  EXCEPTION WHEN unique_violation THEN
    RETURN QUERY SELECT false, 'already_redeemed', NULL::public.user_tier, NULL::timestamptz; RETURN;
  END;
  UPDATE public.promo_codes SET redemption_count = redemption_count + 1 WHERE code = v_promo.code;

  PERFORM public._apply_promo_entitlement(v_uid, v_promo, 'promo', now());

  RETURN QUERY SELECT true, NULL::text, e.tier, e.expires_at
    FROM public.user_entitlements e WHERE e.user_id = v_uid;
END $$;
REVOKE ALL ON FUNCTION public.redeem_promo_code(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.redeem_promo_code(text) TO authenticated;

ALTER TABLE public.app_config ADD COLUMN IF NOT EXISTS legacy_promo_cutoff timestamptz;
UPDATE public.app_config SET legacy_promo_cutoff = coalesce(legacy_promo_cutoff, now()) WHERE id;

CREATE OR REPLACE FUNCTION public.claim_legacy_promo()
RETURNS TABLE (ok boolean, tier public.user_tier, expires_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text; v_confirmed timestamptz; v_cutoff timestamptz;
  v_lead record; v_promo public.promo_codes%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN RETURN QUERY SELECT false, NULL::public.user_tier, NULL::timestamptz; RETURN; END IF;
  SELECT lower(u.email), u.email_confirmed_at INTO v_email, v_confirmed FROM auth.users u WHERE u.id = v_uid;
  SELECT c.legacy_promo_cutoff INTO v_cutoff FROM public.app_config c WHERE c.id;
  IF v_confirmed IS NULL OR v_email IS NULL OR v_cutoff IS NULL THEN
    RETURN QUERY SELECT false, NULL::public.user_tier, NULL::timestamptz; RETURN;
  END IF;
  SELECT l.promo_tier, l.created_at INTO v_lead
    FROM public.leads l JOIN public.promo_codes pc ON pc.legacy_key = l.promo_tier
   WHERE lower(l.email) = v_email AND l.promo_tier IS NOT NULL AND l.created_at < v_cutoff
   ORDER BY public.tier_rank(pc.grants_tier) DESC, pc.duration_days IS NULL DESC, l.created_at ASC
   LIMIT 1;
  IF NOT FOUND THEN RETURN QUERY SELECT false, NULL::public.user_tier, NULL::timestamptz; RETURN; END IF;
  SELECT * INTO v_promo FROM public.promo_codes WHERE legacy_key = v_lead.promo_tier;
  INSERT INTO public.promo_redemptions (user_id, code) VALUES (v_uid, v_promo.code) ON CONFLICT DO NOTHING;
  PERFORM public._apply_promo_entitlement(v_uid, v_promo, 'legacy_promo', v_lead.created_at);
  RETURN QUERY SELECT true, e.tier, e.expires_at FROM public.user_entitlements e WHERE e.user_id = v_uid;
END $$;
REVOKE ALL ON FUNCTION public.claim_legacy_promo() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_legacy_promo() TO authenticated;

INSERT INTO public.promo_redemptions (user_id, code)
SELECT DISTINCT ON (u.id) u.id, pc.code
  FROM auth.users u
  JOIN public.leads l ON lower(l.email) = lower(u.email)
  JOIN public.promo_codes pc ON pc.legacy_key = l.promo_tier
 WHERE l.promo_tier IS NOT NULL
 ORDER BY u.id, public.tier_rank(pc.grants_tier) DESC, pc.duration_days IS NULL DESC, l.created_at ASC
ON CONFLICT DO NOTHING;

INSERT INTO public.user_entitlements (user_id, tier, source, promo_code, is_founding_member, starts_at, expires_at)
SELECT DISTINCT ON (u.id) u.id, pc.grants_tier, 'legacy_promo', pc.code,
       (pc.is_founding_member OR coalesce(l.is_founding_member, false)),
       l.created_at,
       CASE WHEN pc.duration_days IS NULL THEN NULL ELSE l.created_at + make_interval(days => pc.duration_days) END
  FROM auth.users u
  JOIN public.leads l ON lower(l.email) = lower(u.email)
  JOIN public.promo_codes pc ON pc.legacy_key = l.promo_tier
 WHERE l.promo_tier IS NOT NULL
 ORDER BY u.id, public.tier_rank(pc.grants_tier) DESC, pc.duration_days IS NULL DESC, l.created_at ASC
ON CONFLICT (user_id) DO NOTHING;

CREATE OR REPLACE FUNCTION public.strip_client_promo_fields()
RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path = public AS $$
BEGIN
  IF current_user IN ('anon', 'authenticated') THEN
    NEW.promo_tier := NULL;
    NEW.is_founding_member := false;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS strip_client_promo_fields ON public.leads;
CREATE TRIGGER strip_client_promo_fields BEFORE INSERT ON public.leads
  FOR EACH ROW EXECUTE FUNCTION public.strip_client_promo_fields();