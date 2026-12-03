import { GeminiProvider } from './gemini.js';
import { MockLlmProvider } from './mock.js';
import { OpenAiCompatibleProvider } from './openai-compatible.js';
import { DEFAULT_GEMINI_MODEL, type LlmProvider } from './provider.js';

export type ProviderKind = 'mock' | 'gemini' | 'openai';

/**
 * Provider selection (all optional; the server always starts):
 *   LLM_PROVIDER=mock|gemini|openai
 *   GEMINI_API_KEY / GEMINI_MODEL   (default model: gemini-3.5-flash-lite)
 *   LLM_API_KEY / LLM_BASE_URL / LLM_MODEL
 *
 * If LLM_PROVIDER is unset: Gemini key wins, then OpenAI-compatible key, else mock.
 */
export function resolveLlmProvider(): LlmProvider {
  const explicit = (process.env.LLM_PROVIDER ?? '').trim().toLowerCase();
  const geminiKey = process.env.GEMINI_API_KEY ?? process.env.GOOGLE_API_KEY;
  const openaiKey = process.env.LLM_API_KEY;

  const kind: ProviderKind =
    explicit === 'mock' || explicit === 'gemini' || explicit === 'openai'
      ? explicit
      : geminiKey
        ? 'gemini'
        : openaiKey
          ? 'openai'
          : 'mock';

  if (kind === 'gemini') {
    if (!geminiKey) {
      console.warn('LLM_PROVIDER=gemini but GEMINI_API_KEY is not set; falling back to mock.');
      return new MockLlmProvider();
    }
    return new GeminiProvider({
      apiKey: geminiKey,
      model: process.env.GEMINI_MODEL ?? DEFAULT_GEMINI_MODEL,
    });
  }
  if (kind === 'openai') {
    if (!openaiKey) {
      console.warn('LLM_PROVIDER=openai but LLM_API_KEY is not set; falling back to mock.');
      return new MockLlmProvider();
    }
    return new OpenAiCompatibleProvider({
      apiKey: openaiKey,
      baseUrl: process.env.LLM_BASE_URL ?? 'https://api.openai.com/v1',
      model: process.env.LLM_MODEL ?? 'gpt-4o-mini',
    });
  }
  return new MockLlmProvider();
}
