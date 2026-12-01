// Shared implementation for the OpenAI-compatible chat-completions APIs
// used by Groq, OpenRouter and OpenAI itself — same approach as
// lib/ai/groqVisionProvider.ts, but text-only.
import { TextProvider } from "./types";

export class OpenAiCompatTextProvider implements TextProvider {
  constructor(private url: string, private apiKey: string, private model: string, private extraHeaders: Record<string, string> = {}) {}

  async generate(prompt: string): Promise<string> {
    const res = await fetch(this.url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
        ...this.extraHeaders,
      },
      body: JSON.stringify({
        model: this.model,
        messages: [{ role: "user", content: prompt }],
        temperature: 0.4,
        max_tokens: 3000,
        response_format: { type: "json_object" },
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Tekstgeneratie-aanroep mislukt (${res.status}): ${body.slice(0, 500)}`);
    }
    const data = await res.json();
    const text = data?.choices?.[0]?.message?.content;
    if (!text) throw new Error("Provider gaf geen tekst terug.");
    return text;
  }
}
