CREATE OR REPLACE FUNCTION public.submit_lead(p_name text, p_last_name text, p_email text, p_ref_code text, p_utm_source text, p_utm_medium text, p_utm_campaign text, p_utm_term text, p_utm_content text)
RETURNS TABLE(id uuid, referral_code text)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_name text := btrim(coalesce(p_name, ''));
  v_last text := nullif(btrim(coalesce(p_last_name, '')), '');
  v_email text := lower(btrim(coalesce(p_email, '')));
BEGIN
  IF v_name = '' OR length(v_name) > 100 THEN
    RAISE EXCEPTION 'Invalid name' USING ERRCODE = '22023';
  END IF;
  IF v_last IS NOT NULL AND length(v_last) > 100 THEN
    RAISE EXCEPTION 'Invalid last name' USING ERRCODE = '22023';
  END IF;
  IF length(v_email) > 255 OR v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'Invalid email' USING ERRCODE = '22023';
  END IF;
  RETURN QUERY
  INSERT INTO public.leads AS l (name, last_name, email, ref_code, utm_source, utm_medium, utm_campaign, utm_term, utm_content)
  VALUES (v_name, v_last, v_email, left(p_ref_code, 100), left(p_utm_source, 255), left(p_utm_medium, 255), left(p_utm_campaign, 255), left(p_utm_term, 255), left(p_utm_content, 255))
  RETURNING l.id, l.referral_code;
END;
$$;
REVOKE ALL ON FUNCTION public.submit_lead(text, text, text, text, text, text, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_lead(text, text, text, text, text, text, text, text, text) TO anon, authenticated;