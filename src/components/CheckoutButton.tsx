import type { ReactNode } from "react";
import { CHECKOUT_ENABLED } from "@/lib/checkoutSwitch";
import { startCheckout, type CheckoutPlan } from "@/lib/checkout";

interface CheckoutButtonProps {
  plan: CheckoutPlan | "tier1" | "tier2";
  className?: string;
  /** Label shown while checkout is on. */
  children?: ReactNode;
  /** Runs just before checkout starts (analytics). */
  onStart?: () => void;
}

/** The one buy button. While the checkout switch is off it is disabled and reads "Opening soon". */
const CheckoutButton = ({ plan, className = "", children, onStart }: CheckoutButtonProps) => {
  if (!CHECKOUT_ENABLED) {
    return (
      <button type="button" disabled className={`${className} opacity-50 cursor-not-allowed`}>
        Opening soon
      </button>
    );
  }
  return (
    <button type="button" className={className} onClick={() => { onStart?.(); startCheckout(plan); }}>
      {children}
    </button>
  );
};

export default CheckoutButton;
