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

export const MAX_PLAYERS = 6;
export const MAX_NARRATOR_RETRIES = 2; // 3 total attempts
export const AUTO_SAVE_LIMIT = saves.AUTO_SAVE_LIMIT;
const SUMMARY_SOFT_LIMIT = 1600;

export interface CreateGameInput {
  templateId: string;
  concept: string;
  hostName: string;
  contentRating?: ContentRating;
  seed?: number;
}

export class PlayService {
  readonly hub: RealtimeHub;

  constructor(
    public readonly games: GameService,
    hub?: RealtimeHub,
  ) {
    this.hub = hub ?? new RealtimeHub();
  }

  private db() {
    return this.games.db;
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
    const hostName = input.hostName.trim();
    if (!hostName) throw new GameError('VALIDATION_FAILED', 'Host display name is required');
    if (!input.concept.trim()) throw new GameError('VALIDATION_FAILED', 'A campaign concept is required');
    const rating: ContentRating = input.contentRating === 'mature' ? 'mature' : 'teen';

    const host = this.games.createPlayer(hostName);
    const generated = await this.games.generateWorld({
      concept: input.concept.trim(),
      templateId: input.templateId,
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
    const name = displayName.trim();
    if (!name) throw new GameError('VALIDATION_FAILED', 'Display name is required');
    const game = play.requireGameByCode(this.db(), inviteCode);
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
    if (game.status !== 'playing') {
      throw new GameError('INVALID_ACTION', 'The game has not started yet');
    }
    if (!member.actorId) {
      throw new GameError('INVALID_ACTION', 'Create a character before submitting an action');
    }
    const trimmed = text.trim();
    if (!trimmed) throw new GameError('VALIDATION_FAILED', 'Action text is required');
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
    if (game.status !== 'lobby') throw new GameError('INVALID_ACTION', 'The game has already started');
    const members = play.listMembers(this.db(), game.id);
    if (!members.some((m) => m.actorId)) {
      throw new GameError('INVALID_ACTION', 'At least one player needs a character before starting');
    }
    play.updateGame(this.db(), game.id, { status: 'playing', turnRound: 1 });
    const result = await this.runNarrator(play.requireGame(this.db(), game.id), { opening: true });
    play.insertStoryBeat(this.db(), {
      gameId: game.id,
      sessionId: game.sessionId,
      kind: 'system',
      text: 'The game has started.',
    });
    this.autoCheckpoint(game.id, 0);
    const state = this.getPlayState(game.id, token);
    this.hub.broadcast(game.id, 'state', state);
    return { ...result, state };
  }

  async resolveTurn(gameId: string, token: string, opts: { auto?: boolean } = {}) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    if (game.status !== 'playing') {
      throw new GameError('INVALID_ACTION', 'The game is not in play');
    }
    if (!opts.auto && !member.isHost) {
      throw new GameError('UNAUTHORIZED', 'Only the host can advance the turn', undefined, 403);
    }
    const intents = play.listIntents(this.db(), game.id, game.turnRound);
    if (intents.length === 0) {
      throw new GameError('INVALID_ACTION', 'No actions have been submitted this turn');
    }
    const result = await this.runNarrator(game, { opening: false });
    const resolvedRound = game.turnRound;
    play.updateGame(this.db(), game.id, { turnRound: game.turnRound + 1 });
    this.autoCheckpoint(game.id, resolvedRound);
    const state = this.getPlayState(game.id, token);
    this.hub.broadcast(game.id, 'state', state);
    return { ...result, state };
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
      },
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


  listSaves(gameId: string, token: string): SavePointRecord[] {
    const { game } = this.requireMemberForGame(gameId, token);
    return saves.listSavePointsByGame(this.db(), game.id);
  }

  createSave(gameId: string, token: string, name?: string) {
    const { game, member } = this.requireMemberForGame(gameId, token);
    const trimmed = (name ?? '').trim();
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
    const out: ContinueCampaign[] = [];
    for (const entry of campaigns) {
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
    const toActor = (a: (typeof snapshot.actors)[number]) => ({
      id: a.id,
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
      if (item.type !== 'check' && item.type !== 'roll_dice') continue;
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
      if (item.type === 'check' || item.type === 'roll_dice') continue;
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
