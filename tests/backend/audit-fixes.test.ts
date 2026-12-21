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
