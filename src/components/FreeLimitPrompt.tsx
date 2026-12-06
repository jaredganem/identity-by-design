import { useEffect, useState } from "react";
import UpgradePrompt from "@/components/UpgradePrompt";
import { FREE_LIMIT_EVENT } from "@/lib/entitlements";

/** Shows the existing upgrade prompt when the server reports free_limit_reached. */
const FreeLimitPrompt = () => {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onLimit = () => setOpen(true);
    window.addEventListener(FREE_LIMIT_EVENT, onLimit);
    return () => window.removeEventListener(FREE_LIMIT_EVENT, onLimit);
  }, []);

  if (!open) return null;
  return <UpgradePrompt requiredTier="tier1" featureName="More recordings" onDismiss={() => setOpen(false)} />;
};

export default FreeLimitPrompt;
