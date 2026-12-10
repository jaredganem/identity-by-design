import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import Index from "./pages/Index";
import Auth from "./pages/Auth";
import Install from "./pages/Install";
import Guide from "./pages/Guide";
import AdminInsights from "./pages/AdminInsights";
import Privacy from "./pages/Privacy";
import Terms from "./pages/Terms";
import Pricing from "./pages/Pricing";
import PaymentSuccess from "./pages/PaymentSuccess";
import NotFound from "./pages/NotFound";
import ResetPassword from "./pages/ResetPassword";
import Account from "./pages/Account";
import AccountLink from "./components/AccountLink";
import FreeLimitPrompt from "./components/FreeLimitPrompt";
import { supabase } from "@/integrations/supabase/client";
import { applyPendingPromo } from "@/lib/entitlements";
import InAppBrowserBanner from "./components/InAppBrowserBanner";
import FeedbackButton from "./components/FeedbackButton";
import { captureReferral } from "./lib/referral";

captureReferral();

// After a real (verified) sign-in, carry over legacy promos and redeem any pending code.
supabase.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_IN") {
    setTimeout(() => { applyPendingPromo(); }, 0);
  }
});

const queryClient = new QueryClient();

const App = () => (
  <QueryClientProvider client={queryClient}>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      <InAppBrowserBanner />
      <FeedbackButton />
      <BrowserRouter>
        <AccountLink />
        <FreeLimitPrompt />
        <Routes>
          <Route path="/" element={<Index />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/install" element={<Install />} />
          <Route path="/guide" element={<Guide />} />
          <Route path="/admin/insights" element={<AdminInsights />} />
          <Route path="/privacy" element={<Privacy />} />
          <Route path="/terms" element={<Terms />} />
          <Route path="/pricing" element={<Pricing />} />
          <Route path="/payment-success" element={<PaymentSuccess />} />
          <Route path="/account" element={<Account />} />
          {/* ADD ALL CUSTOM ROUTES ABOVE THE CATCH-ALL "*" ROUTE */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </BrowserRouter>
    </TooltipProvider>
  </QueryClientProvider>
);

export default App;
