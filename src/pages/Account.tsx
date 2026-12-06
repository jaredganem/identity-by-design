import { useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { useSession } from "@/hooks/use-session";
import { useTier } from "@/hooks/use-tier";
import { clearLocalAccountState, notifyTierChanged, type Entitlement } from "@/lib/entitlements";
import { openBillingPortal } from "@/lib/checkout";
import { toast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const PLAN_LABELS: Record<string, string> = { free: "Free", monthly: "Monthly", annual: "Annual", founders: "Founders" };
const ACCESS_LABELS: Record<string, string> = { free: "Free", tier1: "Pro", tier2: "Elite" };
const STATUS_LABELS: Record<string, string> = {
  active: "Active",
  trialing: "Trialing",
  past_due: "Past due",
  canceled: "Canceled",
  incomplete: "Incomplete",
  none: "None",
};
const SOURCE_LABELS: Record<string, string> = {
  promo: "Promo",
  legacy_promo: "Promo",
  stripe: "Stripe",
  subscription: "Subscription",
  purchase: "Purchase",
  admin: "Admin",
  default: "None",
  none: "None",
};

export const DELETE_CONFIRM_WORD = "DELETE";

function formatDate(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  return isNaN(d.getTime()) ? null : d.toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" });
}

/** Plan rows shown on the Account screen, all taken from the server entitlement. */
export function describePlan(ent: Entitlement | null): { label: string; value: string }[] {
  const plan = ent?.plan ?? "free";
  const rows = [
    { label: "Plan", value: PLAN_LABELS[plan] ?? "Free" },
    { label: "Access", value: ACCESS_LABELS[ent?.tier ?? "free"] ?? "Free" },
    { label: "Status", value: STATUS_LABELS[ent?.sub_status ?? "none"] ?? "None" },
  ];
  const periodEnd = formatDate(ent?.current_period_end ?? null);
  const promoEnd = formatDate(ent?.expires_at ?? null);
  if (plan !== "free" && periodEnd) {
    rows.push({ label: ent?.sub_status === "canceled" ? "Ends on" : "Renews on", value: periodEnd });
  } else if (promoEnd && !ent?.promo_expired) {
    rows.push({ label: "Ends on", value: promoEnd });
  }
  rows.push({ label: "Source", value: SOURCE_LABELS[ent?.source ?? "default"] ?? "None" });
  return rows;
}

const PlanRows = ({ ent }: { ent: Entitlement | null }) => (
  <dl className="space-y-2">
    {describePlan(ent).map((row) => (
      <div key={row.label} className="flex items-center justify-between gap-4 text-sm normal-case tracking-normal">
        <dt className="text-muted-foreground">{row.label}</dt>
        <dd className="text-foreground">{row.value}</dd>
      </div>
    ))}
  </dl>
);

const Account = () => {
  const navigate = useNavigate();
  const { user, loading: sessionLoading } = useSession();
  const { entitlement, loading: planLoading } = useTier();
  const [showManage, setShowManage] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [confirmText, setConfirmText] = useState("");
  const [busy, setBusy] = useState(false);
  // The caller's own subscription row (RLS: own row only). Only the Stripe ids are read here.
  const { data: billing } = useQuery({
    queryKey: ["billing-row", user?.id],
    enabled: !!user,
    queryFn: async () => {
      const { data } = await supabase
        .from("subscriptions")
        .select("stripe_customer_id, stripe_subscription_id, status")
        .eq("user_id", user!.id)
        .maybeSingle();
      return data ?? null;
    },
  });
  const hasBillingAccount = !!billing?.stripe_customer_id;
  const hasLiveSubscription =
    !!billing?.stripe_subscription_id && ["active", "trialing", "past_due"].includes(billing.status);

  if (sessionLoading) {
    return (
      <div className="min-h-screen bg-sacred flex items-center justify-center">
        <p className="text-sm text-muted-foreground normal-case tracking-normal">Loading</p>
      </div>
    );
  }
  if (!user) return <Navigate to="/auth" replace />;

  const finishLocally = () => {
    clearLocalAccountState();
    notifyTierChanged();
    navigate("/");
  };

  const handleSignOut = async () => {
    setBusy(true);
    const { error } = await supabase.auth.signOut({ scope: "global" });
    // If the global sign-out could not reach the server, still end the session on this device.
    if (error) await supabase.auth.signOut({ scope: "local" });
    setBusy(false);
    finishLocally();
  };

  const handleDelete = async () => {
    if (confirmText !== DELETE_CONFIRM_WORD) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("delete-account", { method: "POST" });
      let code: string | null = (data as { error?: string } | null)?.error ?? null;
      if (error) {
        try {
          const body = await (error as { context?: Response }).context?.json();
          code = body?.error ?? "server_error";
        } catch {
          code = "server_error";
        }
      }
      if (code === "active_subscription") {
        toast({
          variant: "destructive",
          title: "Your subscription could not be canceled",
          description: "Cancel it in Manage billing, then delete your account",
        });
        return;
      }
      if (code || !(data as { ok?: boolean } | null)?.ok) {
        toast({ variant: "destructive", title: "Could not delete account" });
        return;
      }
      // The account no longer exists on the server: end the session on this device only.
      await supabase.auth.signOut({ scope: "local" });
      setShowDelete(false);
      toast({ title: "Account deleted" });
      finishLocally();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-sacred">
      <main className="max-w-md mx-auto px-6 py-12 space-y-6">
        <div className="flex items-center justify-between">
          <h1 className="font-display text-2xl text-foreground">Account</h1>
          <Link to="/" className="text-xs text-muted-foreground hover:text-foreground underline underline-offset-4 normal-case tracking-normal">
            Back
          </Link>
        </div>

        <section className="rounded-2xl border border-border bg-card/80 p-5 space-y-1">
          <p className="text-xs text-muted-foreground normal-case tracking-normal">Signed in as</p>
          <p className="text-sm text-foreground normal-case tracking-normal break-all" data-testid="account-email">
            {user.email}
          </p>
        </section>

        <section className="rounded-2xl border border-border bg-card/80 p-5 space-y-4" aria-label="Current plan">
          <h2 className="font-display text-sm text-foreground">Current plan</h2>
          {planLoading && !entitlement ? (
            <p className="text-sm text-muted-foreground normal-case tracking-normal">Loading</p>
          ) : (
            <PlanRows ent={entitlement} />
          )}
          <Button
            variant="outline"
            className="w-full"
            aria-expanded={showManage}
            onClick={() => setShowManage((v) => !v)}
          >
            Manage subscription
          </Button>
          {showManage && (
            <div className="rounded-xl border border-border bg-background/60 p-4 space-y-3" data-testid="manage-panel">
              <PlanRows ent={entitlement} />
{hasBillingAccount ? (
                <Button className="w-full" disabled={busy} onClick={() => void openBillingPortal()}>
                  Manage billing
                </Button>
              ) : (
                <p className="text-xs text-muted-foreground normal-case tracking-normal">No billing account yet</p>
              )}
            </div>
          )}
        </section>

        <section className="space-y-3">
          <Button variant="secondary" className="w-full" disabled={busy} onClick={handleSignOut}>
            Sign out on all devices
          </Button>
          <Button
            variant="destructive"
            className="w-full"
            disabled={busy}
            onClick={() => { setConfirmText(""); setShowDelete(true); }}
          >
            Delete account
          </Button>
        </section>
      </main>

      <AlertDialog open={showDelete} onOpenChange={(open) => { if (!busy) setShowDelete(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete account?</AlertDialogTitle>
            <AlertDialogDescription className="normal-case tracking-normal">
              This permanently removes your account, your saved recordings, your plan and promo records, and your sign-up details. This cannot be undone.
            </AlertDialogDescription>
            {hasLiveSubscription && (
              <p className="text-sm text-muted-foreground normal-case tracking-normal" data-testid="delete-cancels-note">
                Deleting your account cancels your subscription first.
              </p>
            )}
          </AlertDialogHeader>
          <div className="space-y-2">
            <Label htmlFor="delete-confirm" className="normal-case tracking-normal">Type DELETE to confirm</Label>
            <Input
              id="delete-confirm"
              value={confirmText}
              onChange={(e) => setConfirmText(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={busy || confirmText !== DELETE_CONFIRM_WORD}
              onClick={handleDelete}
            >
              Delete my account
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
};

export default Account;
