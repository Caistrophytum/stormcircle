import { assertEquals } from "jsr:@std/assert@1";
import { DISCORD_COMMAND, registerGlobalCommand } from "./command.ts";

Deno.test("registers the required global slash command", async () => {
  let requestedUrl = "";
  let init: RequestInit | undefined;
  const fetcher = (async (input: RequestInfo | URL, options?: RequestInit) => {
    requestedUrl = String(input);
    init = options;
    return Response.json({ id: "command-id" });
  }) as typeof fetch;

  const response = await registerGlobalCommand("app-id", "test-token", fetcher);
  assertEquals(response.status, 200);
  assertEquals(requestedUrl, "https://discord.com/api/v10/applications/app-id/commands");
  assertEquals(init?.method, "PUT");
  const commands = JSON.parse(String(init?.body));
  assertEquals(commands.length, 1);
  const body = commands[0];
  assertEquals(body.name, "stormcircle");
  assertEquals(body.options[0], {
    name: "location", description: "City or place to check", type: 3, required: true, max_length: 100,
  });
  assertEquals(body.integration_types, [0, 1]);
  assertEquals(body.contexts, [0, 1, 2]);
  assertEquals(DISCORD_COMMAND.type, 1);
});
