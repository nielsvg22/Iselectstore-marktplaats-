// Google Gemini text provider for the content engine's article generator.
// Reuses the same account/model family as lib/ai/geminiVisionProvider.ts
// (vision), but this is a separate text-only call (no images).
import { TextProvider } from "./types";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

export class GeminiTextProvider implements TextProvider {
  constructor(private apiKey: string, private model = "gemini-3.8-flash") {}

  async generate(prompt: string): Promise<string> {
    const res = await fetch(`${GEMINI_API_BASE}/${this.model}:generateContent?key=${this.apiKey}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, maxOutputTokens: 3000, responseMimeType: "application/json" },
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Gemini-aanroep mislukt (${res.status}): ${body.slice(0, 500)}`);
    }
    const data = await res.json();
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!text) throw new Error("Gemini gaf geen tekst terug.");
    return text;
  }
}
