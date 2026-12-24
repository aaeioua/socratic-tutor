import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { internal } from "./_generated/api";

test("the health check answers ok", async () => {
  const t = convexTest();

  expect(await t.query(internal.health.check, {})).toBe("ok");
});
