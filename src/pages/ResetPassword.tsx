import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import NeuralNetwork from "@/components/SacredGeometry";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

const ResetPassword = () => {
  const [status, setStatus] = useState<"waiting" | "ready" | "invalid">("waiting");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    const isRecoveryLink = window.location.hash.includes("type=recovery");
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setStatus("ready");
    });
    // If the recovery event already fired before mount, the session exists now.
    const timer = setTimeout(async () => {
      const { data: { session } } = await supabase.auth.getSession();
      setStatus((s) => (s === "ready" ? s : session && isRecoveryLink ? "ready" : "invalid"));
    }, 1500);
    return () => { subscription.unsubscribe(); clearTimeout(timer); };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 10) {
      toast({ title: "Password too short", description: "Use at least 10 characters.", variant: "destructive" });
      return;
    }
    if (password !== confirm) {
      toast({ title: "Passwords don't match", description: "Type the same password twice.", variant: "destructive" });
      return;
    }
    setLoading(true);
    const { error } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (error) {
      toast({ title: "Couldn't update password", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Password updated", description: "You're signed in." });
    navigate("/");
  };

  return (
    <div className="min-h-screen bg-sacred relative overflow-hidden flex items-center justify-center">
      <NeuralNetwork />
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6 }}
        className="relative z-10 w-full max-w-sm mx-auto px-6"
      >
        <div className="text-center mb-8">
          <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground mb-3">Self-Mastery for Men™</p>
          <h1 className="font-display text-3xl font-bold text-foreground">Set a New Password</h1>
        </div>

        {status === "waiting" && (
          <p className="text-center text-sm text-muted-foreground normal-case tracking-normal">Checking your link…</p>
        )}

        {status === "invalid" && (
          <div className="text-center space-y-4">
            <p className="text-sm text-muted-foreground normal-case tracking-normal">This link is invalid or expired.</p>
            <Link to="/auth" className="text-primary hover:underline text-sm">Back to sign in</Link>
          </div>
        )}

        {status === "ready" && (
          <form onSubmit={handleSubmit} className="space-y-4">
            <Input type="password" placeholder="New password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10}
              className="bg-card border-border text-foreground placeholder:text-muted-foreground" />
            <Input type="password" placeholder="Confirm new password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required minLength={10}
              className="bg-card border-border text-foreground placeholder:text-muted-foreground" />
            <p className="text-xs text-muted-foreground normal-case tracking-normal -mt-2">At least 10 characters</p>
            <button type="submit" disabled={loading}
              className="w-full py-3 rounded-xl bg-primary text-primary-foreground font-display font-bold text-sm uppercase tracking-[0.12em] shadow-glow transition-shadow duration-500 disabled:opacity-50">
              {loading ? "..." : "Update Password"}
            </button>
          </form>
        )}
      </motion.div>
    </div>
  );
};

export default ResetPassword;
