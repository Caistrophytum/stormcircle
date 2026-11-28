import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3.25.76";
import { LocationCache, SlidingWindowLimiter } from "./cache.ts";
import { buildDiscordPayload, loadLocationReport, type LocationReport } from "./report.ts";
import { verifyDiscordSignature } from "./security.ts";

const JSON_HEADERS = { ...corsHeaders, "Content-Type": "application/json" };
const reportCache = new LocationCache<LocationReport | null>(120_000, 100);
const userLimiter = new SlidingWindowLimiter();

const UserSchema = z.object({ id: z.string().min(1) }).passthrough();
const OptionSchema = z.object({
  name: z.string(),
  type: z.number(),
  value: z.unknown().optional(),
}).passthrough();
const InteractionSchema = z.object({
  id: z.string(),
  token: z.string(),
  type: z.number(),
  data: z.object({
    name: z.string(),
    options: z.array(OptionSchema).optional(),
  }).passthrough().optional(),
  member: z.object({ user: UserSchema }).passthrough().nullish(),
  user: UserSchema.nullish(),
}).passthrough();

export interface HandlerDependencies {
  publicKey?: string;
  appId?: string;
  limiter?: SlidingWindowLimiter;
  cache?: LocationCache<LocationReport | null>;
  loadReport?: typeof loadLocationReport;
  patchOriginal?: typeof patchOriginal;
  waitUntil?: (promise: Promise<unknown>) => void;
  now?: () => number;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: JSON_HEADERS });
}

export async function patchOriginal(appId: string, token: string, payload: unknown): Promise<void> {
  const response = await fetch(
    `https://discord.com/api/v10/webhooks/${encodeURIComponent(appId)}/${encodeURIComponent(token)}/messages/@original`,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) {
    const details = await response.text();
    throw new Error(`Discord follow-up failed with HTTP ${response.status}: ${details.slice(0, 500)}`);
  }
  await response.body?.cancel();
}

function notFoundPayload(location: string) {
  return {
    embeds: [{
      title: "Location not found",
      description: `I couldn't find “${location}”. Try a nearby city or add a country, such as “Paris, France”.`,
      color: 0x95a5a6,
      footer: { text: "StormCircle.net" },
    }],
  };
}

function unavailablePayload() {
  return {
    embeds: [{
      title: "Weather temporarily unavailable",
      description: "I couldn't load the weather just now. Please try again in a moment.",
      color: 0x95a5a6,
      footer: { text: "StormCircle.net" },
    }],
  };
}

export async function handleDiscordRequest(
  req: Request,
  deps: HandlerDependencies = {},
): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method === "GET") {
    return json({ status: "online", service: "StormCircle Discord bot" });
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const publicKey = deps.publicKey ?? Deno.env.get("DISCORD_PUBLIC_KEY") ?? "";
  if (!publicKey) return json({ error: "Discord public key is not configured" }, 500);

  const rawBody = await req.text();
  const valid = verifyDiscordSignature(
    rawBody,
    req.headers.get("X-Signature-Timestamp"),
    req.headers.get("X-Signature-Ed25519"),
    publicKey,
  );
  if (!valid) return json({ error: "Invalid request signature" }, 401);

  let parsed;
  try {
    parsed = InteractionSchema.safeParse(JSON.parse(rawBody));
  } catch {
    return json({ error: "Invalid JSON body" }, 400);
  }
  if (!parsed.success) return json({ error: "Invalid Discord interaction" }, 400);
  const interaction = parsed.data;

  if (interaction.type === 1) return json({ type: 1 });
  if (interaction.type !== 2) return json({ error: "Unsupported interaction type" }, 400);
  if (interaction.data?.name !== "stormcircle") {
    return json({ type: 4, data: { content: "Unknown StormCircle command.", flags: 64 } });
  }

  const locationOption = interaction.data.options?.find((option) => option.name === "location");
  const location = typeof locationOption?.value === "string" ? locationOption.value.trim() : "";
  if (!location || location.length > 100) {
    return json({
      type: 4,
      data: { content: "Please provide a location between 1 and 100 characters.", flags: 64 },
    });
  }

  const userId = interaction.member?.user.id ?? interaction.user?.id;
  if (!userId) return json({ type: 4, data: { content: "I couldn't identify this Discord user.", flags: 64 } });
  const limit = (deps.limiter ?? userLimiter).check(userId, 5, 60_000, deps.now?.() ?? Date.now());
  if (!limit.allowed) {
    return json({
      type: 4,
      data: {
        content: `You're checking the weather too quickly. Try again in ${limit.retryAfter} seconds.`,
        flags: 64,
      },
    });
  }

  const appId = deps.appId ?? Deno.env.get("DISCORD_APP_ID") ?? "";
  if (!appId) return json({ error: "Discord application ID is not configured" }, 500);

  const work = (async () => {
    try {
      const report = await (deps.cache ?? reportCache).getOrLoad(
        location,
        () => (deps.loadReport ?? loadLocationReport)(location),
      );
      await (deps.patchOriginal ?? patchOriginal)(
        appId,
        interaction.token,
        report ? buildDiscordPayload(report) : notFoundPayload(location),
      );
    } catch (error) {
      console.error("[discord-bot] background update failed", String(error));
      try {
        await (deps.patchOriginal ?? patchOriginal)(appId, interaction.token, unavailablePayload());
      } catch (followupError) {
        console.error("[discord-bot] error follow-up failed", String(followupError));
      }
    }
  })();

  const runtime = (globalThis as unknown as {
    EdgeRuntime?: { waitUntil: (promise: Promise<unknown>) => void };
  }).EdgeRuntime;
  const waitUntil = deps.waitUntil ?? runtime?.waitUntil?.bind(runtime);
  if (waitUntil) waitUntil(work);
  else await work;

  return json({ type: 5 });
}
