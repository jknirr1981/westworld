import { afterEach, describe, expect, it } from 'vitest';
import { GameService } from '../../src/backend/service.js';
import { AUTO_SAVE_LIMIT, PlayService } from '../../src/backend/play/play-service.js';
import { createApp } from '../../src/backend/api/app.js';
import { clearCustomTemplates, getTemplate } from '../../src/backend/templates/index.js';
import { GameError } from '../../src/backend/types.js';

afterEach(() => {
  clearCustomTemplates();
});

const operative = () => {
  const spy = getTemplate('spy');
  const role = spy.roles!.find((r) => r.id === 'operative')!;
  return {
    name: 'Vale',
    roleId: 'operative' as const,
    method: 'standard_array' as const,
    stats: role.recommendedStats,
  };
};

async function startSpyTable(play: PlayService, seed = 21, hostName = 'Jay') {
  const created = await play.createGame({
    templateId: 'spy',
    concept: 'A night infiltration of a Monte Carlo vault.',
    hostName,
    seed,
  });
  play.createCharacter(created.game.id, created.token, operative());
  await play.startGame(created.game.id, created.token);
  return created;
}

function heroOf(play: PlayService, gameId: string, token: string) {
  const state = play.getPlayState(gameId, token);
  const hero = state.you.character!;
  return { state, hero, hp: hero.resources.hp.current };
}

