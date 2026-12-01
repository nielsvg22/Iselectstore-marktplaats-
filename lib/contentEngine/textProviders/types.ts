export interface TextProvider {
  /** Sends a single prompt and returns the raw text response. */
  generate(prompt: string): Promise<string>;
}
