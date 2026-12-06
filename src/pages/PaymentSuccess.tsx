import { useEffect, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { motion } from "framer-motion";
import NeuralNetwork from "@/components/SacredGeometry";
import { useTier } from "@/hooks/use-tier";
import { CheckCircle } from "lucide-react";
import { Button } from "@/components/ui/button";

const tierCopy = {
  tier1: {
    label: "Pro",
    headline: "You're now Pro.",
    subtitle: "Your identity installation just got serious.",
  },
  tier2: {
    label: "Elite",
    headline: "You're now Elite.",
    subtitle: "The full installation is yours.",
  },
};

// Shown when the server reports no paid plan (or has not answered yet).
const neutralCopy = {
  loading: { label: "Plan", headline: "Checking your plan", subtitle: "One moment" },
  free: { label: "Plan", headline: "No paid plan found", subtitle: "Current plan: Free" },
};

// After a Stripe return (session_id in the URL) the webhook can lag behind the redirect:
// re-check the server entitlement every 2 seconds for up to 20 seconds.
const POLL_INTERVAL_MS = 2000;
const POLL_ATTEMPTS = 10;

const PaymentSuccess = () => {
  const navigate = useNavigate();
  // The plan shown here comes ONLY from the server entitlement. URL parameters are ignored.
  const { refresh, tier, loading: tierLoading, entitlement } = useTier();
  const [refreshPending, setRefreshPending] = useState(true);
  const [lookupFailed, setLookupFailed] = useState(false);
  // Only the presence of session_id matters. Its value and every tier parameter are ignored.
  const [searchParams] = useSearchParams();
  const hasSessionId = !!searchParams.get("session_id");
  const [pollDone, setPollDone] = useState(!hasSessionId);
  const pollAttempts = useRef(0);
  const hasPaidTier = !!entitlement && (tier === "tier1" || tier === "tier2");
  const lookupLoading = !lookupFailed && (refreshPending || tierLoading);
  const paid = !lookupLoading && !lookupFailed && hasPaidTier;
  const loading = lookupLoading || (!paid && !pollDone);
  const copy = loading ? neutralCopy.loading : paid ? tierCopy[tier] : neutralCopy.free;
  const [countdown, setCountdown] = useState(5);

  useEffect(() => {
    let canceled = false;
    setRefreshPending(true);
    setLookupFailed(false);
    // A failed lookup must leave the page in the free state, even if the hook stays loading.
    void refresh().catch(() => {
      if (!canceled) setLookupFailed(true);
    }).finally(() => {
      if (!canceled) setRefreshPending(false);
    });
    return () => { canceled = true; };
  }, [refresh]);

  useEffect(() => {
    if (pollDone || hasPaidTier) return;
    let canceled = false;
    const interval = setInterval(() => {
      pollAttempts.current += 1;
      const last = pollAttempts.current >= POLL_ATTEMPTS;
      if (last) clearInterval(interval);
      void refresh()
        .then(() => { if (!canceled) setLookupFailed(false); })
        .catch(() => {})
        .finally(() => { if (last && !canceled) setPollDone(true); });
    }, POLL_INTERVAL_MS);
    return () => {
      canceled = true;
      clearInterval(interval);
    };
  }, [pollDone, hasPaidTier, refresh]);

  useEffect(() => {
    if (!paid) return;
    // Give the confirmed paid result a full five seconds before leaving.
    setCountdown(5);
    const timer = setTimeout(() => navigate("/"), 5000);
    const interval = setInterval(() => setCountdown((c) => Math.max(0, c - 1)), 1000);

    return () => {
      clearTimeout(timer);
      clearInterval(interval);
    };
  }, [navigate, paid]);

  return (
    <div className="min-h-screen bg-sacred relative overflow-hidden flex items-center justify-center">
      <NeuralNetwork />
      <motion.div
        initial={{ opacity: 0, scale: 0.9 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.8, ease: "easeOut" }}
        className="relative z-10 text-center px-6 max-w-md mx-auto space-y-6"
      >
        <motion.div
          initial={{ scale: 0 }}
          animate={{ scale: 1 }}
          transition={{ delay: 0.3, type: "spring", stiffness: 200 }}
        >
          <CheckCircle className="w-16 h-16 text-primary mx-auto" strokeWidth={1.5} />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ delay: 0.5 }}
          className="space-y-2"
        >
          <p className="text-xs uppercase tracking-[0.3em] text-primary font-display">
            {paid ? `${copy.label} Unlocked` : copy.label}
          </p>
          <h1 className="font-display text-3xl md:text-4xl text-foreground">
            {copy.headline}
          </h1>
          <p className="text-muted-foreground text-sm normal-case tracking-normal">
            {copy.subtitle}
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 1 }}
          className="pt-4 space-y-3"
        >
          <Button
            onClick={() => navigate("/")}
            className="w-full h-auto py-3 rounded-xl font-display font-bold text-sm uppercase tracking-[0.12em] shadow-glow transition-shadow duration-500"
          >
            {paid ? "Start Building" : "Back to home"}
          </Button>
          {paid && (
            <p className="text-xs text-muted-foreground">
              Redirecting in {countdown}s...
            </p>
          )}
        </motion.div>
      </motion.div>
    </div>
  );
};

export default PaymentSuccess;
