// Builds the text-provider fallback chain for the content engine's article
// generator. Reuses the same env vars as the existing AI product-recognition
// feature (lib/ai/visionProviderFactory.ts) by default, with optional
// CONTENT_* overrides so the content engine can use a different provider or
// model without touching the vision feature. Any provider left unconfigured
// (no API key) is simply skipped, same convention as the vision factory.
import { TextProvider } from "./types";
import { GeminiTextProvider } from "./geminiTextProvider";
import { OpenAiCompatTextProvider } from "./openaiCompatTextProvider";
import { FallbackTextProvider } from "./fallbackTextProvider";

function env(name: string, fallbackName: string): string | undefined {
  return process.env[name] || process.env[fallbackName];
}

export function buildContentTextProvider(): TextProvider {
  const providers: TextProvider[] = [];

  const primary = process.env.CONTENT_AI_PROVIDER || process.env.AI_PROVIDER || "gemini";
  const order = [primary, "gemini", "groq", "openrouter", "openai"].filter((v, i, arr) => arr.indexOf(v) === i);

  for (const name of order) {
    if (name === "gemini") {
      const key = env("CONTENT_GEMINI_API_KEY", "GEMINI_API_KEY");
      if (key) providers.push(new GeminiTextProvider(key, env("CONTENT_GEMINI_MODEL", "GEMINI_MODEL") || "gemini-3.8-flash"));
    } else if (name === "groq") {
      const key = env("CONTENT_GROQ_API_KEY", "GROQ_API_KEY");
      if (key) {
        providers.push(
          new OpenAiCompatTextProvider(
            "https://api.groq.com/openai/v1/chat/completions",
            key,
            env("CONTENT_GROQ_MODEL", "GROQ_MODEL") || "qwen/qwen3.8-27b"
          )
        );
      }
    } else if (name === "openrouter") {
      const key = env("CONTENT_OPENROUTER_API_KEY", "OPENROUTER_API_KEY");
      if (key) {
        providers.push(
          new OpenAiCompatTextProvider(
            "https://openrouter.ai/api/v1/chat/completions",
            key,
            env("CONTENT_OPENROUTER_MODEL", "OPENROUTER_MODEL") || "google/gemma-4-31b-it:free"
          )
        );
      }
    } else if (name === "openai") {
      const key = env("CONTENT_AI_API_KEY", "AI_API_KEY");
      if (key) {
        providers.push(
          new OpenAiCompatTextProvider("https://api.openai.com/v1/chat/completions", key, env("CONTENT_AI_MODEL", "AI_MODEL") || "gpt-4o")
        );
      }
    }
  }

  if (providers.length === 0) {
    throw new Error(
      "Geen AI-tekstprovider geconfigureerd voor de content engine. Zet GEMINI_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY of AI_API_KEY (of het CONTENT_-equivalent)."
    );
  }

  return new FallbackTextProvider(providers);
}
