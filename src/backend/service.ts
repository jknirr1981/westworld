import { parseProposeActions } from './schema/actions.js';
import * as chars from './characters/character-service.js';
import { syncWorldSheets } from './characters/sheets.js';
import { parseGeneratedWorld } from './schema/worldgen.js';
import { buildWorldGenPrompt, generateWorldDraft } from './ai/worldgen.js';
import type { LlmProvider } from './ai/provider.js';
import { MockLlmProvider } from './ai/mock.js';
import { applyOne, defaultExtras, fillStats, seedResources, type ApplyContext } from './actions/apply.js';
import type { Db } from './db/client.js';
import { openDatabase } from './db/client.js';
import * as store from './db/store.js';
import { buildActorSnapshot, buildNarrationContext, buildSessionSnapshot } from './snapshot.js';
import {
  clearCustomTemplates,
  createCustomTemplate,
  getTemplate,
  hasTemplate,
  listTemplates,
  registerTemplate,
  validateTemplateShape,
} from './templates/index.js';
import type {
  ActionProposal,
  ActorKind,
  ActorSnapshot,
  EventLogEntry,
  GeneratedWorldDraft,
  GenreTemplate,
  ItemProperties,
  NarrationContext,
  PlayerRecord,
  ProposeActionsInput,
  ProposeActionsResult,
  SessionRecord,
  SessionSnapshot,
  WorldRecord,
} from './types.js';
import { ConflictError, GameError } from './types.js';

export interface GameServiceOptions {
  db?: Db;
  /** File path for SQLite. Ignored when `db` is provided. Default :memory: */
  databasePath?: string;
  llm?: LlmProvider;
}

export interface IngestWorldInput {
  concept: string;
  templateId: string;
  generated: unknown;
  createdBy?: string | null;
  sessionName?: string;
  seed?: number;
  partyMode?: boolean;
}

export interface GeneratedWorldResult {
  world: WorldRecord;
  session: SessionRecord;
  state: SessionSnapshot;
  narration: NarrationContext;
  usage?: import('./types.js').LlmUsage;
}

export class GameService {
  readonly db: Db;
  readonly llm: LlmProvider;

  constructor(options: GameServiceOptions = {}) {
    this.db = options.db ?? openDatabase({ filePath: options.databasePath ?? ':memory:' });
    this.llm = options.llm ?? new MockLlmProvider();
    this.reloadCustomTemplates();
  }

  close(): void {
    this.db.close();
  }

  // --- Templates ---

  listTemplates(): GenreTemplate[] {
    return listTemplates();
  }

  getTemplate(id: string): GenreTemplate {
    return getTemplate(id);
  }

  createCustomTemplate(partial: Omit<GenreTemplate, 'builtIn'>): GenreTemplate {
    const template = createCustomTemplate(partial);
    if (hasTemplate(template.id) && listTemplates().find((t) => t.id === template.id && t.builtIn)) {
      throw new GameError('DUPLICATE_TEMPLATE', `Cannot overwrite built-in template '${template.id}'`, { templateId: template.id }, 409);
    }
    const existsInDb = store.listCustomTemplates(this.db).some((t) => t.id === template.id);
    if (existsInDb || hasTemplate(template.id)) {
      throw new GameError('DUPLICATE_TEMPLATE', `A custom template with id '${template.id}' already exists`, { templateId: template.id }, 409);
    }
    store.insertCustomTemplate(this.db, template);
    return registerTemplate(template);
  }

  private reloadCustomTemplates(): void {
    // Built-ins live in memory; custom ones persist in SQLite.
    // registerTemplate rejects built-in ids, so only load rows from this db.
    for (const template of store.listCustomTemplates(this.db)) {
      try {
        validateTemplateShape(template);
        if (!template.builtIn) registerTemplate(template);
      } catch {
        // Skip malformed persisted templates rather than crashing startup.
      }
    }
  }

  // --- Players ---

  createPlayer(displayName: string): PlayerRecord {
    if (!displayName.trim()) {
      throw new GameError('VALIDATION_FAILED', 'Player display name is required');
    }
    return store.insertPlayer(this.db, displayName.trim());
  }

  getPlayer(id: string): PlayerRecord {
    const player = store.getPlayer(this.db, id);
    if (!player) {
      throw new GameError('ENTITY_NOT_FOUND', `Player not found: ${id}`, { playerId: id }, 404);
    }
    return player;
  }

  // --- World generation ---

