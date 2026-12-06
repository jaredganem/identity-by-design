CREATE TABLE public.stripe_events (
  event_id    text PRIMARY KEY,
  type        text NOT NULL,
  received_at timestamptz DEFAULT now()
);
REVOKE ALL ON public.stripe_events FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.stripe_events TO service_role;
ALTER TABLE public.stripe_events ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.stripe_events IS 'Stripe webhook idempotency log. Service role only; RLS on with no client policies.';