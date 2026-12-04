/**
 * World-level character operations used by both the generic API and the
 * playtest PlayService: options, ability rolls, creation, sheets, level-up,
 * and sheet rolls. Every mutation is atomic and logged in the event log.
 */
import type { GameService } from '../service.js';
import * as store from '../db/store.js';
import * as sheets from '../db/character-store.js';
import { createSeededRng, type Rng } from '../../dice/index.js';
import type { ActionProposal, ActorSnapshot, AppliedAction } from '../types.js';
import { GameError } from '../types.js';
import {
  buildCharacter,
  characterChoicesSchema,
  characterOptions,
  levelUp,
  levelUpSchema,
  parseWith,
  projectStats,
  finalAbilities,
  rollAbilitySet,
  rollRequestSchema,
  raceById,
  type CharacterSheet,
  type LevelUpResult,
} from '../../characters/index.js';
import { loadCharacterSheet, profileForTemplate, syncActorFromSheet } from './sheets.js';

export function optionsForTemplate(svc: GameService, templateId: string) {
  const template = svc.getTemplate(templateId);
  return { templateId: template.id, templateName: template.name, ...characterOptions(profileForTemplate(template)) };
}

export function optionsForWorld(svc: GameService, worldId: string) {
  const world = store.requireWorld(svc.db, worldId);
  const template = world.templateSnapshot;
  return { templateId: template.id, templateName: template.name, ...characterOptions(profileForTemplate(template)) };
}

export function rollAbilityScores(
  svc: GameService,
  input: { worldId: string; gameId?: string | null; memberId?: string | null; seed?: number },
) {
  store.requireWorld(svc.db, input.worldId);
  const seed = Number.isInteger(input.seed) ? (input.seed as number) : Math.floor(Math.random() * 2 ** 31);
  const set = rollAbilitySet(createSeededRng(seed));
  const record = sheets.insertRollSet(svc.db, {
    worldId: input.worldId,
    gameId: input.gameId,
    memberId: input.memberId,
    seed,
    set,
  });
  store.appendEvent(svc.db, {
    worldId: input.worldId,
    type: 'ability_scores_rolled',
    payload: { summary: `Rolled ability scores (4d6 drop lowest): ${set.values.join(', ')}`, rollSetId: record.id, seed, sets: set.sets },
  });
  return record;
}

export interface CreateSheetCharacterInput {
  worldId: string;
  sessionId: string;
  playerId?: string | null;
  choices: unknown;
  /** When set, the roll set must belong to this game/member. */
  gameId?: string;
  memberId?: string;
}

export interface CreatedSheetCharacter {
  character: ActorSnapshot;
  sheet: CharacterSheet;
}

export function createSheetCharacter(svc: GameService, input: CreateSheetCharacterInput): CreatedSheetCharacter {
  const db = svc.db;
  const world = store.requireWorld(db, input.worldId);
  const session = store.requireSession(db, input.sessionId);
  if (session.worldId !== world.id) throw new GameError('VALIDATION_FAILED', 'Session does not belong to this world');
  const template = world.templateSnapshot;
  const profile = profileForTemplate(template);
  const choices = parseWith(characterChoicesSchema, input.choices, 'character');

  let rolledValues: number[] | undefined;
  if (choices.abilityMethod === 'roll') {
    if (!choices.rollSetId) throw new GameError('VALIDATION_FAILED', 'Roll your ability scores first (rollSetId is missing)');
    const set = sheets.getRollSet(db, choices.rollSetId);
    if (!set || set.worldId !== world.id) throw new GameError('VALIDATION_FAILED', 'That ability roll does not belong to this world');
    if (input.gameId && set.gameId !== input.gameId) throw new GameError('VALIDATION_FAILED', 'That ability roll is from a different game');
    if (input.memberId && set.memberId !== input.memberId) throw new GameError('VALIDATION_FAILED', 'That ability roll belongs to another player');
    if (set.usedByActorId) throw new GameError('VALIDATION_FAILED', 'That ability roll was already used for another character');
    rolledValues = set.values;
  }

  const built = buildCharacter(choices, { profile, rolledValues });
  const race = raceById(built.state.raceId);
  const raceLabel =
    race?.subraces.find((x) => x.id === built.state.subraceId)?.name ?? race?.name ?? built.state.raceId;
  const stats = projectStats(profile, template, finalAbilities(built.state));

  const actor = db.transaction(() => {
    const created = svc.createActor({
      worldId: world.id,
      kind: 'pc',
      name: built.state.name,
      concept: `Level 1 ${built.state.archetypeName} (${raceLabel})`,
      description: built.state.description || built.state.backstory || profile.archetypes[built.state.classId]?.description || '',
      playerId: input.playerId ?? null,
      stats,
    });
    sheets.insertSheet(db, { actorId: created.id, worldId: world.id, playerId: input.playerId ?? null, state: built.state });
    if (choices.rollSetId && rolledValues) sheets.markRollSetUsed(db, choices.rollSetId, created.id);
    syncActorFromSheet(db, created.id, template, { hp: 'full' });
    if (profile.id === 'fantasy' && template.resources.some((r) => r.id === 'gp')) {
      store.setResource(db, created.id, 'gp', built.gold, null);
    }
    store.appendEvent(db, {
      worldId: world.id,
      sessionId: session.id,
      type: 'character_sheet_created',
      actorId: created.id,
      payload: {
        summary: `${built.state.name}: level 1 ${built.state.archetypeName} (${built.state.classId}, ${built.state.raceId})`,
        abilityMethod: built.state.abilityMethod,
        baseAbilities: built.state.baseAbilities,
        rollSetId: choices.rollSetId,
      },
    });
    return created;
  })();

  if (built.grants.length) {
    const fresh = store.requireSession(db, session.id);
    const actions: ActionProposal[] = built.grants.map((g) => ({
      type: 'add_item',
      actorId: actor.id,
      item: { name: g.name, description: g.description, categoryId: g.categoryId, properties: g.properties },
      quantity: g.quantity,
    }));
    const result = svc.proposeActions(session.id, {
      expectedVersion: fresh.version,
      proposedBy: 'system',
      reason: `Starting equipment for ${built.state.name}`,
      actions,
    });
    if (!result.ok) {
      throw new GameError(result.error.code, `Could not grant starting equipment: ${result.error.message}`, result.error.details);
    }
    const inventory = svc.getActor(actor.id).inventory;
    const used = new Set<string>();
    const equips: ActionProposal[] = [];
    for (const g of built.grants) {
      if (!g.equip) continue;
      const inst = inventory.find((i) => i.item.name === g.name && !used.has(i.id));
      if (!inst) continue;
      used.add(inst.id);
      equips.push({ type: 'equip_item', instanceId: inst.id, equipped: true });
    }
    if (equips.length) {
      const after = store.requireSession(db, session.id);
      const eq = svc.proposeActions(session.id, {
        expectedVersion: after.version,
        proposedBy: 'system',
        reason: 'Equip starting gear',
        actions: equips,
      });
      if (!eq.ok) throw new GameError(eq.error.code, `Could not equip starting gear: ${eq.error.message}`);
    }
  }
  const sheet = syncActorFromSheet(db, actor.id, template)!;
  return { character: svc.getActor(actor.id), sheet };
}

