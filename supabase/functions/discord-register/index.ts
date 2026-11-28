import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { registerGlobalCommand } from "./command.ts";

const JSON_HEADERS = { ...corsHeaders, "Content-Type": "application/json" };
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const configuredKey = Deno.env.get("REGISTER_KEY") ?? "";
  const appId = Deno.env.get("DISCORD_APP_ID") ?? "";
  const botToken = Deno.env.get("DISCORD_BOT_TOKEN") ?? "";
  if (!configuredKey || !appId || !botToken) {
    return json({ error: "Discord registration is not fully configured" }, 500);
  }

  const suppliedKey = new URL(req.url).searchParams.get("key") ?? "";
  if (!suppliedKey || suppliedKey !== configuredKey) return json({ error: "Invalid registration key" }, 401);

  try {
    const response = await registerGlobalCommand(appId, botToken);
    const body = await response.text();
    if (!response.ok) {
      console.error(`[discord-register] Discord HTTP ${response.status}: ${body.slice(0, 500)}`);
      return json({ error: "Discord rejected command registration", status: response.status }, 502);
    }
    return new Response(body, { status: 200, headers: JSON_HEADERS });
  } catch (error) {
    console.error("[discord-register] registration failed", String(error));
    return json({ error: "Discord registration failed. Please try again." }, 502);
  }
});
