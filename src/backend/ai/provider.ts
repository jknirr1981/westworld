export interface LlmPrompt {
  system: string;
  user: string;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface LlmCompletion {
  text: string;
  parsed?: unknown;
  usage: LlmUsage;
  model?: string;
}

export interface LlmProvider {
  readonly name: string;
  readonly model?: string;
  complete(prompt: LlmPrompt, options?: { expectJson?: boolean }): Promise<LlmCompletion>;
  completeJson(prompt: LlmPrompt): Promise<unknown>;
}

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1]!.trim() : trimmed;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) {
    throw new Error('LLM response did not contain a JSON object');
  }
  return JSON.parse(candidate.slice(start, end + 1));
}

export function estimateTokensFromText(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/** Published paid list prices ($ / 1M tokens). Used for estimated cost, even on free tiers. */
const RATES: Record<string, { input: number; output: number }> = {
  'gemini-3.5-flash-lite': { input: 0.15, output: 1.25 },
  'gemini-3.5-flash': { input: 0.3, output: 2.5 },
  'gemini-3.8-flash': { input: 0.3, output: 2.5 },
  'gemini-2.5-flash-lite': { input: 0.1, output: 0.4 },
  'gemini-2.5-flash': { input: 0.3, output: 2.5 },
  'gpt-4o-mini': { input: 0.15, output: 0.6 },
  mock: { input: 0, output: 0 },
};

export function estimateCostUsd(
  model: string | undefined,
  inputTokens: number,
  outputTokens: number,
): number {
  const rates = (model && RATES[model]) || { input: 0.15, output: 1.25 };
  const usd = (inputTokens * rates.input + outputTokens * rates.output) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

export function usageFromCounts(
  model: string | undefined,
  inputTokens: number,
  outputTokens: number,
): LlmUsage {
  const input = Math.max(0, Math.round(inputTokens));
  const output = Math.max(0, Math.round(outputTokens));
  return {
    inputTokens: input,
    outputTokens: output,
    totalTokens: input + output,
    estimatedCostUsd: estimateCostUsd(model, input, output),
  };
}

export function usageFromText(model: string | undefined, system: string, user: string, output: string): LlmUsage {
  return usageFromCounts(
    model,
    estimateTokensFromText(`${system}\n${user}`),
    estimateTokensFromText(output),
  );
}

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const GEMINI_API_BASE = 'https://generativelanguage.googleapis.com/v1beta';