export function getCharacterSheet(svc: GameService, actorId: string) {
  const actor = store.requireActor(svc.db, actorId);
  const world = store.requireWorld(svc.db, actor.worldId);
  const loaded = loadCharacterSheet(svc.db, actorId, world.templateSnapshot);
  if (!loaded) throw new GameError('ENTITY_NOT_FOUND', `${actor.name} has no character sheet`, { actorId }, 404);
  return { character: svc.getActor(actorId), sheet: loaded.sheet, state: loaded.row.state };
}

function countingSessionRng(seed: number, already: number): { rng: Rng; consumed: () => number } {
  const base = createSeededRng(seed);
  for (let i = 0; i < already; i++) base();
  let used = 0;
  return {
    rng: () => {
      used += 1;
      return base();
    },
    consumed: () => used,
  };
}

export interface LevelUpOutcome {
  character: ActorSnapshot;
  sheet: CharacterSheet;
  hp: LevelUpResult['hp'];
  previousMaxHp: number;
  newMaxHp: number;
  level: number;
  version: number;
  summary: string;
}

export function levelUpCharacter(svc: GameService, sessionId: string, actorId: string, raw: unknown, by = 'player'): LevelUpOutcome {
  const db = svc.db;
  const input = parseWith(levelUpSchema, raw, 'level-up');
  const out = db.transaction(() => {
    const session = store.requireSession(db, sessionId);
    const world = store.requireWorld(db, session.worldId);
    const actor = store.requireActor(db, actorId);
    if (actor.worldId !== world.id) throw new GameError('ENTITY_NOT_FOUND', 'Character is not in this session', { actorId }, 404);
    const row = sheets.requireSheet(db, actorId);
    const counter = countingSessionRng(session.seed, session.rngCallCount);
    const result = levelUp(row.state, input, counter.rng);
    sheets.updateSheetState(db, actorId, result.state);
    const sheet = syncActorFromSheet(db, actorId, world.templateSnapshot, { hp: { delta: result.hp.gained } })!;
    const updated = store.bumpSessionVersion(db, session, counter.consumed());
    const hpText =
      result.hp.method === 'roll'
        ? `rolled d${result.hp.die} = ${result.hp.roll}`
        : `took the average ${result.hp.value}`;
    const summary = `${actor.name} reached level ${result.state.level} (${result.state.archetypeName}): ${hpText}, ${result.hp.conMod >= 0 ? '+' : ''}${result.hp.conMod} Con → +${result.hp.gained} max HP (${result.newMaxHp})`;
    store.appendEvent(db, {
      worldId: world.id,
      sessionId: session.id,
      type: 'level_up',
      actorId,
      proposedBy: by,
      payload: { summary, level: result.state.level, hp: result.hp, asi: input.asi, spells: input.spells, cantrips: input.cantrips },
      versionAfter: updated.version,
    });
    return { result, sheet, version: updated.version, summary };
  })();
  return {
    character: svc.getActor(actorId),
    sheet: out.sheet,
    hp: out.result.hp,
    previousMaxHp: out.result.previousMaxHp,
    newMaxHp: out.result.newMaxHp,
    level: out.result.state.level,
    version: out.version,
    summary: out.summary,
  };
}

export function rollFromSheet(
  svc: GameService,
  sessionId: string,
  actorId: string,
  raw: unknown,
  proposedBy = 'player',
): { applied: AppliedAction; version: number } {
  const req = parseWith(rollRequestSchema, raw, 'roll');
  const session = store.requireSession(svc.db, sessionId);
  const result = svc.proposeActions(sessionId, {
    expectedVersion: session.version,
    proposedBy,
    reason: 'Sheet roll',
    actions: [{ type: 'sheet_roll', actorId, ...req }],
  });
  if (!result.ok) {
    const status = result.error.code === 'ENTITY_NOT_FOUND' ? 404 : 400;
    throw new GameError(result.error.code, result.error.message, result.error.details, status);
  }
  return { applied: result.applied[0]!, version: result.version };
}

