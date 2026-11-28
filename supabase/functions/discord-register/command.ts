export const DISCORD_COMMAND = {
  name: "stormcircle",
  description: "Current weather, active alerts, and the next 3 hours of WRS",
  type: 1,
  options: [{
    name: "location",
    description: "City or place to check",
    type: 3,
    required: true,
    max_length: 100,
  }],
  integration_types: [0, 1],
  contexts: [0, 1, 2],
} as const;

export async function registerGlobalCommand(
  appId: string,
  botToken: string,
  fetcher: typeof fetch = fetch,
): Promise<Response> {
  return await fetcher(`https://discord.com/api/v10/applications/${appId}/commands`, {
    method: "PUT",
    headers: {
      Authorization: `Bot ${botToken}`,
      "Content-Type": "application/json",
    },
    // Discord's PUT endpoint bulk-overwrites global commands and expects a list.
    body: JSON.stringify([DISCORD_COMMAND]),
    signal: AbortSignal.timeout(10_000),
  });
}
