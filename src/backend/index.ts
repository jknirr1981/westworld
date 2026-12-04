/**
 * Westworld game backend — library entry.
 * AI narrates; this package owns world state, inventory, and numbers.
 */
export { GameService, type GameServiceOptions, type GeneratedWorldResult, type IngestWorldInput } from './service.js';
export { createApp, type AppOptions } from './api/app.js';
export { openDatabase, migrate, newId, nowIso, type Db } from './db/client.js';
export { MockLlmProvider } from './ai/mock.js';
export { OpenAiCompatibleProvider, providerFromEnv } from './ai/openai-compatible.js';
export { buildWorldGenPrompt, generateWorldDraft } from './ai/worldgen.js';
export type { LlmProvider, LlmPrompt } from './ai/provider.js';
export { extractJson } from './ai/provider.js';
export {
  listTemplates,
  getTemplate,
  registerTemplate,
  createCustomTemplate,
  validateTemplateShape,
  FANTASY_TEMPLATE,
  SCIFI_TEMPLATE,
  SPY_TEMPLATE,
  WWII_TEMPLATE,
} from './templates/index.js';
export { parseGeneratedWorld, generatedWorldSchema } from './schema/worldgen.js';
export { parseProposeActions, parseAction, actionSchema } from './schema/actions.js';
export { buildSessionSnapshot, buildNarrationContext, buildActorSnapshot } from './snapshot.js';
export { GameError, ConflictError } from './types.js';
export type * from './types.js';

export { PlayService, MAX_PLAYERS, MAX_NARRATOR_RETRIES } from './play/play-service.js';
export { RealtimeHub } from './play/realtime.js';
export { validateCharacterCreation, creationRulesFor } from './play/character-creation.js';
export { GeminiProvider } from './ai/gemini.js';
export { resolveLlmProvider } from './ai/from-env.js';
export { DEFAULT_GEMINI_MODEL, GEMINI_API_BASE } from './ai/provider.js';
export type { LlmUsage, LlmCompletion } from './ai/provider.js';

export {
  optionsForTemplate,
  createSheetCharacter,
  levelUpCharacter,
  rollFromSheet,
  rollAbilityScores,
  getCharacterSheet,
} from './characters/character-service.js';
export { loadCharacterSheet, syncActorFromSheet } from './characters/sheets.js';
