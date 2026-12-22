import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/backend/api/app.js';
import { GameService } from '../../src/backend/service.js';
import { PlayService } from '../../src/backend/play/play-service.js';
import { MockLlmProvider } from '../../src/backend/ai/mock.js';
import type { LlmCompletion, LlmPrompt, LlmProvider } from '../../src/backend/ai/provider.js';
import * as playStore from '../../src/backend/db/play-store.js';

function makeSlowFlakyLlm(opts: { delayMs?: number; failTimes?: number } = {}) {
  const base = new MockLlmProvider();
  let calls = 0;
  let remainingFailures = opts.failTimes ?? 0;
  const llm: LlmProvider = {
    name: 'test-flaky',
    model: 'test-v1',
    async completeJson(prompt: LlmPrompt) {
      return base.completeJson(prompt);
    },
    async complete(prompt: LlmPrompt, options?: { expectJson?: boolean }): Promise<LlmCompletion> {
      calls += 1;
      if (opts.delayMs) {
        await new Promise((r) => setTimeout(r, opts.delayMs));
      }
      if (remainingFailures > 0) {
        remainingFailures -= 1;
        throw new Error('Simulated upstream LLM outage');
      }
      return base.complete!(prompt, options);
    },
  };
  return { llm, getCalls: () => calls, setFailures: (n: number) => { remainingFailures = n; } };
}

