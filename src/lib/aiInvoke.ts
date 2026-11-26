/**
 * Calls an AI edge function as the signed-in user.
 * - No session → throws AIAccessError("auth") without calling the function.
 * - 401 → AIAccessError("auth"); 403 → AIAccessError("upgrade").
 */
import { supabase } from "@/integrations/supabase/client";
import { toast } from "@/hooks/use-toast";

export type AIAccessReason = "auth" | "upgrade";

export class AIAccessError extends Error {
  reason: AIAccessReason;
  constructor(reason: AIAccessReason) {
    super(reason === "auth" ? "Sign in required" : "Upgrade required");
    this.reason = reason;
  }
}

export const AI_SIGN_IN_MESSAGE = "Confirm your email / sign in to use AI features";

export async function hasSession(): Promise<boolean> {
  const { data: { session } } = await supabase.auth.getSession();
  return !!session;
}

export async function invokeAI<T = any>(name: string, body: unknown): Promise<T> {
  if (!(await hasSession())) throw new AIAccessError("auth");
  const { data, error } = await supabase.functions.invoke(name, { body: body as any });
  if (error) {
    const status = (error as any)?.context?.status as number | undefined;
    if (status === 401) throw new AIAccessError("auth");
    if (status === 403) throw new AIAccessError("upgrade");
    throw new Error("Something went wrong. Please try again.");
  }
  return data as T;
}

export function isAIAccessError(e: unknown, reason?: AIAccessReason): e is AIAccessError {
  return e instanceof AIAccessError && (!reason || e.reason === reason);
}

/** Toast for access problems. Returns true if it handled the error. */
export function toastAIAccessError(e: unknown): boolean {
  if (isAIAccessError(e, "auth")) {
    toast({ title: "Sign in required", description: AI_SIGN_IN_MESSAGE });
    return true;
  }
  if (isAIAccessError(e, "upgrade")) {
    toast({ title: "Upgrade required", description: "This AI feature is part of a higher plan." });
    return true;
  }
  return false;
}
