import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowRight, X, Shield, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { trackEvent } from "@/lib/analytics";
import { logReferral, getReferralCode } from "@/lib/referral";
import { PENDING_PROMO_KEY } from "@/lib/entitlements";

const STORAGE_KEY = "smfm_lead";

export function hasLeadCaptured(): boolean {
  try {
    return !!localStorage.getItem(STORAGE_KEY);
  } catch {
    return false;
  }
}

/** Grab UTM params from the current URL */
function getUtmParams(): Record<string, string | null> {
  try {
    const params = new URLSearchParams(window.location.search);
    return {
      utm_source: params.get("utm_source"),
      utm_medium: params.get("utm_medium"),
      utm_campaign: params.get("utm_campaign"),
      utm_term: params.get("utm_term"),
      utm_content: params.get("utm_content"),
    };
  } catch {
    return { utm_source: null, utm_medium: null, utm_campaign: null, utm_term: null, utm_content: null };
  }
}

export interface SaveLeadResult {
  emailSent: boolean;
  error?: string;
}

/** Send (or resend) a secure sign-in link. Skips if already signed in as this email. */
export async function sendSignInLink(email: string, firstName?: string): Promise<SaveLeadResult> {
  try {
    const { data: { session } } = await supabase.auth.getSession();
    if (session?.user?.email && session.user.email.toLowerCase() === email.toLowerCase()) {
      return { emailSent: false };
    }
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: window.location.origin,
        shouldCreateUser: true,
        data: firstName ? { display_name: firstName } : undefined,
      },
    });
    if (error) return { emailSent: false, error: error.message };
    return { emailSent: true };
  } catch (e) {
    return { emailSent: false, error: e instanceof Error ? e.message : "Could not send sign-in link" };
  }
}

export async function saveLead(firstName: string, email: string, promoCode?: string, lastName?: string): Promise<SaveLeadResult> {
  const upperCode = (promoCode || "").trim().toUpperCase();

  // Capture referral code from sessionStorage and UTM params from URL
  const refCode = getReferralCode();
  const utms = getUtmParams();

  // UX marker only — never an entitlement.
  localStorage.setItem(STORAGE_KEY, JSON.stringify({ name: firstName, lastName, email, ts: Date.now() }));
  if (upperCode) {
    // Applied server-side after the email is confirmed (see applyPendingPromo).
    localStorage.setItem(PENDING_PROMO_KEY, upperCode);
  }

  try {
    const { data: rows, error: leadErr } = await supabase.rpc("submit_lead" as any, {
      p_name: firstName,
      p_last_name: lastName || null,
      p_email: email,
      p_ref_code: refCode || null,
      p_utm_source: utms.utm_source ?? null,
      p_utm_medium: utms.utm_medium ?? null,
      p_utm_campaign: utms.utm_campaign ?? null,
      p_utm_term: utms.utm_term ?? null,
      p_utm_content: utms.utm_content ?? null,
    } as any);
    if (leadErr) console.warn("[Lead] submit_lead failed:", leadErr);
    const data = (Array.isArray(rows) ? rows[0] : rows) as { id?: string; referral_code?: string | null } | null;
    trackEvent("lead_captured", { has_promo_code: !!upperCode, ref_code: refCode });

    if (data?.id) {
      await logReferral(email, data.id);
      if (data.referral_code) {
        localStorage.setItem("smfm_ref_code", data.referral_code);
      }
    }
  } catch (e) {
    console.warn("[Lead] insert failed:", e);
  }

  return sendSignInLink(email, firstName);
}

interface LeadCaptureGateProps {
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}