describe('Security & audit regression tests', () => {
  it('locks down raw /api/* engine routes without ADMIN_API_KEY and sets security headers', async () => {
    const service = new GameService({ llm: new MockLlmProvider() });
    const play = new PlayService(service);
    const app = await createApp({ service, play });

    // Create a real game through /api/play/games so there is a world/session in the DB
    const created = await app.inject({
      method: 'POST',
      url: '/api/play/games',
      payload: { templateId: 'fantasy', concept: 'Vault heist', hostName: 'Host', seed: 1 },
    });
    expect(created.statusCode).toBe(201);
    const { game, token } = created.json() as { game: { id: string; worldId: string; sessionId: string }; token: string };

    // Security headers present; wildcard CORS absent by default
    expect(created.headers['x-content-type-options']).toBe('nosniff');
    expect(created.headers['x-frame-options']).toBe('DENY');
    expect(created.headers['content-security-policy']).toContain("script-src 'self'");
    expect(created.headers['access-control-allow-origin']).toBeUndefined();

    // Public read-only metadata routes remain accessible
    for (const url of ['/api/health', '/api/templates', '/api/srd/attribution', '/api/characters/options']) {
      const res = await app.inject({ method: 'GET', url });
      expect(res.statusCode).toBe(200);
    }

    // Raw engine routes MUST reject unauthenticated AND player-token requests with 401
    const protectedCalls: Array<{ method: 'GET' | 'POST'; url: string; payload?: unknown }> = [
      { method: 'GET', url: '/api/worlds' },
      { method: 'GET', url: `/api/worlds/${game.worldId}` },
      { method: 'POST', url: `/api/worlds/${game.worldId}/npcs`, payload: { name: '<img src=x onerror=alert(1)>' } },
      { method: 'POST', url: `/api/worlds/${game.worldId}/characters`, payload: { name: 'Attacker' } },
      { method: 'GET', url: `/api/sessions/${game.sessionId}/state` },
      { method: 'POST', url: `/api/sessions/${game.sessionId}/actions`, payload: { expectedVersion: 0, actions: [] } },
      { method: 'POST', url: '/api/players', payload: { displayName: 'Anon' } },
      { method: 'POST', url: '/api/templates', payload: { id: 'evil', name: 'Evil' } },
    ];
    for (const call of protectedCalls) {
      const res = await app.inject({
        method: call.method,
        url: call.url,
        headers: { 'x-player-token': token },
        payload: call.payload,
      });
      expect(res.statusCode).toBe(401);
    }

    await app.close();
    service.close();
  });

  it('enforces x-admin-key on engine routes when adminApiKey is configured', async () => {
    const service = new GameService({ llm: new MockLlmProvider() });
    const app = await createApp({ service, adminApiKey: 'super-secret-key' });

    const missing = await app.inject({ method: 'GET', url: '/api/worlds' });
    expect(missing.statusCode).toBe(401);

    const wrong = await app.inject({
      method: 'GET',
      url: '/api/worlds',
      headers: { 'x-admin-key': 'wrong-key' },
    });
    expect(wrong.statusCode).toBe(401);

    const ok = await app.inject({
      method: 'GET',
      url: '/api/worlds',
      headers: { 'x-admin-key': 'super-secret-key' },
    });
    expect(ok.statusCode).toBe(200);

    await app.close();
    service.close();
  });

  it('prevents double-resolved turns on concurrent resolve / submit / restore calls', async () => {
    const slow = makeSlowFlakyLlm({ delayMs: 60 });
    const service = new GameService({ llm: slow.llm });
    const play = new PlayService(service);
    const app = await createApp({ service, play });

    const created = await play.createGame({
      templateId: 'fantasy',
      concept: 'Dungeon crawl',
      hostName: 'Host',
      seed: 42,
    });
    const joined = play.joinGame(created.inviteCode, 'Guest');
    play.createCharacter(created.game.id, created.token, {
      name: 'Aria',
      roleId: 'fighter',
      method: 'standard_array',
      stats: { strength: 15, dexterity: 13, constitution: 14, intelligence: 8, wisdom: 10, charisma: 12 },
    });
    play.createCharacter(created.game.id, joined.token, {
      name: 'Bram',
      roleId: 'rogue',
      method: 'standard_array',
      stats: { strength: 8, dexterity: 15, constitution: 12, intelligence: 13, wisdom: 10, charisma: 14 },
    });
    await play.startGame(created.game.id, created.token);
    const saveRes = play.createSave(created.game.id, created.token, 'Before race');

    // Host submits intent (1 of 2 ready, does not auto-resolve)
    await play.submitIntent(created.game.id, created.token, 'I inspect the locked chest.');
    const callsBefore = slow.getCalls();

    // Fire two concurrent resolveTurn requests AND a concurrent restoreSave + submitIntent
    const [r1, r2, rSave, rIntent] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/play/games/${created.game.id}/resolve`,
        headers: { 'x-player-token': created.token },
        payload: {},
      }),
      app.inject({
        method: 'POST',
        url: `/api/play/games/${created.game.id}/resolve`,
        headers: { 'x-player-token': created.token },
        payload: {},
      }),
      app.inject({
        method: 'POST',
        url: `/api/play/games/${created.game.id}/saves/${saveRes.save.id}/restore`,
        headers: { 'x-player-token': created.token },
        payload: {},
      }),
      app.inject({
        method: 'POST',
        url: `/api/play/games/${created.game.id}/intent`,
        headers: { 'x-player-token': joined.token },
        payload: { text: 'I pick the lock.' },
      }),
    ]);

    const statuses = [r1.statusCode, r2.statusCode].sort();
    expect(statuses).toEqual([200, 409]);
    expect(rSave.statusCode).toBe(409);
    expect(rIntent.statusCode).toBe(409);

    // LLM called exactly once for the turn; turnRound incremented from 1 -> 2 (never 3)
    expect(slow.getCalls() - callsBefore).toBe(1);
    const state = play.getPlayState(created.game.id, created.token);
    expect(state.game.turnRound).toBe(2);

    await app.close();
    service.close();
  });

  it('recovers cleanly when opening LLM call or turn LLM call fails (never bricks game)', async () => {
    const flaky = makeSlowFlakyLlm({ failTimes: 0 });
    const service = new GameService({ llm: flaky.llm });
    const play = new PlayService(service);

    const created = await play.createGame({
      templateId: 'fantasy',
      concept: 'Skyship heist',
      hostName: 'Host',
      seed: 7,
    });
    play.createCharacter(created.game.id, created.token, {
      name: 'Kael',
      roleId: 'fighter',
      method: 'standard_array',
      stats: { strength: 15, dexterity: 13, constitution: 14, intelligence: 8, wisdom: 10, charisma: 12 },
    });

    // Fail the opening narrator LLM call
    flaky.setFailures(1);
    await expect(play.startGame(created.game.id, created.token)).rejects.toThrow('Simulated upstream LLM outage');

    // Game MUST still be in lobby (round 0) and retryable
    const afterFail = play.getPlayState(created.game.id, created.token);
    expect(afterFail.game.status).toBe('lobby');
    expect(afterFail.game.turnRound).toBe(0);

    // Retry succeeds cleanly
    const started = await play.startGame(created.game.id, created.token);
    expect(started.state.game.status).toBe('playing');
    expect(started.state.game.turnRound).toBe(1);

    // Now test turn resolution failure recovery: submit intent, fail LLM, then retry
    flaky.setFailures(1);
    await expect(
      play.submitIntent(created.game.id, created.token, 'I leap onto the rigging.'),
    ).rejects.toThrow('Simulated upstream LLM outage');

    const midState = play.getPlayState(created.game.id, created.token);
    expect(midState.game.turnRound).toBe(1);
    expect(midState.members[0]?.submitted).toBe(true);

    // Retry resolveTurn succeeds and advances round to 2
    const retried = await play.resolveTurn(created.game.id, created.token);
    expect(retried.state.game.turnRound).toBe(2);

    service.close();
  });

  it('returns the LATEST 200 story beats and LATEST 100 dice rolls instead of freezing', async () => {
    const service = new GameService({ llm: new MockLlmProvider() });
    const play = new PlayService(service);

    const created = await play.createGame({
      templateId: 'fantasy',
      concept: 'Endless chronicle',
      hostName: 'Host',
      seed: 11,
    });

    for (let i = 1; i <= 230; i++) {
      playStore.insertStoryBeat(service.db, {
        gameId: created.game.id,
        sessionId: created.game.sessionId,
        kind: 'narration',
        speaker: 'Narrator',
        text: `Beat #${i}`,
      });
    }
    for (let i = 1; i <= 130; i++) {
      playStore.insertRoll(service.db, {
        gameId: created.game.id,
        sessionId: created.game.sessionId,
        notation: '1d20',
        result: { total: (i % 20) + 1 },
        summary: `Roll #${i}`,
      });
    }

    const state = play.getPlayState(created.game.id, created.token);
    expect(state.story).toHaveLength(200);
    expect(state.story[0]?.text).toBe('Beat #31');
    expect(state.story.at(-1)?.text).toBe('Beat #230');

    expect(state.rolls).toHaveLength(100);
    expect(state.rolls[0]?.summary).toBe('Roll #31');
    expect(state.rolls.at(-1)?.summary).toBe('Roll #130');

    service.close();
  });

  it('handles malformed JSON, missing fields, non-integer stats, and cross-game save restore cleanly', async () => {
    const service = new GameService({ llm: new MockLlmProvider() });
    const play = new PlayService(service);
    const app = await createApp({ service, play });

    // Malformed JSON -> 400 VALIDATION_FAILED (not 500)
    const badJson = await app.inject({
      method: 'POST',
      url: '/api/play/games',
      headers: { 'content-type': 'application/json' },
      payload: '{bad json',
    });
    expect(badJson.statusCode).toBe(400);

    // Empty body on createGame & joinGame -> 400 (not 500)
    const emptyCreate = await app.inject({ method: 'POST', url: '/api/play/games', payload: {} });
    expect(emptyCreate.statusCode).toBe(400);
    const emptyJoin = await app.inject({ method: 'POST', url: '/api/play/games/join', payload: {} });
    expect(emptyJoin.statusCode).toBe(400);

    const g1 = await play.createGame({ templateId: 'fantasy', concept: 'Game 1', hostName: 'H1', seed: 1 });
    const g2 = await play.createGame({ templateId: 'fantasy', concept: 'Game 2', hostName: 'H2', seed: 2 });

    // Non-integer stat rejected with 400
    const floatStat = await app.inject({
      method: 'POST',
      url: `/api/play/games/${g1.game.id}/character`,
      headers: { 'x-player-token': g1.token },
      payload: {
        name: 'Frac',
        roleId: 'fighter',
        method: 'point_buy',
        stats: { strength: 10.5, dexterity: 10, constitution: 10, intelligence: 10, wisdom: 10, charisma: 10 },
      },
    });
    expect(floatStat.statusCode).toBe(400);

    // Cross-game save restore rejected with 404
    const s2 = play.createSave(g2.game.id, g2.token, 'G2 save');
    const crossRestore = await app.inject({
      method: 'POST',
      url: `/api/play/games/${g1.game.id}/saves/${s2.save.id}/restore`,
      headers: { 'x-player-token': g1.token },
      payload: {},
    });
    expect(crossRestore.statusCode).toBe(404);

    await app.close();
    service.close();
  });

  it('escapes conditions, inventory item names, and preserves live inputs across SSE in public/app.js', () => {
    const appJs = fs.readFileSync(path.resolve(process.cwd(), 'public/app.js'), 'utf8');
    const charsJs = fs.readFileSync(path.resolve(process.cwd(), 'public/characters.js'), 'utf8');

    // No raw unescaped conditionId or item.name interpolations
    expect(appJs).not.toContain('.map((c) => c.conditionId)');
    expect(appJs).not.toContain('${i.item.name}');
    expect(appJs).toContain('.map((c) => escapeHtml(c.conditionId))');
    expect(appJs).toContain('${escapeHtml(i.item.name)}');

    // No inline event handlers in either frontend file
    expect(appJs).not.toMatch(/\bon(click|error|load|mouseover)=/i);
    expect(charsJs).not.toMatch(/\bon(click|error|load|mouseover)=/i);

    // SSE live input preservation hooks are wired
    expect(appJs).toContain('function syncLiveInputs()');
    expect(appJs).toContain('function captureFocusState()');
    expect(appJs).toContain('function restoreFocusState(');
    expect(appJs).toContain('textarea[name="intent"]');
    expect(appJs).toContain("addEventListener('input'");
  });
});