describe('save points', () => {
  it('creates a named save and lists it, defaulting the name when blank', async () => {
    const play = new PlayService(new GameService());
    const created = await startSpyTable(play, 22);
    const named = play.createSave(created.game.id, created.token, 'Before the vault heist');
    expect(named.save.name).toBe('Before the vault heist');
    expect(named.save.kind).toBe('manual');
    expect(named.save.createdBy).toBe('Jay');
    expect(named.save.sessionVersion).toBeGreaterThanOrEqual(0);
    expect(named.state.saves.some((s) => s.id === named.save.id)).toBe(true);

    const blank = play.createSave(created.game.id, created.token, '   ');
    expect(blank.save.name.startsWith('Autosave - ')).toBe(true);
    expect(blank.save.kind).toBe('manual');

    const listed = play.listSaves(created.game.id, created.token);
    expect(listed.map((s) => s.id)).toEqual(
      expect.arrayContaining([named.save.id, blank.save.id]),
    );
    play.games.close();
  });

  it('restores state, bumps the session version, and rejects bad ids', async () => {
    const play = new PlayService(new GameService());
    const created = await startSpyTable(play, 23);
    const before = heroOf(play, created.game.id, created.token);
    const inventoryBefore = before.hero.inventory.map((i) => `${i.item.name}:${i.quantity}`).sort();
    const summaryBefore = before.state.game.campaignSummary;
    const storyIdsBefore = before.state.story.map((b) => b.id);
    const versionAtSave = before.state.session.version;
    const turnAtSave = before.state.game.turnRound;

    const saved = play.createSave(created.game.id, created.token, 'Before the vault heist');

    const damaged = play.games.proposeActions(created.game.sessionId, {
      expectedVersion: versionAtSave,
      proposedBy: 'test',
      reason: 'A guard lands a hit',
      actions: [{ type: 'damage', actorId: before.hero.id, amount: 4, damageType: 'ballistic' }],
    });
    expect(damaged.ok).toBe(true);
    const mid = heroOf(play, created.game.id, created.token);
    expect(mid.hp).toBe(before.hp - 4);
    expect(mid.state.session.version).toBe(versionAtSave + 1);

    play.games.db
      .prepare('UPDATE games SET campaign_summary = ?, turn_round = ? WHERE id = ?')
      .run('The party was wiped in the vault.', turnAtSave + 3, created.game.id);

    const received: string[] = [];
    const off = play.hub.subscribe(created.game.id, (ev) => received.push(ev.type));
    const restored = play.restoreSave(created.game.id, created.token, saved.save.id);
    off();

    expect(received).toContain('state');
    expect(restored.version).toBe(versionAtSave + 2);
    const after = heroOf(play, created.game.id, created.token);
    expect(after.hp).toBe(before.hp);
    expect(after.state.session.version).toBe(versionAtSave + 2);
    expect(after.state.game.campaignSummary).toBe(summaryBefore);
    expect(after.state.game.turnRound).toBe(turnAtSave);
    expect(after.hero.inventory.map((i) => `${i.item.name}:${i.quantity}`).sort()).toEqual(
      inventoryBefore,
    );
    const afterStoryIds = after.state.story.map((b) => b.id);
    for (const id of storyIdsBefore) {
      expect(afterStoryIds).toContain(id);
    }
    expect(after.state.story.at(-1)?.kind).toBe('system');
    expect(after.state.story.at(-1)?.text).toMatch(/Before the vault heist/);

    const events = play.games.getEventLog(created.game.worldId, {
      sessionId: created.game.sessionId,
      limit: 500,
    });
    expect(events.some((e) => e.type === 'restored_save')).toBe(true);
    expect(events.filter((e) => e.type === 'restored_save').at(-1)?.versionAfter).toBe(
      versionAtSave + 2,
    );

    expect(() => play.restoreSave(created.game.id, created.token, 'not-a-real-save')).toThrow(
      GameError,
    );
    try {
      play.restoreSave(created.game.id, created.token, 'not-a-real-save');
    } catch (err) {
      expect(err).toBeInstanceOf(GameError);
      expect((err as GameError).code).toBe('ENTITY_NOT_FOUND');
      expect((err as GameError).httpStatus).toBe(404);
    }

    play.games.close();
  });

  it('prunes auto checkpoints to the last five and keeps manual saves', async () => {
    const play = new PlayService(new GameService());
    const created = await startSpyTable(play, 24);
    const manual = play.createSave(created.game.id, created.token, 'Keep me');
    for (let i = 1; i <= AUTO_SAVE_LIMIT + 2; i++) {
      play.autoCheckpoint(created.game.id, 10 + i);
    }
    const listed = play.listSaves(created.game.id, created.token);
    const autos = listed.filter((s) => s.kind === 'auto');
    const manuals = listed.filter((s) => s.kind === 'manual');
    expect(autos).toHaveLength(AUTO_SAVE_LIMIT);
    expect(manuals.some((s) => s.id === manual.save.id)).toBe(true);
    expect(autos.map((s) => s.name)).toEqual(
      expect.arrayContaining([
        `Autosave - turn ${10 + AUTO_SAVE_LIMIT + 2}`,
        `Autosave - turn ${10 + AUTO_SAVE_LIMIT + 1}`,
        `Autosave - turn ${10 + AUTO_SAVE_LIMIT}`,
      ]),
    );
    expect(autos.some((s) => s.name === 'Autosave - turn 11')).toBe(false);
    play.games.close();
  });

  it('lets only the host restore a save through the HTTP API', async () => {
    const games = new GameService();
    const play = new PlayService(games);
    const app = await createApp({ service: games, play });
    const created = await startSpyTable(play, 25);
    const saved = play.createSave(created.game.id, created.token, 'Via HTTP');
    const guest = play.joinGame(created.inviteCode, 'Sam');

    const listed = await app.inject({
      method: 'GET',
      url: `/api/play/games/${created.game.id}/saves`,
      headers: { 'x-player-token': created.token },
    });
    expect(listed.statusCode).toBe(200);
    expect((listed.json() as { saves: Array<{ name: string }> }).saves.some((s) => s.name === 'Via HTTP')).toBe(
      true,
    );

    const made = await app.inject({
      method: 'POST',
      url: `/api/play/games/${created.game.id}/saves`,
      headers: { 'x-player-token': created.token },
      payload: { name: 'Second look' },
    });
    expect(made.statusCode).toBe(201);

    const forbidden = await app.inject({
      method: 'POST',
      url: `/api/play/games/${created.game.id}/saves/${saved.save.id}/restore`,
      headers: { 'x-player-token': guest.token },
    });
    expect(forbidden.statusCode).toBe(403);

    const missing = await app.inject({
      method: 'POST',
      url: `/api/play/games/${created.game.id}/saves/not-a-real-save/restore`,
      headers: { 'x-player-token': created.token },
    });
    expect(missing.statusCode).toBe(404);

    const ok = await app.inject({
      method: 'POST',
      url: `/api/play/games/${created.game.id}/saves/${saved.save.id}/restore`,
      headers: { 'x-player-token': created.token },
    });
    expect(ok.statusCode).toBe(200);
    const body = ok.json() as { version: number };
    expect(body.version).toBeGreaterThan(saved.save.sessionVersion);

    const continued = await app.inject({
      method: 'POST',
      url: '/api/play/continue',
      payload: { campaigns: [{ gameId: created.game.id, token: created.token }] },
    });
    expect(continued.statusCode).toBe(200);
    const cont = continued.json() as { campaigns: Array<{ worldName: string; latestSave: { name: string } | null }> };
    expect(cont.campaigns).toHaveLength(1);
    expect(cont.campaigns[0].latestSave).toBeTruthy();

    await app.close();
    games.close();
  });
});
