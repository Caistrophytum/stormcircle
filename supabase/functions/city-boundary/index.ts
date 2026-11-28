import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { rateLimit, clientIp } from "../_shared/rate-limit.ts";

const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
  status, headers: { ...corsHeaders, "Content-Type": "application/json" },
});
Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  if (!rateLimit(`city:ip:${clientIp(req)}`, 30, 60_000).allowed) return json({ error: "Too many requests" }, 429);
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "Unauthorized" }, 401);
  try {
    const client = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
    const { data, error } = await client.auth.getUser(token);
    if (error || !data.user) return json({ error: "Unauthorized" }, 401);
    if (!rateLimit(`city:user:${data.user.id}`, 10, 60_000).allowed) return json({ error: "Too many requests" }, 429);
    // Compatibility for older published clients: point fallback, no outline lookups or cache writes.
    return json({ geometry: null });
  } catch (error) {
    console.error("[city-boundary] lookup failed", error instanceof Error ? error.message : "Unknown error");
    return json({ error: "City boundary lookup unavailable" }, 503);
  }
});