import { createSeededRng } from '../../src/dice/rng.js';
import { createCreature } from '../../src/creatures/creature.js';
import { createEncounter, startEncounter, attack as combatAttack } from '../../src/combat/combat.js';
import { doubleDice, spellDamageNotation } from '../../src/characters/builder.js';
import { spellById } from '../../src/characters/data/spells.js';
import * as charStore from '../../src/backend/db/character-store.js';

describe('Pass-3 audit loopholes & P1/P2 regression tests', () => {
  it('blocks joinGame, rollAbilityScores, sheetRoll, and levelUpCharacter with 409 while a turn is resolving', async () => {
    const slow = makeSlowFlakyLlm({ delayMs: 80 });
    const service = new GameService({ llm: slow.llm });
    const play = new PlayService(service);
    const app = await createApp({ service, play });

    const created = await play.createGame({
      templateId: 'fantasy',
      concept: 'Clockwork tower',
      hostName: 'Host',
      seed: 19,
    });
    const guest = play.joinGame(created.inviteCode, 'Guest');
    const hostChar = play.createSheetCharacter(created.game.id, created.token, {
      name: 'Vex',
      raceId: 'human',
      classId: 'fighter',
      backgroundId: 'acolyte',
      abilityMethod: 'standard_array',
      baseAbilities: { str: 15, dex: 13, con: 14, int: 8, wis: 10, cha: 12 },
      classSkills: ['perception', 'survival'],
      fightingStyle: 'defense',
    });
    await play.startGame(created.game.id, created.token);
    // Give guest a character so host submitting doesn't auto-resolve immediately
    const guest2 = play.joinGame(created.inviteCode, 'Scout');
    play.createCharacter(created.game.id, guest2.token, {
      name: 'Pip',
      roleId: 'rogue',
      method: 'standard_array',
      stats: { strength: 8, dexterity: 15, constitution: 12, intelligence: 13, wisdom: 10, charisma: 14 },
    });
    await play.submitIntent(created.game.id, created.token, 'I raise my shield.');

    const [resolveRes, joinRes, rollAbilRes, sheetRollRes, levelUpRes] = await Promise.all([
      app.inject({
        method: 'POST',
        url: `/api/play/games/${created.game.id}/resolve`,
        headers: { 'x-player-token': created.token },
        payload: {},
      }),
      app.inject({
        method: 'POST',
        url: '/api/play/games/join',
        payload: { inviteCode: created.inviteCode, displayName: 'Latecomer' },
      }),
      app.inject({
        method: 'POST',
        url: `/api/play/games/${created.game.id}/ability-rolls`,
        headers: { 'x-player-token': guest.token },
        payload: {},
      }),
      app.inject({
        method: 'POST',
        url: `/api/play/games/${created.game.id}/characters/${hostChar.character.id}/roll`,
        headers: { 'x-player-token': created.token },
        payload: { kind: 'initiative' },
      }),
      app.inject({
        method: 'POST',
        url: `/api/play/games/${created.game.id}/characters/${hostChar.character.id}/level-up`,
        headers: { 'x-player-token': created.token },
        payload: { hpMethod: 'average' },
      }),
    ]);

    expect(resolveRes.statusCode).toBe(200);
    expect(joinRes.statusCode).toBe(409);
    expect(rollAbilRes.statusCode).toBe(409);
    expect(sheetRollRes.statusCode).toBe(409);
    expect(levelUpRes.statusCode).toBe(409);

    await app.close();
    service.close();
  });

  it('handles OPTIONS CORS preflights with 204 when CORS_ORIGIN is configured', async () => {
    const service = new GameService({ llm: new MockLlmProvider() });
    const app = await createApp({ service, corsOrigin: 'https://play.example.com' });

    const preflight = await app.inject({
      method: 'OPTIONS',
      url: '/api/play/games',
      headers: { origin: 'https://play.example.com' },
    });
    expect(preflight.statusCode).toBe(204);
    expect(preflight.headers['access-control-allow-origin']).toBe('https://play.example.com');
    expect(preflight.headers['access-control-allow-methods']).toContain('OPTIONS');
    expect(preflight.headers['access-control-allow-headers']).toContain('x-player-token');
    expect(preflight.headers['access-control-allow-headers']).toContain('x-admin-key');
    expect(preflight.headers['access-control-max-age']).toBe('86400');

    await app.close();
    service.close();
  });

  it('returns 400 VALIDATION_FAILED (never 500) on null/array JSON bodies across admin and play routes', async () => {
    const service = new GameService({ llm: new MockLlmProvider() });
    const adminKey = 'admin-secret';
    const app = await createApp({ service, adminApiKey: adminKey });

    for (const rawBody of ['null', '[1,2,3]', '"hello"']) {
      const adminRes = await app.inject({
        method: 'POST',
        url: '/api/players',
        headers: { 'content-type': 'application/json', 'x-admin-key': adminKey },
        payload: rawBody,
      });
      expect(adminRes.statusCode).toBe(400);

      const playRes = await app.inject({
        method: 'POST',
        url: '/api/play/games',
        headers: { 'content-type': 'application/json' },
        payload: rawBody,
      });
      expect(playRes.statusCode).toBe(400);
    }

    await app.close();
    service.close();
  });

  it('rejects unbounded roll_dice and fast-forwards seeded RNG in O(1)', () => {
    const service = new GameService({ llm: new MockLlmProvider() });
    const world = service.createWorld({ name: 'DiceTest', concept: 'Dice', templateId: 'fantasy', seed: 123 });

    for (const bad of ['999999d20', '0d6', '1d0', '1d99999', '1d6+99999']) {
      const res = service.proposeActions(world.session.id, {
        expectedVersion: world.session.version,
        actions: [{ type: 'roll_dice', notation: bad }],
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('VALIDATION_FAILED');
    }

    // O(1) fast-forward matches sequential calls bit-for-bit
    const seq = createSeededRng(12345);
    for (let i = 0; i < 50_000; i++) seq();
    const fast = createSeededRng(12345, 50_000);
    for (let i = 0; i < 10; i++) {
      expect(fast()).toBe(seq());
    }

    // Huge skip completes instantaneously
    const t0 = performance.now();
    const huge = createSeededRng(12345, 50_000_000);
    expect(huge()).toBeGreaterThanOrEqual(0);
    expect(performance.now() - t0).toBeLessThan(50);

    service.close();
  });

  it('rejects float HP/resources/stats and dead-actor attacks in the action engine', () => {
    const service = new GameService({ llm: new MockLlmProvider() });
    const world = service.createWorld({ name: 'IntTest', concept: 'Int', templateId: 'fantasy', seed: 5 });
    const pc = service.createActor({ worldId: world.world.id, kind: 'pc', name: 'Hero' });

    const floatCases = [
      { type: 'damage', actorId: pc.id, amount: 1.5 },
      { type: 'heal', actorId: pc.id, amount: 0.5 },
      { type: 'set_resource', actorId: pc.id, resourceId: 'hp', current: 5.5 },
      { type: 'set_stat', actorId: pc.id, statId: 'strength', value: 12.5 },
    ];
    for (const action of floatCases) {
      const res = service.proposeActions(world.session.id, {
        expectedVersion: world.session.version,
        actions: [action as never],
      });
      expect(res.ok).toBe(false);
      if (!res.ok) expect(res.error.code).toBe('VALIDATION_FAILED');
    }

    service.close();
  });

  it('cleans up orphaned ability_roll_sets when restoring an earlier save', async () => {
    const service = new GameService({ llm: new MockLlmProvider() });
    const play = new PlayService(service);

    const created = await play.createGame({
      templateId: 'fantasy',
      concept: 'Time loop',
      hostName: 'Host',
      seed: 33,
    });
    const saveBefore = play.createSave(created.game.id, created.token, 'Empty lobby');

    const rolled = play.rollAbilityScores(created.game.id, created.token);
    const vals = rolled.rollSet.values;
    const made = play.createSheetCharacter(created.game.id, created.token, {
      name: 'Chrono',
      raceId: 'human',
      classId: 'fighter',
      backgroundId: 'acolyte',
      abilityMethod: 'roll',
      rollSetId: rolled.rollSet.id,
      baseAbilities: { str: vals[0]!, dex: vals[1]!, con: vals[2]!, int: vals[3]!, wis: vals[4]!, cha: vals[5]! },
      classSkills: ['perception', 'survival'],
      fightingStyle: 'defense',
    });
    expect(charStore.getRollSet(service.db, rolled.rollSet.id)?.usedByActorId).toBe(made.character.id);

    play.restoreSave(created.game.id, created.token, saveBefore.save.id);

    // Post-save roll set is removed and no orphaned used_by_actor_id references remain
    const orphans = service.db
      .prepare('SELECT COUNT(*) AS n FROM ability_roll_sets WHERE world_id = ? AND used_by_actor_id IS NOT NULL')
      .get(created.game.worldId) as { n: number };
    expect(orphans.n).toBe(0);
    expect(charStore.getRollSet(service.db, rolled.rollSet.id)).toBeUndefined();

    service.close();
  });

  it('applies SRD 5.1 fixes: Eldritch Blast scaling, flat 1d1 crit, prone ranged disadvantage, unconscious melee auto-crit & massive damage at 0 HP', () => {
    // 1. Eldritch Blast scales at levels 5, 11, 17
    const eb = spellById('eldritch_blast')!;
    expect(spellDamageNotation(eb, 1, 3)).toBe('1d10');
    expect(spellDamageNotation(eb, 5, 3)).toBe('2d10');
    expect(spellDamageNotation(eb, 11, 3)).toBe('3d10');
    expect(spellDamageNotation(eb, 17, 3)).toBe('4d10');

    // 2. Unarmed 1d1 flat damage is not doubled on crit; real dice are
    expect(doubleDice('1d1+3')).toBe('1d1+3');
    expect(doubleDice('1d8+3')).toBe('2d8+3');

    // 3. Ranged attack against prone target has disadvantage
    const archer = createCreature({
      id: 'archer',
      name: 'Archer',
      maxHp: 20,
      weapons: [{ name: 'Longbow', ability: 'dexterity', proficient: true, damageDice: '1d8', damageType: 'piercing', ranged: true }],
    });
    const proneTarget = createCreature({ id: 'gob', name: 'Goblin', maxHp: 10, conditions: ['prone'] });
    let enc = startEncounter(createEncounter('e1', [archer, proneTarget]), createSeededRng(1));
    const rangedRes = combatAttack(enc, 'archer', 'gob', 0, createSeededRng(2));
    expect(rangedRes.attackRoll.mode).toBe('disadvantage');

    // 4. Melee hit against unconscious target at 0 HP is auto-crit, and massive damage (>= maxHp) kills instantly
    const brute = createCreature({
      id: 'brute',
      name: 'Brute',
      maxHp: 30,
      abilities: { strength: 20, dexterity: 10, constitution: 14, intelligence: 8, wisdom: 10, charisma: 8 },
      weapons: [{ name: 'Greataxe', ability: 'strength', proficient: true, damageDice: '1d12', damageType: 'slashing' }],
    });
    const dyingTarget = createCreature({
      id: 'dying',
      name: 'Dying',
      maxHp: 6,
      currentHp: 0,
      armorClass: 5,
      conditions: ['unconscious', 'incapacitated', 'prone'],
    });
    let enc2 = startEncounter(createEncounter('e2', [brute, dyingTarget]), createSeededRng(1));
    // Fixed rng returning 0.5 -> d20 rolls 11 (hits AC 5, not nat 20) and d12 rolls 7 (+5 = 12 >= maxHp 6)
    const fixedRng = () => 0.5;
    const meleeRes = combatAttack(enc2, 'brute', 'dying', 0, fixedRng);
    expect(meleeRes.hit).toBe(true);
    expect(meleeRes.critical).toBe(true);
    expect(meleeRes.encounter.creatures['dying']?.isDead).toBe(true);
  });

  it('keeps personal paths out of README.md and wires quick-create SSE + character sheet UI fixes', () => {
    const readme = fs.readFileSync(path.resolve(process.cwd(), 'README.md'), 'utf8');
    expect(readme).not.toMatch(/Tikit/i);

    const appJs = fs.readFileSync(path.resolve(process.cwd(), 'public/app.js'), 'utf8');
    expect(appJs).toContain("document.querySelectorAll('#char-form [data-stat]')");
    expect(appJs).toContain("inp.addEventListener('input', syncStat)");

    const charsJs = fs.readFileSync(path.resolve(process.cwd(), 'public/characters.js'), 'utf8');
    expect(charsJs).not.toContain('toggleIn(lu.spells, el.value, 99)');
    expect(charsJs).toContain('toggleIn(lu.spells, el.value, maxNewSpells)');
    expect(charsJs).toContain('c.racialSkillChoices.includes(x)');
    expect(charsJs).toContain('id="creator-problem"');
  });
});
