// The legacy webhook has no interactive consent or privacy selection.
// Only explicit sandbox runs may use it. Production needs a separate review flow.
export function allowTiktokWebhook(env: Record<string, string | undefined>): boolean {
  return env.SOCIAL_AUTO_POST_ENABLED !== "false" &&
    env.TIKTOK_AUTO_POST_ENABLED === "true" &&
    (env.TIKTOK_ENVIRONMENT ?? "test").trim().toLowerCase() === "test";
}
