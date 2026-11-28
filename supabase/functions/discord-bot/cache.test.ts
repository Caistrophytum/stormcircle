import { assert, assertEquals } from "jsr:@std/assert@1";
import { LocationCache, SlidingWindowLimiter } from "./cache.ts";

Deno.test("allows five requests per user per minute and blocks the sixth", () => {
  const limiter = new SlidingWindowLimiter();
  const start = 1_000_000;
  for (let i = 0; i < 5; i++) assert(limiter.check("user-a", 5, 60_000, start + i).allowed);
  const sixth = limiter.check("user-a", 5, 60_000, start + 5);
  assertEquals(sixth.allowed, false);
  assertEquals(sixth.retryAfter, 60);
  assert(limiter.check("user-b", 5, 60_000, start + 5).allowed);
  assert(limiter.check("user-a", 5, 60_000, start + 61_000).allowed);
});

Deno.test("location cache reuses normalized names for two minutes", async () => {
  const cache = new LocationCache<string>(120_000);
  let loads = 0;
  const loader = () => { loads++; return Promise.resolve("report"); };
  assertEquals(await cache.getOrLoad("  Tel   Aviv ", loader), "report");
  assertEquals(await cache.getOrLoad("tel aviv", loader), "report");
  assertEquals(loads, 1);
  await cache.getOrLoad("tel aviv", loader, Date.now() + 120_001);
  assertEquals(loads, 2);
});

Deno.test("location cache deduplicates simultaneous loads", async () => {
  const cache = new LocationCache<string>();
  let resolve!: (value: string) => void;
  let loads = 0;
  const loader = () => {
    loads++;
    return new Promise<string>((r) => { resolve = r; });
  };
  const first = cache.getOrLoad("Haifa", loader);
  const second = cache.getOrLoad("haifa", loader);
  resolve("done");
  assertEquals(await first, "done");
  assertEquals(await second, "done");
  assertEquals(loads, 1);
});
