import { assertEquals } from "jsr:@std/assert@1";
import nacl from "npm:tweetnacl@1.0.3";
import { handleDiscordRequest, type HandlerDependencies } from "./handler.ts";
import { LocationCache, SlidingWindowLimiter } from "./cache.ts";
import type { LocationReport } from "./report.ts";

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
const keys = nacl.sign.keyPair();
const publicKey = hex(keys.publicKey);

function signedRequest(body: unknown, timestamp = "1764345000", valid = true): Request {
  const raw = JSON.stringify(body);
  const signed = valid ? raw : `${raw} `;
  const signature = nacl.sign.detached(new TextEncoder().encode(timestamp + signed), keys.secretKey);
  return new Request("https://example.test/functions/v1/discord-bot", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Signature-Timestamp": timestamp,
      "X-Signature-Ed25519": hex(signature),
    },
    body: raw,
  });
}

function slashBody(token = "token-1", userId = "user-1") {
  return {
    id: "interaction-1",
    token,
    type: 2,
    data: {
      name: "stormcircle",
      options: [{ name: "location", type: 3, value: "Haifa" }],
    },
    user: { id: userId },
  };
}

Deno.test("browser health check reports that the endpoint is online", async () => {
  const response = await handleDiscordRequest(new Request("https://example.test/functions/v1/discord-bot"));
  assertEquals(response.status, 200);
  assertEquals(await response.json(), { status: "online", service: "StormCircle Discord bot" });
});

Deno.test("signed PING receives type 1", async () => {
  const response = await handleDiscordRequest(
    signedRequest({ id: "ping", token: "token", type: 1 }),
    { publicKey },
  );
  assertEquals(response.status, 200);
  assertEquals(await response.json(), { type: 1 });
});

Deno.test("invalid signature receives 401", async () => {
  const response = await handleDiscordRequest(
    signedRequest({ id: "ping", token: "token", type: 1 }, "1764345000", false),
    { publicKey },
  );
  assertEquals(response.status, 401);
});

Deno.test("slash command defers then patches the original response", async () => {
  let background: Promise<unknown> | undefined;
  const patches: unknown[] = [];
  const deps: HandlerDependencies = {
    publicKey,
    appId: "app-id",
    cache: new LocationCache<LocationReport | null>(),
    limiter: new SlidingWindowLimiter(),
    loadReport: () => Promise.resolve(null),
    patchOriginal: (_app, token, payload) => {
      assertEquals(token, "token-1");
      patches.push(payload);
      return Promise.resolve();
    },
    waitUntil: (promise) => { background = promise; },
  };
  const response = await handleDiscordRequest(signedRequest(slashBody()), deps);
  assertEquals(await response.json(), { type: 5 });
  await background;
  assertEquals((patches[0] as any).embeds[0].title, "Location not found");
});

Deno.test("handler enforces five requests per Discord user per minute", async () => {
  const deps: HandlerDependencies = {
    publicKey,
    appId: "app-id",
    cache: new LocationCache<LocationReport | null>(),
    limiter: new SlidingWindowLimiter(),
    loadReport: () => Promise.resolve(null),
    patchOriginal: () => Promise.resolve(),
    waitUntil: () => {},
    now: () => 1_000_000,
  };
  for (let i = 0; i < 5; i++) {
    const response = await handleDiscordRequest(signedRequest(slashBody(`token-${i}`)), deps);
    assertEquals((await response.json()).type, 5);
  }
  const sixth = await handleDiscordRequest(signedRequest(slashBody("token-6")), deps);
  assertEquals((await sixth.json()).type, 4);
  const otherUser = await handleDiscordRequest(signedRequest(slashBody("other", "user-2")), deps);
  assertEquals((await otherUser.json()).type, 5);
});
