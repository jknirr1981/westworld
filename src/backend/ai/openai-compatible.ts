import { GameError } from '../types.js';
import {
  extractJson,
  usageFromCounts,
  usageFromText,
  type LlmCompletion,
  type LlmPrompt,
  type LlmProvider,
} from './provider.js';

export interface OpenAiCompatibleOptions {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs?: number;
}

/**
 * Talks to any OpenAI-compatible Chat Completions endpoint
 * (OpenAI, xAI Grok, Gemini OpenAI-compat, local servers, etc.).
 */
export class OpenAiCompatibleProvider implements LlmProvider {
  readonly name = 'openai-compatible';
  readonly model: string;
  private readonly options: OpenAiCompatibleOptions;

  constructor(options: OpenAiCompatibleOptions) {
    this.options = options;
    this.model = options.model;
  }

  async complete(prompt: LlmPrompt, options: { expectJson?: boolean } = {}): Promise<LlmCompletion> {
    const expectJson = options.expectJson ?? true;
    const url = `${this.options.baseUrl.replace(/\/$/, '')}/chat/completions`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.options.timeoutMs ?? 60_000);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${this.options.apiKey}`,
        },
        body: JSON.stringify({
          model: this.options.model,
          temperature: 0.7,
          ...(expectJson ? { response_format: { type: 'json_object' } } : {}),
          messages: [
            { role: 'system', content: prompt.system },
            { role: 'user', content: prompt.user },
          ],
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text();
        throw new GameError(
          'LLM_ERROR',
          `LLM provider returned HTTP ${res.status}`,
          { status: res.status, body: body.slice(0, 500) },
          502,
        );
      }
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };
      const content = data.choices?.[0]?.message?.content;
      if (!content) {
        throw new GameError('LLM_ERROR', 'LLM provider returned no content', data, 502);
      }
      const usage = data.usage?.prompt_tokens !== undefined
        ? usageFromCounts(this.model, data.usage.prompt_tokens, data.usage.completion_tokens ?? 0)
        : usageFromText(this.model, prompt.system, prompt.user, content);
      const completion: LlmCompletion = { text: content, usage, model: this.model };
      if (expectJson) completion.parsed = extractJson(content);
      return completion;
    } catch (err) {
      if (err instanceof GameError) throw err;
      throw new GameError(
        'LLM_ERROR',
        `LLM request failed: ${(err as Error).message}`,
        { cause: (err as Error).message },
        502,
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async completeJson(prompt: LlmPrompt): Promise<unknown> {
    const result = await this.complete(prompt, { expectJson: true });
    return result.parsed;
  }
}

export function providerFromEnv(): LlmProvider | undefined {
  const apiKey = process.env.LLM_API_KEY;
  if (!apiKey) return undefined;
  const baseUrl = process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1';
  const model = process.env.LLM_MODEL ?? 'gpt-4o-mini';
  return new OpenAiCompatibleProvider({ apiKey, baseUrl, model });
}