  buildWorldGenPrompt(concept: string, templateId: string, options: { partyMode?: boolean } = {}) {
    const template = getTemplate(templateId);
    if (!concept.trim()) {
      throw new GameError('VALIDATION_FAILED', 'A campaign concept is required');
    }
    return buildWorldGenPrompt(concept.trim(), template, options);
  }

  ingestGeneratedWorld(input: IngestWorldInput): GeneratedWorldResult {
    const template = getTemplate(input.templateId);
    const draft = parseGeneratedWorld(template, input.generated, {
      partyMode: input.partyMode,
    });
    return this.persistGeneratedWorld(input.concept, template, draft, input);
  }

  async generateWorld(input: {
    concept: string;
    templateId: string;
    createdBy?: string | null;
    sessionName?: string;
    seed?: number;
    partyMode?: boolean;
  }): Promise<GeneratedWorldResult> {
    const template = getTemplate(input.templateId);
    if (!input.concept.trim()) {
      throw new GameError('VALIDATION_FAILED', 'A campaign concept is required');
    }
    const { draft, usage } = await generateWorldDraft(
      this.llm,
      input.concept.trim(),
      template,
      { partyMode: input.partyMode },
    );
    const result = this.persistGeneratedWorld(input.concept.trim(), template, draft, input);
    return { ...result, usage };
  }

  private persistGeneratedWorld(
    concept: string,
    template: GenreTemplate,
    draft: GeneratedWorldDraft,
    opts: { createdBy?: string | null; sessionName?: string; seed?: number },
  ): GeneratedWorldResult {
    const persist = this.db.transaction((): GeneratedWorldResult => {
      const world = store.insertWorld(this.db, {
        name: draft.name,
        concept,
        settingSummary: draft.setting.summary,
        templateId: template.id,
        templateSnapshot: template,
        createdBy: opts.createdBy ?? null,
      });
      const session = store.insertSession(this.db, {
        worldId: world.id,
        name: opts.sessionName ?? 'Session 1',
        status: 'active',
        seed: opts.seed,
      });

      const createFromDraft = (entry: GeneratedWorldDraft['characters'][number], kind: ActorKind) => {
        const stats = fillStats(template, entry.stats ?? {});
        const actor = store.insertActor(this.db, {
          worldId: world.id,
          kind: entry.kind ?? kind,
          name: entry.name,
          concept: entry.concept,
          description: entry.description,
          stats,
          extras: defaultExtras(template),
        });
        seedResources({ db: this.db, template }, actor.id, entry.resources);
        if (entry.inventory) {
          for (const item of entry.inventory) {
            const def =
              store.findItemDefByName(this.db, world.id, item.name) ??
              store.insertItemDef(this.db, {
                worldId: world.id,
                name: item.name,
                description: item.description,
                categoryId: item.categoryId,
                properties: item.properties,
              });
            const inst = store.insertInventory(this.db, {
              worldId: world.id,
              itemDefId: def.id,
              ownerActorId: actor.id,
              quantity: item.quantity ?? 1,
              equipped: item.equipped ?? false,
            });
            void inst;
          }
        }
        return actor;
      };

      if (draft.items) {
        for (const item of draft.items) {
          if (!store.findItemDefByName(this.db, world.id, item.name)) {
            store.insertItemDef(this.db, {
              worldId: world.id,
              name: item.name,
              description: item.description,
              categoryId: item.categoryId,
              properties: item.properties,
            });
          }
        }
      }

      for (const c of draft.characters) createFromDraft(c, 'pc');
      for (const n of draft.npcs) createFromDraft(n, 'npc');

      store.appendEvent(this.db, {
        worldId: world.id,
        sessionId: session.id,
        type: 'world_generated',
        proposedBy: 'llm',
        reason: 'Initial world generation from player concept',
        payload: { summary: `World '${world.name}' created from concept`, templateId: template.id },
        versionAfter: session.version,
      });

      return {
        world,
        session,
        state: buildSessionSnapshot(this.db, session.id),
        narration: buildNarrationContext(this.db, session.id),
      };
    });
    return persist();
  }

  // --- Worlds / sessions ---

  getWorld(id: string): WorldRecord {
    return store.requireWorld(this.db, id);
  }

  listWorlds(): WorldRecord[] {
    return store.listWorlds(this.db);
  }

