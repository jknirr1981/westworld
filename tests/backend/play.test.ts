import { afterEach, describe, expect, it } from 'vitest';
import { GameService } from '../../src/backend/service.js';
import { MAX_PLAYERS, PlayService } from '../../src/backend/play/play-service.js';
import { RealtimeHub } from '../../src/backend/play/realtime.js';
import { validateCharacterCreation } from '../../src/backend/play/character-creation.js';
import { getTemplate, clearCustomTemplates } from '../../src/backend/templates/index.js';
import { createApp } from '../../src/backend/api/app.js';
import { GameError } from '../../src/backend/types.js';

afterEach(() => {
  clearCustomTemplates();
});

describe('invite and join', () => {
  it('lets a host create a game and players join with the invite code', async () => {
    const play = new PlayService(new GameService());
    const created = await play.createGame({
      templateId: 'scifi',
      concept: 'A freelance freighter crew racing for a derelict seed-ship.',
      hostName: 'Ryn',
      seed: 3,
    });
    expect(created.inviteCode).toMatch(/^[A-Z2-9]{6}$/);
    expect(created.token).toBeTruthy();
    expect(created.state.party.length).toBe(0);

    const joined = play.joinGame(created.inviteCode, 'Nine');
    expect(joined.state.members).toHaveLength(2);
    expect(joined.state.members.some((m) => m.displayName === 'Nine')).toBe(true);

    const refreshed = play.getPlayState(created.game.id, created.token);
    expect(refreshed.members).toHaveLength(2);
    play.games.close();
  });

  it('rejects a bad code and rejects a seventh player', async () => {
    const play = new PlayService(new GameService());
    const created = await play.createGame({
      templateId: 'wwii',
      concept: 'A quiet patrol along the hedgerows at dusk.',
      hostName: 'Ana',
      seed: 4,
    });
    expect(() => play.joinGame('XXXXXX', 'Ghost')).toThrow(GameError);
    for (let i = 0; i < MAX_PLAYERS - 1; i++) {
      play.joinGame(created.inviteCode, `Soldier ${i + 2}`);
    }
    expect(() => play.joinGame(created.inviteCode, 'One too many')).toThrow(/full/i);
    play.games.close();
  });
});

describe('character creation validation', () => {
  it('accepts a standard-array operative and rejects over-budget point-buy and unknown roles', async () => {
    const spy = getTemplate('spy');
    const role = spy.roles!.find((r) => r.id === 'operative')!;
    const ok = validateCharacterCreation(spy, {
      name: 'Vale',
      roleId: 'operative',
      method: 'standard_array',
      stats: role.recommendedStats,
    });
    expect(ok.role.id).toBe('operative');

    expect(() =>
      validateCharacterCreation(spy, {
        name: 'Spendy',
        roleId: 'operative',
        method: 'point_buy',
        stats: { fitness: 16, agility: 16, intellect: 16, charm: 16, stealth: 16, marksmanship: 16 },
      }),
    ).toThrow(/budget/i);

    expect(() =>
      validateCharacterCreation(spy, {
        name: 'Vale',
        roleId: 'paladin',
        method: 'standard_array',
        stats: role.recommendedStats,
      }),
    ).toThrow(/role/i);

    const play = new PlayService(new GameService());
    const created = await play.createGame({
      templateId: 'spy',
      concept: 'A night in Monte Carlo.',
      hostName: 'Jay',
      seed: 8,
    });
    const made = play.createCharacter(created.game.id, created.token, {
      name: 'Vale',
      roleId: 'operative',
      method: 'standard_array',
      stats: role.recommendedStats,
      backstory: 'A quiet professional.',
    });
    expect(made.character.name).toBe('Vale');
    expect(made.character.inventory.length).toBeGreaterThan(0);
    expect(() =>
      play.createCharacter(created.game.id, created.token, {
        name: 'Vale 2',
        roleId: 'face',
        method: 'standard_array',
        stats: spy.roles!.find((r) => r.id === 'face')!.recommendedStats,
      }),
    ).toThrow(/already have a character/i);
    play.games.close();
  });
});

describe('realtime broadcast', () => {
  it('delivers state events to subscribers and not after unsubscribe', async () => {
    const hub = new RealtimeHub();
    const play = new PlayService(new GameService(), hub);
    const created = await play.createGame({
      templateId: 'spy',
      concept: 'A night in Monte Carlo.',
      hostName: 'Jay',
      seed: 9,
    });
    const received: string[] = [];
    const off = hub.subscribe(created.game.id, (ev) => received.push(ev.type));
    expect(hub.subscriberCount(created.game.id)).toBe(1);
    play.joinGame(created.inviteCode, 'Sam');
    expect(received).toContain('state');
    const count = received.length;
    off();
    expect(hub.subscriberCount(created.game.id)).toBe(0);
    play.joinGame(created.inviteCode, 'Kim');
    expect(received).toHaveLength(count);
    play.games.close();
  });
});

describe('play HTTP API + reconnect', () => {
  it('creates, joins, and reloads state with the player token', async () => {
    const games = new GameService();
    const play = new PlayService(games);
    const app = await createApp({ service: games, play });
    const created = await app.inject({
      method: 'POST',
      url: '/api/play/games',
      payload: {
        templateId: 'fantasy',
        concept: 'A goblin ambush on the old forest road.',
        hostName: 'Aldric',
        seed: 2,
      },
    });
    expect(created.statusCode).toBe(201);
    const body = created.json() as { token: string; game: { id: string; inviteCode: string } };

    const joined = await app.inject({
      method: 'POST',
      url: '/api/play/games/join',
      payload: { inviteCode: body.game.inviteCode, displayName: 'Nyx' },
    });
    expect(joined.statusCode).toBe(201);

    const reloaded = await app.inject({
      method: 'GET',
      url: `/api/play/games/${body.game.id}`,
      headers: { 'x-player-token': body.token },
    });
    expect(reloaded.statusCode).toBe(200);
    const state = reloaded.json() as { members: unknown[] };
    expect(state.members).toHaveLength(2);
    await app.close();
    games.close();
  });
});
