// Same fallback-chain approach as lib/ai/fallbackVisionProvider.ts: try each
// configured text provider in turn so one provider's rate limit/outage
// doesn't block article generation when another configured provider works.
import { TextProvider } from "./types";

export class FallbackTextProvider implements TextProvider {
  constructor(private providers: TextProvider[]) {
    if (providers.length === 0) throw new Error("FallbackTextProvider heeft minstens één provider nodig.");
  }

  async generate(prompt: string): Promise<string> {
    let lastErr: unknown;
    for (let i = 0; i < this.providers.length; i++) {
      try {
        return await this.providers[i].generate(prompt);
      } catch (err) {
        lastErr = err;
        const isLast = i === this.providers.length - 1;
        console.error(
          isLast
            ? "FallbackTextProvider: all providers failed"
            : `FallbackTextProvider: provider ${i + 1}/${this.providers.length} failed, trying next`,
          err
        );
      }
    }
    throw lastErr;
  }
}
