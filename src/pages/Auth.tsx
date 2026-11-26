import { useState, useEffect } from "react";
import { motion } from "framer-motion";
import { supabase } from "@/integrations/supabase/client";
import { useNavigate } from "react-router-dom";
import NeuralNetwork from "@/components/SacredGeometry";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { logReferral } from "@/lib/referral";

const Auth = () => {
  const [isLogin, setIsLogin] = useState(true);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  const { toast } = useToast();

  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange(
      (event, session) => {
        if (session) {
          navigate("/");
        }
      }
    );

    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session) navigate("/");
    });

    return () => subscription.unsubscribe();
  }, [navigate]);

  const NEUTRAL = "If an account exists for that email, a reset link is on its way.";
  const validEmail = () => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

  const handleForgot = async () => {
    if (!validEmail()) {
      toast({ title: "Enter your email", description: "Type your email above first.", variant: "destructive" });
      return;
    }
    await supabase.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: `${window.location.origin}/reset-password`,
    });
    toast({ title: "Check your email", description: NEUTRAL });
  };

  const handleMagicLink = async () => {
    if (!validEmail()) {
      toast({ title: "Enter your email", description: "Type your email above first.", variant: "destructive" });
      return;
    }
    await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { shouldCreateUser: false, emailRedirectTo: window.location.origin },
    });
    toast({ title: "Check your email", description: "If an account exists for that email, a sign-in link is on its way." });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isLogin && password.length < 10) {
      toast({ title: "Password too short", description: "Use at least 10 characters.", variant: "destructive" });
      return;
    }
    setLoading(true);

    try {
      if (isLogin) {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        // Log referral attribution on signup
        logReferral(email);
        toast({
          title: "Check your email",
          description: "We sent you a confirmation link to verify your account.",
        });
      }
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setLoading(false);
    }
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
          <p className="text-xs uppercase tracking-[0.3em] text-muted-foreground mb-3">
            Self-Mastery for Men™
          </p>
          <h1 className="font-display text-3xl font-bold text-foreground">
            {isLogin ? "Welcome Back" : "Create Account"}
          </h1>
          <p className="text-sm text-muted-foreground mt-2 normal-case tracking-normal">
            {isLogin
              ? "Sign in to access your identity codes."
              : "Start building your new identity."}
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
            className="bg-card border-border text-foreground placeholder:text-muted-foreground"
          />
          <Input
            type="password"
            placeholder="Password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={isLogin ? undefined : 10}
            className="bg-card border-border text-foreground placeholder:text-muted-foreground"
          />
          {!isLogin && (
            <p className="text-xs text-muted-foreground normal-case tracking-normal -mt-2">At least 10 characters</p>
          )}
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            type="submit"
            disabled={loading}
            className="w-full py-3 rounded-xl bg-primary text-primary-foreground font-display font-bold text-sm uppercase tracking-[0.12em] shadow-glow hover:shadow-[0_0_60px_hsl(195_100%_29%/0.4)] transition-shadow duration-500 disabled:opacity-50"
          >
            {loading ? "..." : isLogin ? "Sign In" : "Create Account"}
          </motion.button>
        </form>

        {isLogin && (
          <div className="flex flex-col items-center gap-2 mt-4 text-xs normal-case tracking-normal">
            <button type="button" onClick={handleForgot} className="text-muted-foreground hover:text-primary transition-colors">
              Forgot password?
            </button>
            <button type="button" onClick={handleMagicLink} className="text-muted-foreground hover:text-primary transition-colors">
              Email me a sign-in link instead
            </button>
          </div>
        )}

        <p className="text-center text-sm text-muted-foreground mt-6 normal-case tracking-normal">
          {isLogin ? "Don't have an account?" : "Already have an account?"}{" "}
          <button
            onClick={() => setIsLogin(!isLogin)}
            className="text-primary hover:underline"
          >
            {isLogin ? "Sign up" : "Sign in"}
          </button>
        </p>

        <div className="text-center mt-4">
          <button
            onClick={() => navigate("/")}
            className="text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            ← Continue without account
          </button>
        </div>
      </motion.div>
    </div>
  );
};

export default Auth;
