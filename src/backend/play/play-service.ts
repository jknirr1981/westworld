import type { GameService } from '../service.js';
import type {
  ActionProposal,
  AppliedAction,
  ContentRating,
  GameMemberRecord,
  GameRecord,
  LlmUsage,
  NarratorTurnResult,
} from '../types.js';
import { GameError } from '../types.js';
import * as store from '../db/store.js';
import * as play from '../db/play-store.js';
import * as saves from '../db/save-store.js';
import type { ContinueCampaign, SavePointRecord } from '../types.js';
import { buildNarratorPrompt, buildSummaryCompressPrompt } from '../narrator/prompts.js';
import { parseNarratorOutput } from '../narrator/schema.js';
import { usageFromText } from '../ai/provider.js';
import { validateCharacterCreation, type CharacterCreateInput } from './character-creation.js';
import { RealtimeHub } from './realtime.js';
import { loadCharacterSheet } from '../characters/sheets.js';
import { buildBackstoryPrompt } from '../narrator/prompts.js';
import { parseWith } from '../../characters/schema.js';
import { z } from 'zod';

export const MAX_PLAYERS = 6;
export const MAX_NARRATOR_RETRIES = 2; // 3 total attempts
export const AUTO_SAVE_LIMIT = saves.AUTO_SAVE_LIMIT;
const SUMMARY_SOFT_LIMIT = 1600;
const ROLL_ACTION_TYPES = new Set(['check', 'roll_dice', 'sheet_roll', 'attack']);

const backstoryRequestSchema = z.object({
  name: z.string().max(60).optional(),
  raceId: z.string().optional(),
  classId: z.string().optional(),
  backgroundId: z.string().optional(),
  notes: z.string().max(500).optional(),
});

export interface CreateGameInput {
  templateId: string;
  concept: string;
  hostName: string;
  contentRating?: ContentRating;
  seed?: number;
}

export class PlayService {
  readonly hub: RealtimeHub;
  private readonly resolvingGames = new Set<string>();

  constructor(
    public readonly games: GameService,
    hub?: RealtimeHub,
  ) {
    this.hub = hub ?? new RealtimeHub();
  }

  private db() {
    return this.games.db;
  }

  private assertNotResolving(gameId: string, action = 'That action'): void {
    if (this.resolvingGames.has(gameId)) {
      throw new GameError(
        'CONFLICT',
        `${action} cannot run while a turn is resolving; please wait a moment`,
        { gameId },
        409,
      );
    }
  }

  private async withGameLock<T>(gameId: string, action: string, fn: () => Promise<T>): Promise<T> {
    this.assertNotResolving(gameId, action);
    this.resolvingGames.add(gameId);
    try {
      return await fn();
    } finally {
      this.resolvingGames.delete(gameId);
    }
  }

  requireMemberForGame(gameId: string, token: string): { game: GameRecord; member: GameMemberRecord } {
    const game = play.requireGame(this.db(), gameId);
    const member = play.getMemberByToken(this.db(), token);
    if (!member || member.gameId !== game.id) {
      throw new GameError('UNAUTHORIZED', 'Invalid or missing player token', undefined, 401);
    }
    return { game, member };
  }

  async createGame(input: CreateGameInput) {
    if (!input || typeof input !== 'object') {
      throw new GameError('VALIDATION_FAILED', 'Game creation payload is required');
    }
    const hostName = typeof input.hostName === 'string' ? input.hostName.trim() : '';
    const concept = typeof input.concept === 'string' ? input.concept.trim() : '';
    const templateId = typeof input.templateId === 'string' ? input.templateId.trim() : '';
    if (!hostName) throw new GameError('VALIDATION_FAILED', 'Host display name is required');
    if (hostName.length > 60) throw new GameError('VALIDATION_FAILED', 'Host display name is too long');
    if (!concept) throw new GameError('VALIDATION_FAILED', 'A campaign concept is required');
    if (concept.length > 2000) throw new GameError('VALIDATION_FAILED', 'Campaign concept is too long');
    if (!templateId) throw new GameError('VALIDATION_FAILED', 'A genre templateId is required');
    const rating: ContentRating = input.contentRating === 'mature' ? 'mature' : 'teen';

    const host = this.games.createPlayer(hostName);
    const generated = await this.games.generateWorld({
      concept,
      templateId,
      createdBy: host.id,
      partyMode: true,
      seed: input.seed,
    });

    const created = this.db().transaction(() => {
      const game = play.insertGame(this.db(), {
        worldId: generated.world.id,
        sessionId: generated.session.id,
        hostPlayerId: host.id,
        contentRating: rating,
      });
      const member = play.insertMember(this.db(), {
        gameId: game.id,
        playerId: host.id,
        displayName: hostName,
        isHost: true,
      });
      play.insertStoryBeat(this.db(), {
        gameId: game.id,
        sessionId: game.sessionId,
        kind: 'system',
        text: `${hostName} created the game. Invite code: ${game.inviteCode}`,
      });
      if (generated.usage) {
        play.insertUsage(this.db(), {
          gameId: game.id,
          sessionId: game.sessionId,
          provider: this.games.llm.name,
          model: this.games.llm.model,
          purpose: 'worldgen',
          usage: generated.usage,
        });
      }
      return { game, member };
    })();

    return {
      game: created.game,
      member: created.member,
      token: created.member.token,
      inviteCode: created.game.inviteCode,
      world: generated.world,
      state: this.getPlayState(created.game.id, created.member.token),
    };
  }

