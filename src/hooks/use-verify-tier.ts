import { useState, useCallback, useEffect } from "react";
import { FeatureTier } from "@/lib/featureTiers";
import { fetchEntitlement } from "@/lib/entitlements";

interface VerifiedTier {
  tier: FeatureTier;
  isFoundingMember: boolean;
  source: "database" | "local" | "default";
}

const DEFAULT: VerifiedTier = { tier: "free", isFoundingMember: false, source: "default" };
const MAP: Record<string, FeatureTier> = { free: "free", tier1: "pro", tier2: "elite" };

export function useVerifyTier() {
  const [verifiedTier, setVerifiedTier] = useState<VerifiedTier>(DEFAULT);
  const [loading, setLoading] = useState(false);

  const verify = useCallback(async () => {
    setLoading(true);
    try {
      const ent = await fetchEntitlement();
      setVerifiedTier(
        ent
          ? { tier: MAP[ent.tier] ?? "free", isFoundingMember: !!ent.is_founding_member, source: "database" }
          : DEFAULT,
      );
    } catch {
      setVerifiedTier(DEFAULT);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { verify(); }, [verify]);

  return { ...verifiedTier, loading, verify };
}
