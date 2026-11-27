CREATE OR REPLACE FUNCTION public.claim_legacy_promo()
 RETURNS TABLE(ok boolean, tier user_tier, expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
    FROM public.leads l JOIN public.promo_codes pc ON pc.legacy_key = l.promo_tier AND pc.active
   WHERE lower(l.email) = v_email AND l.promo_tier IS NOT NULL AND l.created_at < v_cutoff
   ORDER BY public.tier_rank(pc.grants_tier) DESC, pc.duration_days IS NULL DESC, l.created_at ASC
   LIMIT 1;
  IF NOT FOUND THEN RETURN QUERY SELECT false, NULL::public.user_tier, NULL::timestamptz; RETURN; END IF;
  SELECT * INTO v_promo FROM public.promo_codes WHERE legacy_key = v_lead.promo_tier;
  INSERT INTO public.promo_redemptions (user_id, code) VALUES (v_uid, v_promo.code) ON CONFLICT DO NOTHING;
  PERFORM public._apply_promo_entitlement(v_uid, v_promo, 'legacy_promo', v_lead.created_at);
  RETURN QUERY SELECT true, e.tier, e.expires_at FROM public.user_entitlements e WHERE e.user_id = v_uid;
END $function$;