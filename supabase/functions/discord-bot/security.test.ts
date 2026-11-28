import { assert, assertFalse } from "jsr:@std/assert@1";
import nacl from "npm:tweetnacl@1.0.3";
import { hexToBytes, verifyDiscordSignature } from "./security.ts";

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

Deno.test("accepts Discord's exact timestamp and raw body signature", () => {
  const keys = nacl.sign.keyPair();
  const timestamp = "1764345000";
  const body = JSON.stringify({ id: "1", type: 1, token: "test" });
  const signature = nacl.sign.detached(new TextEncoder().encode(timestamp + body), keys.secretKey);
  assert(verifyDiscordSignature(body, timestamp, hex(signature), hex(keys.publicKey)));
});

Deno.test("rejects altered bodies, malformed hex, and missing headers", () => {
  const keys = nacl.sign.keyPair();
  const timestamp = "1764345000";
  const body = "{}";
  const signature = hex(nacl.sign.detached(new TextEncoder().encode(timestamp + body), keys.secretKey));
  const publicKey = hex(keys.publicKey);
  assertFalse(verifyDiscordSignature("{changed}", timestamp, signature, publicKey));
  assertFalse(verifyDiscordSignature(body, null, signature, publicKey));
  assertFalse(verifyDiscordSignature(body, timestamp, "xyz", publicKey));
  assert(hexToBytes(signature, 64) instanceof Uint8Array);
  assertFalse(hexToBytes("00", 64));
});
