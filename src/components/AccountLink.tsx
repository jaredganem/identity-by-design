import { Link, useLocation } from "react-router-dom";
import { User as UserIcon } from "lucide-react";
import { useSession } from "@/hooks/use-session";

// Screens where the link would point at the screen itself or get in the way.
const HIDDEN_ON = ["/auth", "/reset-password", "/account"];

/** Small top-right element on every main screen: "Sign in" when signed out, "Account" when signed in. */
const AccountLink = () => {
  const { user, loading } = useSession();
  const { pathname } = useLocation();

  if (loading || HIDDEN_ON.includes(pathname)) return null;

  const signedIn = !!user;
  return (
    <Link
      to={signedIn ? "/account" : "/auth"}
      data-testid="account-link"
      className="fixed top-3 right-3 z-40 inline-flex items-center gap-1.5 rounded-full border border-border bg-card/80 backdrop-blur-sm px-3 py-1.5 text-xs text-foreground hover:border-primary/50 hover:text-primary transition-colors normal-case tracking-normal"
    >
      <UserIcon className="w-3.5 h-3.5" />
      {signedIn ? "Account" : "Sign in"}
    </Link>
  );
};

export default AccountLink;