  joinGame(inviteCode: string, displayName: string) {
    if (typeof inviteCode !== 'string' || !inviteCode.trim()) {
      throw new GameError('VALIDATION_FAILED', 'Invite code is required');
    }
    const name = typeof displayName === 'string' ? displayName.trim() : '';
    if (!name) throw new GameError('VALIDATION_FAILED', 'Display name is required');
    if (name.length > 60) throw new GameError('VALIDATION_FAILED', 'Display name is too long');
    const game = play.requireGameByCode(this.db(), inviteCode);
    this.assertNotResolving(game.id, 'Joining the game');
    if (game.status === 'ended') {
      throw new GameError('INVALID_ACTION', 'This game has ended');
    }
    const existing = play.listMembers(this.db(), game.id);
    if (existing.length >= MAX_PLAYERS) {
      throw new GameError('INVALID_ACTION', `This game is full (${MAX_PLAYERS} players max)`);
    }
    const player = this.games.createPlayer(name);
    const member = play.insertMember(this.db(), {
      gameId: game.id,
      playerId: player.id,
      displayName: name,
      isHost: false,
    });
    play.insertStoryBeat(this.db(), {
      gameId: game.id,
      sessionId: game.sessionId,
      kind: 'join',
      speaker: name,
      text: `${name} joined the table.`,
    });
    const state = this.getPlayState(game.id, member.token);
    this.hub.broadcast(game.id, 'state', state);
    return { game, member, token: member.token, inviteCode: game.inviteCode, state };
  }

  createCharacter(gameId: string, token: string, input: CharacterCreateInput) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    this.assertNotResolving(game.id, 'Character creation');
    if (member.actorId) {
      throw new GameError('INVALID_ACTION', 'You already have a character in this game');
    }
    const world = store.requireWorld(this.db(), game.worldId);
    const template = world.templateSnapshot;
    const validated = validateCharacterCreation(template, input);

    const actor = this.games.createActor({
      worldId: world.id,
      kind: 'pc',
      name: validated.name,
      concept: validated.role.name,
      description: validated.backstory || validated.role.description,
      playerId: member.playerId,
      stats: validated.stats,
    });
    play.setMemberActor(this.db(), member.id, actor.id);

    if (validated.role.startingGear.length > 0) {
      const session = store.requireSession(this.db(), game.sessionId);
      const actions: ActionProposal[] = validated.role.startingGear.map((g) => ({
        type: 'add_item' as const,
        actorId: actor.id,
        item: {
          name: g.name,
          description: g.description,
          categoryId: g.categoryId,
          properties: g.properties,
        },
        quantity: g.quantity ?? 1,
      }));
      const result = this.games.proposeActions(game.sessionId, {
        expectedVersion: session.version,
        proposedBy: 'system',
        reason: `Starting gear for ${validated.role.name}`,
        actions,
      });
      if (!result.ok) {
        throw new GameError(
          result.error.code,
          `Could not grant starting gear: ${result.error.message}`,
          result.error.details,
        );
      }
      // Equip items marked equipped
      const fresh = this.games.getActor(actor.id);
      const equipActions: ActionProposal[] = [];
      for (const g of validated.role.startingGear) {
        if (!g.equipped) continue;
        const inst = fresh.inventory.find((i) => i.item.name === g.name);
        if (inst) equipActions.push({ type: 'equip_item', instanceId: inst.id, equipped: true });
      }
      if (equipActions.length) {
        const after = store.requireSession(this.db(), game.sessionId);
        this.games.proposeActions(game.sessionId, {
          expectedVersion: after.version,
          proposedBy: 'system',
          reason: 'Equip starting gear',
          actions: equipActions,
        });
      }
    }

