// supabase/functions/create-checkout/index.ts
// Wiring only. The logic, including the checkout switch, lives in handler.ts.
import { handleCreateCheckout } from "./handler.ts";

Deno.serve((req: Request) => handleCreateCheckout(req));