const LeadCaptureGate = ({ open, onClose, onSuccess }: LeadCaptureGateProps) => {
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [email, setEmail] = useState("");
  const [promoCode, setPromoCode] = useState("");
  const [showPromo, setShowPromo] = useState(false);
  const [error, setError] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(0);
  const [resendMsg, setResendMsg] = useState("");

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const handleResend = async () => {
    if (!sentTo || cooldown > 0) return;
    setResendMsg("");
    const res = await sendSignInLink(sentTo, firstName.trim());
    if (res.error) {
      // No cooldown on failure — let the user retry immediately.
      setResendMsg("Couldn't resend right now. Try again shortly.");
      return;
    }
    setCooldown(60);
    setResendMsg("Link sent again.");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedFirst = firstName.trim();
    const trimmedLast = lastName.trim();
    const trimmedEmail = email.trim();

    if (!trimmedFirst) {
      setError("Enter your first name to continue.");
      return;
    }
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("Enter a valid email address.");
      return;
    }

    setSubmitting(true);
    const res = await saveLead(trimmedFirst, trimmedEmail, promoCode, trimmedLast || undefined);
    setSubmitting(false);
    setError("");
    if (!res.emailSent && !res.error) {
      // Already signed in as this email — nothing to confirm.
      onSuccess();
      return;
    }
    if (res.error) {
      // The sign-in link was NOT sent — keep the form visible so the user can retry.
      console.warn("[Lead] sign-in link failed:", res.error);
      setError("We couldn't send your sign-in link right now. Please check the email address and try again.");
      return;
    }
    setSentTo(trimmedEmail);
    setCooldown(60);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center px-4 pb-0 sm:pb-0 overflow-y-auto overscroll-contain"
        >
          {/* Backdrop */}
          <div className="absolute inset-0 bg-background/80 backdrop-blur-sm" onClick={onClose} />

          {/* Modal */}
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            transition={{ duration: 0.3 }}
            className="relative w-full max-w-md rounded-2xl sm:rounded-2xl rounded-b-none bg-gradient-card border border-border shadow-card p-6 sm:p-8 space-y-4 sm:space-y-6 max-h-[80dvh] overflow-y-auto overscroll-contain mb-0 sm:mb-auto"
          >
            {/* Close */}
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-1.5 rounded-lg text-muted-foreground hover:text-foreground transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            {sentTo ? (
              <div className="text-center space-y-4">
                <Mail className="w-8 h-8 text-primary mx-auto" />
                <h3 className="font-display text-2xl text-foreground">
                  Check your <span className="text-primary text-glow">inbox</span>
                </h3>
                <p className="text-sm text-muted-foreground normal-case tracking-normal">
                  We sent a secure sign-in link to <span className="text-foreground">{sentTo}</span>. Open it on this device to save your library to the cloud and use AI features. You can keep recording meanwhile.
                </p>
                <Button
                  type="button"
                  onClick={onSuccess}
                  className="w-full h-12 bg-primary text-primary-foreground font-display text-sm tracking-wider hover:shadow-glow transition-all"
                >
                  Continue
                  <ArrowRight className="w-4 h-4 ml-2" />
                </Button>
                <button
                  type="button"
                  onClick={handleResend}
                  disabled={cooldown > 0}
                  className="text-xs text-muted-foreground hover:text-primary transition-colors underline underline-offset-2 disabled:no-underline disabled:opacity-60"
                >
                  {cooldown > 0 ? `Resend link in ${cooldown}s` : "Resend link"}
                </button>
                {resendMsg && <p className="text-xs text-muted-foreground">{resendMsg}</p>}
              </div>
            ) : (
            <>
            {/* Header */}
            <div className="text-center space-y-2">
              <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground">
                Self-Mastery for Men™
              </p>
              <h3 className="font-display text-2xl text-foreground">
                Start Your{" "}
                <span className="text-primary text-glow">Free Trial</span>
              </h3>
              <p className="text-sm text-muted-foreground normal-case tracking-normal">
                Enter your name and email to unlock the full identity installation experience.
              </p>
            </div>

            {/* Form */}
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="flex gap-3">
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                    First Name
                  </label>
                  <input
                    type="text"
                    value={firstName}
                    onChange={(e) => { setFirstName(e.target.value); setError(""); }}
                    placeholder="First name"
                    maxLength={100}
                    className="w-full h-11 px-4 text-sm rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
                    autoFocus
                  />
                </div>
                <div className="flex-1 space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                    Last Name <span className="text-muted-foreground/50 normal-case">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={lastName}
                    onChange={(e) => setLastName(e.target.value)}
                    placeholder="Last name"
                    maxLength={100}
                    className="w-full h-11 px-4 text-sm rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
                  />
                </div>
              </div>
              <div className="space-y-1.5">
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => { setEmail(e.target.value); setError(""); }}
                  placeholder="your@email.com"
                  maxLength={255}
                  className="w-full h-11 px-4 text-sm rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
                />
              </div>

              {/* Promo code toggle */}
              {!showPromo ? (
                <button
                  type="button"
                  onClick={() => setShowPromo(true)}
                  className="text-xs text-muted-foreground hover:text-primary transition-colors underline underline-offset-2"
                >
                  Have a promo code?
                </button>
              ) : (
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                    Promo Code
                  </label>
                  <input
                    type="text"
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value)}
                    placeholder="Enter code"
                    maxLength={50}
                    className="w-full h-11 px-4 text-sm rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground/50 focus:outline-none focus:border-primary focus:ring-1 focus:ring-primary/30 transition-colors"
                  />
                  <p className="text-xs text-muted-foreground normal-case tracking-normal">
                    Your code is applied after you confirm your email.
                  </p>
                </div>
              )}

              {error && (
                <div className="space-y-2">
                  <p className="text-xs text-destructive">{error}</p>
                  <button
                    type="button"
                    onClick={onSuccess}
                    className="text-xs text-muted-foreground hover:text-primary transition-colors underline underline-offset-2"
                  >
                    Continue without saving to the cloud
                  </button>
                </div>
              )}

              <Button
                type="submit"
                disabled={submitting}
                className="w-full h-12 bg-primary text-primary-foreground font-display text-sm tracking-wider hover:shadow-glow transition-all"
              >
                {submitting ? "Unlocking..." : "Unlock Access"}
                <ArrowRight className="w-4 h-4 ml-2" />
              </Button>
            </form>

            {/* Trust */}
            <div className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
              <Shield className="w-3 h-3" />
              <span className="normal-case tracking-normal">No spam. No credit card. Just identity work.</span>
            </div>
            </>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default LeadCaptureGate;