  createWorld(input: {
    name: string;
    concept: string;
    templateId: string;
    settingSummary?: string;
    createdBy?: string | null;
    sessionName?: string;
    seed?: number;
  }): GeneratedWorldResult {
    const template = getTemplate(input.templateId);
    if (!input.name.trim() || !input.concept.trim()) {
      throw new GameError('VALIDATION_FAILED', 'World name and concept are required');
    }
    const persist = this.db.transaction((): GeneratedWorldResult => {
      const world = store.insertWorld(this.db, {
        name: input.name.trim(),
        concept: input.concept.trim(),
        settingSummary: input.settingSummary ?? '',
        templateId: template.id,
        templateSnapshot: template,
        createdBy: input.createdBy ?? null,
      });
      const session = store.insertSession(this.db, {
        worldId: world.id,
        name: input.sessionName ?? 'Session 1',
        status: 'active',
        seed: input.seed,
      });
      store.appendEvent(this.db, {
        worldId: world.id,
        sessionId: session.id,
        type: 'world_created',
        reason: 'Manual world create',
        payload: { summary: `World '${world.name}' created` },
        versionAfter: session.version,
      });
      return {
        world,
        session,
        state: buildSessionSnapshot(this.db, session.id),
        narration: buildNarrationContext(this.db, session.id),
      };
    });
    return persist();
  }

  createSession(worldId: string, name: string, seed?: number): SessionRecord {
    store.requireWorld(this.db, worldId);
    return store.insertSession(this.db, { worldId, name, status: 'active', seed });
  }

  getSession(id: string): SessionRecord {
    return store.requireSession(this.db, id);
  }

  listSessions(worldId: string): SessionRecord[] {
    store.requireWorld(this.db, worldId);
    return store.listSessionsForWorld(this.db, worldId);
  }

  // --- Actors / inventory ---

  listCharacters(worldId: string): ActorSnapshot[] {
    store.requireWorld(this.db, worldId);
    return store
      .listActorsForWorld(this.db, worldId)
      .filter((a) => a.kind === 'pc')
      .map((a) => buildActorSnapshot(this.db, a.id));
  }

  listNpcs(worldId: string): ActorSnapshot[] {
    store.requireWorld(this.db, worldId);
    return store
      .listActorsForWorld(this.db, worldId)
      .filter((a) => a.kind === 'npc')
      .map((a) => buildActorSnapshot(this.db, a.id));
  }

  getActor(id: string): ActorSnapshot {
    return buildActorSnapshot(this.db, id);
  }

  createActor(input: {
    worldId: string;
    kind: ActorKind;
    name: string;
    concept?: string;
    description?: string;
    playerId?: string | null;
    stats?: Record<string, number>;
    resources?: Record<string, { current: number; max?: number | null }>;
  }): ActorSnapshot {
    const world = store.requireWorld(this.db, input.worldId);
    const template = world.templateSnapshot;
    const run = this.db.transaction(() => {
      const actor = store.insertActor(this.db, {
        worldId: world.id,
        kind: input.kind,
        name: input.name,
        concept: input.concept,
        description: input.description,
        playerId: input.playerId,
        stats: fillStats(template, input.stats ?? {}),
        extras: defaultExtras(template),
      });
      seedResources({ db: this.db, template }, actor.id, input.resources);
      store.appendEvent(this.db, {
        worldId: world.id,
        type: input.kind === 'pc' ? 'character_created' : 'npc_created',
        actorId: actor.id,
        payload: { summary: `Created ${input.kind} ${actor.name}` },
      });
      return buildActorSnapshot(this.db, actor.id);
    });
    return run();
  }

  listItemDefs(worldId: string) {
    store.requireWorld(this.db, worldId);
    return store.listItemDefs(this.db, worldId);
  }

  createItemDef(input: {
    worldId: string;
    name: string;
    description?: string;
    categoryId: string;
    properties?: ItemProperties;
  }) {
    const world = store.requireWorld(this.db, input.worldId);
    if (!world.templateSnapshot.itemCategories.some((c) => c.id === input.categoryId)) {
      throw new GameError(
        'UNKNOWN_CATEGORY',
        `Item category '${input.categoryId}' is not in this world's template`,
      );
    }
    return store.insertItemDef(this.db, input);
  }

  getInventory(actorId: string) {
    store.requireActor(this.db, actorId);
    return buildActorSnapshot(this.db, actorId).inventory;
  }

  getResources(actorId: string) {
    store.requireActor(this.db, actorId);
    return store.listResources(this.db, actorId);
  }

  // --- State / events ---

  getState(sessionId: string): SessionSnapshot {
    return buildSessionSnapshot(this.db, sessionId);
  }

  getNarrationContext(sessionId: string): NarrationContext {
    return buildNarrationContext(this.db, sessionId);
  }

