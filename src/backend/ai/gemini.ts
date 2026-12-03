import { GameError } from '../types.js';
import {
  DEFAULT_GEMINI_MODEL,
  GEMINI_API_BASE,
  extractJson,
  usageFromCounts,
  usageFromText,
  type LlmCompletion,
  type LlmPrompt,
  type LlmProvider,
} from './provider.js';

export interface GeminiOptions {
  apiKey: string;
  model?: string;
  timeoutMs?: number;
}

/**
 * First-class Google Gemini provider (AI Studio API key, free-tier Flash-Lite by default).
 * POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
 */
export class GeminiProvider implements LlmProvider {
  readonly name = 'gemini';
  readonly model: string;
  private readonly apiKey: string;
  private readonly timeoutMs: number;

  constructor(options: GeminiOptions) {
    this.apiKey = options.apiKey;
    this.model = options.model ?? DEFAULT_GEMINI_MODEL;
    this.timeoutMs = options.timeoutMs ?? 60_000;
  }

  async complete(prompt: LlmPrompt, options: { expectJson?: boolean } = {}): Promise<LlmCompletion> {
    const expectJson = options.expectJson ?? true;
    const url = `${GEMINI_API_BASE}/models/${encodeURIComponent(this.model)}:generateContent`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: prompt.system }] },
          contents: [{ role: 'user', parts: [{ text: prompt.user }] }],
          generationConfig: {
            temperature: 0.8,
            ...(expectJson ? { responseMimeType: 'application/json' } : {}),
          },
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.text();
        throw new GameError(
          'LLM_ERROR',
          `Gemini returned HTTP ${res.status}`,
          { status: res.status, body: body.slice(0, 500) },
          502,
        );
      }
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
        usageMetadata?: {
          promptTokenCount?: number;
          candidatesTokenCount?: number;
          totalTokenCount?: number;
        };
      };
      const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') ?? '';
      if (!text) {
        throw new GameError('LLM_ERROR', 'Gemini returned no content', data, 502);
      }
      const meta = data.usageMetadata;
      const usage =
        meta?.promptTokenCount !== undefined
          ? usageFromCounts(
              this.model,
              meta.promptTokenCount,
              meta.candidatesTokenCount ?? 0,
            )
          : usageFromText(this.model, prompt.system, prompt.user, text);
      const completion: LlmCompletion = { text, usage, model: this.model };
      if (expectJson) completion.parsed = extractJson(text);
      return completion;
    } catch (err) {
      if (err instanceof GameError) throw err;
      throw new GameError(
        'LLM_ERROR',
        `Gemini request failed: ${(err as Error).message}`,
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
