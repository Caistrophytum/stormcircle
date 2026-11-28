import nacl from "npm:tweetnacl@1.0.3";

export function hexToBytes(hex: string, expectedLength: number): Uint8Array | null {
  if (!new RegExp(`^[0-9a-fA-F]{${expectedLength * 2}}$`).test(hex)) return null;
  const bytes = new Uint8Array(expectedLength);
  for (let i = 0; i < expectedLength; i++) bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return bytes;
}

/** Verifies Discord's signature over the exact timestamp + raw request body. */
export function verifyDiscordSignature(
  rawBody: string,
  timestamp: string | null,
  signatureHex: string | null,
  publicKeyHex: string,
): boolean {
  if (!timestamp || !signatureHex) return false;
  const signature = hexToBytes(signatureHex, 64);
  const publicKey = hexToBytes(publicKeyHex, 32);
  if (!signature || !publicKey) return false;
  return nacl.sign.detached.verify(
    new TextEncoder().encode(timestamp + rawBody),
    signature,
    publicKey,
  );
}