  getEventLog(worldId: string, opts: { sessionId?: string; limit?: number; offset?: number } = {}): EventLogEntry[] {
    store.requireWorld(this.db, worldId);
    return store.listEvents(this.db, { worldId, ...opts });
  }

  // --- Action proposals ---

  // --- SRD character sheets ---

  characterOptions(templateId: string) {
    return chars.optionsForTemplate(this, templateId);
  }

  characterOptionsForWorld(worldId: string) {
    return chars.optionsForWorld(this, worldId);
  }

  rollAbilityScores(input: { worldId: string; gameId?: string | null; memberId?: string | null; seed?: number }) {
    return chars.rollAbilityScores(this, input);
  }

  createSheetCharacter(input: chars.CreateSheetCharacterInput) {
    return chars.createSheetCharacter(this, input);
  }

  getCharacterSheet(actorId: string) {
    return chars.getCharacterSheet(this, actorId);
  }

  levelUpCharacter(sessionId: string, actorId: string, input: unknown, by?: string) {
    return chars.levelUpCharacter(this, sessionId, actorId, input, by);
  }

  rollFromSheet(sessionId: string, actorId: string, request: unknown, proposedBy?: string) {
    return chars.rollFromSheet(this, sessionId, actorId, request, proposedBy);
  }

  proposeActions(sessionId: string, raw: ProposeActionsInput | unknown): ProposeActionsResult {
    const session = store.requireSession(this.db, sessionId);
    let input: ProposeActionsInput;
    try {
      input = parseProposeActions(raw);
    } catch (err) {
      const error = err instanceof GameError ? err : new GameError('VALIDATION_FAILED', (err as Error).message);
      return {
        ok: false,
        error: { code: error.code, message: error.message, details: error.details },
        version: session.version,
      };
    }

    if (input.expectedVersion !== session.version) {
      const conflict = new ConflictError(
        `Session version is ${session.version}, but proposal expected ${input.expectedVersion}`,
        { expected: input.expectedVersion, actual: session.version },
      );
      return {
        ok: false,
        error: { code: conflict.code, message: conflict.message, details: conflict.details },
        version: session.version,
      };
    }

    try {
      const applied = this.db.transaction(() => {
        const fresh = store.requireSession(this.db, sessionId);
        if (fresh.version !== input.expectedVersion) {
          throw new ConflictError(
            `Session version is ${fresh.version}, but proposal expected ${input.expectedVersion}`,
            { expected: input.expectedVersion, actual: fresh.version },
          );
        }
        const world = store.requireWorld(this.db, fresh.worldId);
        const ctx: ApplyContext = {
          db: this.db,
          world,
          session: fresh,
          template: world.templateSnapshot,
          reason: input.reason,
          proposedBy: input.proposedBy,
          rngConsumed: 0,
        };
        const results = input.actions.map((action: ActionProposal) => applyOne(ctx, action));
        // Keep sheet-derived AC/speed in step with equipment changes.
        syncWorldSheets(this.db, world);
        const updated = store.bumpSessionVersion(
          this.db,
          fresh,
          ctx.rngConsumed,
          fresh.status === 'lobby' ? 'active' : fresh.status,
        );
        store.touchWorld(this.db, world.id);
        for (const result of results) {
          store.appendEvent(this.db, {
            worldId: world.id,
            sessionId: fresh.id,
            type: result.type,
            proposedBy: input.proposedBy ?? 'ai',
            reason: input.reason ?? null,
            payload: { summary: result.summary, ...(result.payload as object | undefined) },
            versionAfter: updated.version,
          });
        }
        store.appendEvent(this.db, {
          worldId: world.id,
          sessionId: fresh.id,
          type: 'actions_applied',
          proposedBy: input.proposedBy ?? 'ai',
          reason: input.reason ?? null,
          payload: { summary: `Applied ${results.length} action(s)`, count: results.length },
          versionAfter: updated.version,
        });
        return {
          applied: results,
          version: updated.version,
        };
      })();

      return {
        ok: true,
        version: applied.version,
        applied: applied.applied,
        state: this.getState(sessionId),
        narration: this.getNarrationContext(sessionId),
      };
    } catch (err) {
      const error =
        err instanceof GameError
          ? err
          : new GameError('INVALID_ACTION', (err as Error).message);
      return {
        ok: false,
        error: { code: error.code, message: error.message, details: error.details },
        version: store.getSession(this.db, sessionId)?.version ?? session.version,
      };
    }
  }
}

export { clearCustomTemplates };