    play.insertStoryBeat(this.db(), {
      gameId: game.id,
      sessionId: game.sessionId,
      kind: 'system',
      speaker: member.displayName,
      text: `${member.displayName} created ${validated.name} the ${validated.role.name}.`,
    });
    const state = this.getPlayState(game.id, token);
    this.hub.broadcast(game.id, 'state', state);
    return { character: this.games.getActor(actor.id), state };
  }

  async submitIntent(gameId: string, token: string, text: string) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    this.assertNotResolving(game.id, 'Submitting an action');
    if (game.status !== 'playing') {
      throw new GameError('INVALID_ACTION', 'The game has not started yet');
    }
    if (!member.actorId) {
      throw new GameError('INVALID_ACTION', 'Create a character before submitting an action');
    }
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (!trimmed) throw new GameError('VALIDATION_FAILED', 'Action text is required');
    if (trimmed.length > 2000) throw new GameError('VALIDATION_FAILED', 'Action text is too long (max 2000 characters)');
    play.upsertIntent(this.db(), {
      gameId: game.id,
      sessionId: game.sessionId,
      round: game.turnRound,
      memberId: member.id,
      actorId: member.actorId,
      text: trimmed,
    });
    const allReady = this.allReady(game);
    let resolved: NarratorTurnResult | undefined;
    if (allReady) {
      resolved = await this.resolveTurn(game.id, token, { auto: true });
    } else {
      this.hub.broadcast(game.id, 'state', this.getPlayState(game.id, token));
    }
    return { submitted: true, autoResolved: allReady, resolved, state: this.getPlayState(game.id, token) };
  }

  async startGame(gameId: string, token: string) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    if (!member.isHost) throw new GameError('UNAUTHORIZED', 'Only the host can start the game', undefined, 403);
    return this.withGameLock(game.id, 'Starting the game', async () => {
      const fresh = play.requireGame(this.db(), game.id);
      if (fresh.status !== 'lobby') throw new GameError('INVALID_ACTION', 'The game has already started');
      const members = play.listMembers(this.db(), fresh.id);
      if (!members.some((m) => m.actorId)) {
        throw new GameError('INVALID_ACTION', 'At least one player needs a character before starting');
      }
      // Run opening narration BEFORE marking the game as 'playing' so an LLM failure
      // never bricks the game in a half-started state; the host can simply retry.
      const result = await this.runNarrator(fresh, { opening: true });
      play.updateGame(this.db(), fresh.id, { status: 'playing', turnRound: 1 });
      play.insertStoryBeat(this.db(), {
        gameId: fresh.id,
        sessionId: fresh.sessionId,
        kind: 'system',
        text: 'The game has started.',
      });
      this.autoCheckpoint(fresh.id, 0);
      const state = this.getPlayState(fresh.id, token);
      this.hub.broadcast(fresh.id, 'state', state);
      return { ...result, state };
    });
  }

  async resolveTurn(gameId: string, token: string, opts: { auto?: boolean } = {}) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    if (!opts.auto && !member.isHost) {
      throw new GameError('UNAUTHORIZED', 'Only the host can advance the turn', undefined, 403);
    }
    return this.withGameLock(game.id, 'Resolving the turn', async () => {
      const fresh = play.requireGame(this.db(), game.id);
      if (fresh.status !== 'playing') {
        throw new GameError('INVALID_ACTION', 'The game is not in play');
      }
      const intents = play.listIntents(this.db(), fresh.id, fresh.turnRound);
      if (intents.length === 0) {
        throw new GameError('INVALID_ACTION', 'No actions have been submitted this turn');
      }
      const result = await this.runNarrator(fresh, { opening: false });
      const resolvedRound = fresh.turnRound;
      play.updateGame(this.db(), fresh.id, { turnRound: fresh.turnRound + 1 });
      this.autoCheckpoint(fresh.id, resolvedRound);
      const state = this.getPlayState(fresh.id, token);
      this.hub.broadcast(fresh.id, 'state', state);
      return { ...result, state };
    });
  }

  getPlayState(gameId: string, token: string) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    return this.buildState(game, member);
  }

  private allReady(game: GameRecord): boolean {
    const members = play.listMembers(this.db(), game.id).filter((m) => m.actorId);
    if (members.length === 0) return false;
    const intents = play.listIntents(this.db(), game.id, game.turnRound);
    const submitted = new Set(intents.map((i) => i.memberId));
    return members.every((m) => submitted.has(m.id));
  }

  private buildState(game: GameRecord, you: GameMemberRecord) {
    const members = play.listMembers(this.db(), game.id);
    const snapshot = this.games.getState(game.sessionId);
    const narration = this.games.getNarrationContext(game.sessionId);
    const story = play.listStory(this.db(), game.id);
    const rolls = play.listRolls(this.db(), game.id);
    const intents = play.listIntents(this.db(), game.id, game.turnRound);
    const intentByMember = new Map(intents.map((i) => [i.memberId, i]));
    const usage = play.usageTotals(this.db(), game.id);
    const waitingOn = members
      .filter((m) => m.actorId && !intentByMember.has(m.id) && game.status === 'playing')
      .map((m) => m.displayName);

    return {
      game: {
        id: game.id,
        inviteCode: game.inviteCode,
        status: game.status,
        contentRating: game.contentRating,
        turnRound: game.turnRound,
        campaignSummary: game.campaignSummary,
        templateId: snapshot.world.templateId,
        worldName: snapshot.world.name,
        settingSummary: snapshot.world.settingSummary,
      },
      session: { id: snapshot.session.id, version: snapshot.session.version },
      you: {
        memberId: you.id,
        playerId: you.playerId,
        displayName: you.displayName,
        isHost: you.isHost,
        actorId: you.actorId,
        character: you.actorId ? this.games.getActor(you.actorId) : null,
        sheet: you.actorId ? (loadCharacterSheet(this.db(), you.actorId, snapshot.world.templateSnapshot)?.sheet ?? null) : null,
      },
      sheets: Object.fromEntries(
        snapshot.actors
          .filter((a) => a.kind === 'pc')
          .map((a) => {
            const loaded = loadCharacterSheet(this.db(), a.id, snapshot.world.templateSnapshot);
            return [
              a.id,
              loaded
                ? {
                    level: loaded.sheet.identity.level,
                    archetype: loaded.sheet.identity.archetype,
                    className: loaded.sheet.identity.className,
                    race: loaded.sheet.identity.subrace ?? loaded.sheet.identity.race,
                    armorClass: loaded.sheet.armorClass,
                    maxHp: loaded.sheet.maxHp,
                    passivePerception: loaded.sheet.passivePerception,
                  }
                : null,
            ];
          }),
      ),
      members: members.map((m) => ({
        id: m.id,
        displayName: m.displayName,
        isHost: m.isHost,
        actorId: m.actorId,
        characterName: m.actorId
          ? snapshot.actors.find((a) => a.id === m.actorId)?.name ?? null
          : null,
        submitted: intentByMember.has(m.id),
        intentText: m.id === you.id || game.status !== 'playing' ? (intentByMember.get(m.id)?.text ?? null) : null,
      })),
      party: snapshot.actors.filter((a) => a.kind === 'pc'),
      opponents: snapshot.actors.filter((a) => a.kind === 'npc'),
      encounter: snapshot.encounter,
      narration,
      story,
      rolls,
      waitingOn,
      usage,
      template: snapshot.world.templateSnapshot,
      saves: saves.listSavePointsByGame(this.db(), game.id),
    };
  }


  // --- SRD character sheets ---

  private requireSheetAccess(gameId: string, token: string, actorId: string, write: boolean) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    const actor = store.getActor(this.db(), actorId);
    if (!actor || actor.worldId !== game.worldId) {
      throw new GameError('ENTITY_NOT_FOUND', 'That character is not in this game', { actorId }, 404);
    }
    if (write && member.actorId !== actorId && !member.isHost) {
      throw new GameError('UNAUTHORIZED', 'Only the player who owns this character (or the host) can do that', undefined, 403);
    }
    return { game, member, actor };
  }

  characterOptions(gameId: string, token: string) {
    const { game } = this.requireMemberForGame(gameId, token);
    return this.games.characterOptionsForWorld(game.worldId);
  }

  rollAbilityScores(gameId: string, token: string) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    this.assertNotResolving(game.id, 'Rolling ability scores');
    if (member.actorId) throw new GameError('INVALID_ACTION', 'You already have a character in this game');
    const set = this.games.rollAbilityScores({ worldId: game.worldId, gameId: game.id, memberId: member.id });
    const detail = set.sets.map((x) => `[${x.dice.join(',')}]→${x.total}`).join(' ');
    const summary = `${member.displayName} rolled ability scores (4d6 drop lowest): ${set.values.join(', ')}`;
    play.insertRoll(this.db(), {
      gameId: game.id,
      sessionId: game.sessionId,
      actorId: undefined,
      notation: '6×4d6kh3',
      result: { seed: set.seed, sets: set.sets, values: set.values, rollSetId: set.id },
      summary: `${summary} ${detail}`,
    });
    play.insertStoryBeat(this.db(), { gameId: game.id, sessionId: game.sessionId, kind: 'roll', speaker: member.displayName, text: summary });
    this.hub.broadcast(game.id, 'roll', { summary, rollSet: set });
    this.hub.broadcast(game.id, 'state', this.getPlayState(game.id, token));
    return { rollSet: set };
  }

  createSheetCharacter(gameId: string, token: string, choices: unknown) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    this.assertNotResolving(game.id, 'Character creation');
    if (member.actorId) throw new GameError('INVALID_ACTION', 'You already have a character in this game');
    const created = this.games.createSheetCharacter({
      worldId: game.worldId,
      sessionId: game.sessionId,
      playerId: member.playerId,
      choices,
      gameId: game.id,
      memberId: member.id,
    });
    play.setMemberActor(this.db(), member.id, created.character.id);
    const id = created.sheet.identity;
    play.insertStoryBeat(this.db(), {
      gameId: game.id,
      sessionId: game.sessionId,
      kind: 'system',
      speaker: member.displayName,
      text: `${member.displayName} created ${id.name}, a level ${id.level} ${id.subrace ?? id.race} ${id.archetype}${id.archetype !== id.className ? ` (${id.className})` : ''}. HP ${created.sheet.maxHp}, AC ${created.sheet.armorClass}.`,
    });
    const state = this.getPlayState(game.id, token);
    this.hub.broadcast(game.id, 'state', state);
    return { ...created, state };
  }

  getCharacterSheet(gameId: string, token: string, actorId: string) {
    this.requireSheetAccess(gameId, token, actorId, false);
    return this.games.getCharacterSheet(actorId);
  }

  levelUpCharacter(gameId: string, token: string, actorId: string, input: unknown) {
    const { game, member } = this.requireSheetAccess(gameId, token, actorId, true);
    this.assertNotResolving(game.id, 'Leveling up');
    const result = this.games.levelUpCharacter(game.sessionId, actorId, input, member.displayName);
    if (result.hp.method === 'roll') {
      play.insertRoll(this.db(), {
        gameId: game.id,
        sessionId: game.sessionId,
        actorId,
        notation: `1d${result.hp.die}`,
        result: result.hp,
        summary: result.summary,
      });
    }
    play.insertStoryBeat(this.db(), { gameId: game.id, sessionId: game.sessionId, kind: 'system', speaker: member.displayName, text: result.summary });
    const state = this.getPlayState(game.id, token);
    this.hub.broadcast(game.id, 'state', state);
    return { ...result, state };
  }

  sheetRoll(gameId: string, token: string, actorId: string, request: unknown) {
    const { game, member } = this.requireSheetAccess(gameId, token, actorId, true);
    this.assertNotResolving(game.id, 'Rolling from the character sheet');
    const result = this.games.rollFromSheet(game.sessionId, actorId, request, member.displayName);
    this.recordRolls(game, [result.applied]);
    this.hub.broadcast(game.id, 'roll', { summary: result.applied.summary, payload: result.applied.payload, by: member.displayName });
    const state = this.getPlayState(game.id, token);
    this.hub.broadcast(game.id, 'state', state);
    return { roll: result.applied, version: result.version, state };
  }

  async suggestBackstory(gameId: string, token: string, raw: unknown) {
    const { game } = this.requireMemberForGame(gameId, token);
    const input = parseWith(backstoryRequestSchema, raw, 'backstory request');
    const world = store.requireWorld(this.db(), game.worldId);
    const options = this.games.characterOptionsForWorld(game.worldId);
    const cls = options.classes.find((c) => c.id === input.classId);
    const race = options.races.find((r) => r.id === input.raceId);
    const bg = options.backgrounds.find((b) => b.id === input.backgroundId);
    const prompt = buildBackstoryPrompt({
      template: world.templateSnapshot,
      rating: game.contentRating,
      setting: world.settingSummary,
      name: input.name?.trim() || 'the character',
      archetype: cls ? `${cls.archetype}${cls.archetype !== cls.name ? ` (${cls.name})` : ''}` : 'adventurer',
      race: race?.name ?? 'human',
      background: bg?.name ?? 'unknown',
      notes: input.notes ?? '',
    });
    const completion = await this.completeOrThrow(prompt, 'backstory', game);
    const parsed = (completion.parsed ?? {}) as { backstory?: string };
    const backstory = (parsed.backstory ?? completion.text ?? '').toString().trim().slice(0, 1500);
    return { backstory };
  }

  listSaves(gameId: string, token: string): SavePointRecord[] {
    const { game } = this.requireMemberForGame(gameId, token);
    return saves.listSavePointsByGame(this.db(), game.id);
  }

  createSave(gameId: string, token: string, name?: string) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    this.assertNotResolving(game.id, 'Creating a save');
    const trimmed = (typeof name === 'string' ? name : '').trim().slice(0, 100);
    const save = this.db().transaction(() =>
      saves.createSavePoint(this.db(), {
        game,
        name: trimmed || saves.defaultSaveName('manual'),
        kind: 'manual',
        createdBy: member.displayName,
        createdByMemberId: member.id,
      }),
    )();
    const state = this.getPlayState(gameId, token);
    this.hub.broadcast(game.id, 'state', state);
    return { save, state };
  }

  restoreSave(gameId: string, token: string, saveId: string) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    if (!member.isHost) {
      throw new GameError('UNAUTHORIZED', 'Only the host can load a save', undefined, 403);
    }
    this.assertNotResolving(game.id, 'Loading a save');
    const save = saves.requireSavePoint(this.db(), saveId);
    const result = this.db().transaction(() =>
      saves.restoreSavePoint(this.db(), game.id, save, member.displayName),
    )();
    const state = this.getPlayState(gameId, token);
    this.hub.broadcast(game.id, 'state', state);
    return { save: saves.getSavePoint(this.db(), save.id), version: result.version, state };
  }

  continueCampaigns(campaigns: Array<{ gameId: string; token: string }>): {
    campaigns: ContinueCampaign[];
  } {
    if (!Array.isArray(campaigns)) return { campaigns: [] };
    const out: ContinueCampaign[] = [];
    for (const entry of campaigns.slice(0, 50)) {
      if (!entry?.gameId || !entry?.token) continue;
      const member = play.getMemberByToken(this.db(), entry.token);
      const game = play.getGame(this.db(), entry.gameId);
      if (!member || !game || member.gameId !== game.id) continue;
      const world = store.getWorld(this.db(), game.worldId);
      out.push({
        gameId: game.id,
        inviteCode: game.inviteCode,
        worldName: world?.name ?? 'Campaign',
        status: game.status,
        turnRound: game.turnRound,
        updatedAt: game.updatedAt,
        you: { displayName: member.displayName, isHost: member.isHost },
        latestSave: saves.latestSavePoint(this.db(), game.id),
      });
    }
    return { campaigns: out };
  }

  /** Visible for tests; also used after each resolved turn. */
  autoCheckpoint(gameId: string, turnRound?: number): SavePointRecord {
    const game = play.requireGame(this.db(), gameId);
    return this.db().transaction(() => {
      const save = saves.createSavePoint(this.db(), {
        game,
        name: saves.defaultSaveName('auto', turnRound ?? game.turnRound),
        kind: 'auto',
        createdBy: 'System',
        createdByMemberId: null,
      });
      saves.pruneAutoSaves(this.db(), game.sessionId, AUTO_SAVE_LIMIT);
      return saves.getSavePoint(this.db(), save.id)!;
    })();
  }

  private compactStateJson(game: GameRecord, opening: boolean, retry: number, previousError?: string) {
    const snapshot = this.games.getState(game.sessionId);
    const members = play.listMembers(this.db(), game.id);
    const intents = opening ? [] : play.listIntents(this.db(), game.id, game.turnRound);
    const memberById = new Map(members.map((m) => [m.id, m]));
    const sheetSummary = (actorId: string) => {
      const loaded = loadCharacterSheet(this.db(), actorId, snapshot.world.templateSnapshot);
      if (!loaded) return undefined;
      const sh = loaded.sheet;
      return {
        level: sh.identity.level,
        archetype: sh.identity.archetype,
        ac: sh.armorClass,
        passivePerception: sh.passivePerception,
        proficientSkills: Object.fromEntries(sh.skills.filter((k) => k.proficient).map((k) => [k.id, k.modifier])),
        attacks: sh.attacks.slice(0, 4).map((x) => ({ attackId: x.id, name: x.name, toHit: x.toHit, damage: x.damage })),
        spellSaveDc: sh.spellcasting?.saveDc,
      };
    };
    const toActor = (a: (typeof snapshot.actors)[number]) => ({
      id: a.id,
      sheet: a.kind === 'pc' ? sheetSummary(a.id) : undefined,
      ac: a.extras.armorClass,
      name: a.name,
      kind: a.kind,
      hp: a.resources.hp?.current,
      hpMax: a.resources.hp?.max ?? undefined,
      resources: Object.fromEntries(
        Object.entries(a.resources).map(([k, v]) => [k, v.current]),
      ),
      stats: a.stats,
      inventory: a.inventory.map((i) => ({
        id: i.id,
        name: i.item.name,
        quantity: i.quantity,
        onUseHeal: i.item.properties.onUse?.heal,
      })),
    });
    return {
      templateId: snapshot.world.templateId,
      opening,
      retry,
      previousError,
      setting: snapshot.world.settingSummary,
      intents: intents.map((i) => {
        const actor = snapshot.actors.find((a) => a.id === i.actorId);
        return {
          actorId: i.actorId,
          actorName: actor?.name ?? memberById.get(i.memberId)?.displayName ?? 'Player',
          memberName: memberById.get(i.memberId)?.displayName,
          text: i.text,
        };
      }),
      party: snapshot.actors.filter((a) => a.kind === 'pc').map(toActor),
      npcs: snapshot.actors.filter((a) => a.kind === 'npc').map(toActor),
    };
  }

  private async runNarrator(game: GameRecord, opts: { opening: boolean }): Promise<NarratorTurnResult> {
    const world = store.requireWorld(this.db(), game.worldId);
    const template = world.templateSnapshot;
    const members = play.listMembers(this.db(), game.id);
    const intents = opts.opening ? [] : play.listIntents(this.db(), game.id, game.turnRound);
    const intentViews = intents.map((i) => {
      const actor = i.actorId ? store.getActor(this.db(), i.actorId) : undefined;
      const member = members.find((m) => m.id === i.memberId);
      return {
        actorName: actor?.name ?? member?.displayName ?? 'Player',
        actorId: i.actorId ?? '',
        text: i.text,
      };
    });

    let previousError: string | undefined;
    let lastNarration = '';
    let lastSummary = '';
    let retries = 0;
    let lastUsage: LlmUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, estimatedCostUsd: 0 };
    const usageSum: LlmUsage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, estimatedCostUsd: 0 };

    const attempts = MAX_NARRATOR_RETRIES + 1;
    for (let retry = 0; retry < attempts; retry++) {
      retries = retry;
      const context = this.games.getNarrationContext(game.sessionId);
      const prompt = buildNarratorPrompt({
        template,
        rating: game.contentRating,
        context,
        campaignSummary: game.campaignSummary,
        intents: intentViews,
        opening: opts.opening,
        previousError,
        retry,
        stateJson: this.compactStateJson(game, opts.opening, retry, previousError),
      });
      const completion = await this.completeOrThrow(prompt, retry > 0 ? 'narrate_retry' : 'narrate', game);
      lastUsage = completion.usage;
      usageSum.inputTokens += completion.usage.inputTokens;
      usageSum.outputTokens += completion.usage.outputTokens;
      usageSum.totalTokens += completion.usage.totalTokens;
      usageSum.estimatedCostUsd =
        Math.round((usageSum.estimatedCostUsd + completion.usage.estimatedCostUsd) * 1_000_000) /
        1_000_000;

      let parsed;
      try {
        parsed = parseNarratorOutput(completion.parsed ?? completion.text);
      } catch (err) {
        previousError = err instanceof GameError ? err.message : (err as Error).message;
        lastNarration = typeof completion.text === 'string' ? completion.text.slice(0, 500) : lastNarration;
        continue;
      }
      lastNarration = parsed.narration;
      lastSummary = parsed.summary || parsed.narration.slice(0, 180);

      if (!parsed.actions || parsed.actions.length === 0) {
        await this.commitNarration(game, lastNarration, lastSummary, [], usageSum);
        return {
          narration: lastNarration,
          applied: [],
          retries,
          summary: lastSummary,
          version: store.requireSession(this.db(), game.sessionId).version,
          usage: usageSum,
        };
      }

      const session = store.requireSession(this.db(), game.sessionId);
      const result = this.games.proposeActions(game.sessionId, {
        expectedVersion: session.version,
        proposedBy: 'narrator',
        reason: lastSummary || 'Narrator resolution',
        actions: parsed.actions as ActionProposal[],
      });
      if (result.ok) {
        this.recordRolls(game, result.applied);
        await this.commitNarration(game, lastNarration, lastSummary, result.applied, usageSum);
        return {
          narration: lastNarration,
          applied: result.applied,
          retries,
          summary: lastSummary,
          version: result.version,
          usage: usageSum,
        };
      }
      previousError = `${result.error.code}: ${result.error.message}`;
    }

    const fallback =
      lastNarration ||
      'The next moment is messy and the plan has to be adjusted. Nothing irreversible happens.';
    const note = previousError ? ` (${previousError})` : '';
    await this.commitNarration(
      game,
      `${fallback}\n\nThe rules engine held the line on the numbers${note}.`,
      lastSummary || 'The beat resolved without mechanical changes.',
      [],
      usageSum,
    );
    return {
      narration: fallback,
      applied: [],
      rejected: previousError
        ? { code: 'NARRATOR_RETRY_EXHAUSTED', message: previousError }
        : undefined,
      retries,
      summary: lastSummary,
      version: store.requireSession(this.db(), game.sessionId).version,
      usage: lastUsage,
    };
  }

  private async completeOrThrow(
    prompt: { system: string; user: string },
    purpose: string,
    game: GameRecord,
  ) {
    const llm = this.games.llm;
    let completion;
    if (typeof llm.complete === 'function') {
      completion = await llm.complete(prompt, { expectJson: true });
    } else {
      const parsed = await llm.completeJson(prompt);
      const textOut = JSON.stringify(parsed);
      completion = {
        text: textOut,
        parsed,
        usage: usageFromText(llm.model ?? llm.name, prompt.system, prompt.user, textOut),
        model: llm.model,
      };
    }
    play.insertUsage(this.db(), {
      gameId: game.id,
      sessionId: game.sessionId,
      provider: llm.name,
      model: completion.model ?? llm.model,
      purpose,
      usage: completion.usage,
    });
    return completion;
  }

  // The above is a problem — runNarrator should be async. I'll convert callers to async.
  private recordRolls(game: GameRecord, applied: AppliedAction[]): void {
    for (const item of applied) {
      if (!ROLL_ACTION_TYPES.has(item.type)) continue;
      const payload = (item.payload ?? {}) as {
        actorId?: string;
        notation?: string;
        roll?: unknown;
        result?: unknown;
      };
      play.insertRoll(this.db(), {
        gameId: game.id,
        sessionId: game.sessionId,
        actorId: payload.actorId,
        notation: payload.notation ?? item.type,
        result: payload.roll ?? payload.result ?? payload,
        summary: item.summary,
      });
      play.insertStoryBeat(this.db(), {
        gameId: game.id,
        sessionId: game.sessionId,
        kind: 'roll',
        text: item.summary,
        payload,
      });
    }
  }

  private async commitNarration(
    game: GameRecord,
    narration: string,
    summary: string,
    applied: AppliedAction[],
    _usage: LlmUsage,
  ): Promise<void> {
    play.insertStoryBeat(this.db(), {
      gameId: game.id,
      sessionId: game.sessionId,
      kind: 'narration',
      speaker: 'Narrator',
      text: narration,
    });
    for (const item of applied) {
      if (ROLL_ACTION_TYPES.has(item.type)) continue;
      play.insertStoryBeat(this.db(), {
        gameId: game.id,
        sessionId: game.sessionId,
        kind: 'action',
        text: item.summary,
        payload: item.payload,
      });
    }
    const combined = [game.campaignSummary, summary].filter(Boolean).join('\n');
    const next = await this.compressSummary(game, combined, summary);
    play.updateGame(this.db(), game.id, { campaignSummary: next });
  }

  private async compressSummary(game: GameRecord, combined: string, addition: string): Promise<string> {
    if (combined.length <= SUMMARY_SOFT_LIMIT) return combined;
    try {
      const prompt = buildSummaryCompressPrompt(game.campaignSummary, addition);
      const completion = await this.completeOrThrow(prompt, 'summary', game);
      const parsed = (completion.parsed ?? {}) as { summary?: string };
      if (parsed.summary && parsed.summary.trim()) {
        return parsed.summary.trim().slice(0, SUMMARY_SOFT_LIMIT + 200);
      }
    } catch {
      // Fall through to a local trim so play never stalls on memory compression.
    }
    const kept = combined.slice(-Math.floor(SUMMARY_SOFT_LIMIT * 0.7));
    return `(earlier events compressed)\n${kept}`.slice(-SUMMARY_SOFT_LIMIT);
  }
}
