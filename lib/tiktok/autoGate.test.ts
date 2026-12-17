import { expect, test } from "vitest";
import { allowTiktokWebhook } from "./autoGate";

test("production never sends a post from the legacy webhook", () => {
  for (const environment of ["production", " PRODUCTION ", "unknown"]) {
    expect(allowTiktokWebhook({ TIKTOK_ENVIRONMENT: environment, TIKTOK_AUTO_POST_ENABLED: "true" })).toBe(false);
  }
});
test("sandbox requires explicit opt-in and respects the social switch", () => {
  expect(allowTiktokWebhook({})).toBe(false);
  const flags = { TIKTOK_AUTO_POST_ENABLED: "true", TIKTOK_ENVIRONMENT: "test" };
  expect(allowTiktokWebhook(flags)).toBe(true);
  expect(allowTiktokWebhook({ ...flags, SOCIAL_AUTO_POST_ENABLED: "false" })).toBe(false);
});
