import { afterEach, describe, expect, it } from 'vitest';
import { GameService } from '../../src/backend/service.js';
import { PlayService } from '../../src/backend/play/play-service.js';
import { MockLlmProvider } from '../../src/backend/ai/mock.js';
import { usageFromText, type LlmCompletion, type LlmPrompt, type LlmProvider } from '../../src/backend/ai/provider.js';
import { clearCustomTemplates } from '../../src/backend/templates/index.js';

afterEach(() => {
  clearCustomTemplates();
});

async function startTable(llm: LlmProvider = new MockLlmProvider()) {
  const games = new GameService({ llm });
  const play = new PlayService(games);
  const created = await play.createGame({
    templateId: 'spy',
    concept: 'A Bond-style infiltration of a Monte Carlo arms auction.',
    hostName: 'Jay',
    seed: 21,
  });
  const role = created.state.template.roles!.find((r) => r.id === 'operative')!;
  await play.createCharacter(created.game.id, created.token, {
    name: 'Agent Vale',
    roleId: 'operative',
    method: 'standard_array',
    stats: role.recommendedStats,
  });
  const started = await play.startGame(created.game.id, created.token);
  return { games, play, created, started };
}

describe('narrator loop', () => {
  it('opens a game with canned mock narration and a campaign summary', async () => {
    const { play, created, started } = await startTable();
    expect(started.narration.length).toBeGreaterThan(20);
    expect(started.retries).toBe(0);
    const state = play.getPlayState(created.game.id, created.token);
    expect(state.game.campaignSummary.length).toBeGreaterThan(0);
    expect(state.story.some((b) => b.kind === 'narration')).toBe(true);
    expect(state.usage.calls).toBeGreaterThan(0);
    play.games.close();
  });

  it('resolves a player attack through the backend (checks, spends, damage) with the mock narrator', async () => {
    const { play, created } = await startTable();
    const before = play.getPlayState(created.game.id, created.token);
    const villain = before.opponents[0]!;
    const hpBefore = villain.resources.hp.current;
    const ammoBefore = before.you.character!.resources.ammo.current;

    const result = await play.submitIntent(
      created.game.id,
      created.token,
      'I fire twice at the nearest enemy from the balcony.',
    );
    expect(result.autoResolved).toBe(true);
    expect(result.resolved?.narration.toLowerCase()).toMatch(/attack|fire|stagger|balcony|shot|blow/);
    const after = result.state;
    const villainAfter = after.opponents.find((o) => o.id === villain.id)!;
    expect(villainAfter.resources.hp.current).toBeLessThan(hpBefore);
    expect(after.you.character!.resources.ammo.current).toBeLessThan(ammoBefore);
    expect(after.rolls.length).toBeGreaterThan(0);
    expect(after.game.campaignSummary.length).toBeGreaterThan(0);
    play.games.close();
  });

  it('feeds a rejected proposal back to the narrator and retries with a valid one', async () => {
    let resolveCalls = 0;
    const inner = new MockLlmProvider();
    const scripted: LlmProvider = {
      name: 'scripted',
      model: 'scripted',
      async complete(prompt: LlmPrompt, options?: { expectJson?: boolean }): Promise<LlmCompletion> {
        const isOpening = /OPENING:\s*true/.test(prompt.user);
        const isTurn = prompt.user.includes('NARRATOR_TURN:') && !isOpening;
        if (isTurn) {
          resolveCalls += 1;
          if (resolveCalls === 1) {
            const parsed = {
              narration: 'A wild swing at numbers that do not exist.',
              actions: [
                {
                  type: 'spend_resource',
                  actorId: 'will-be-replaced',
                  resourceId: 'not_a_real_resource',
                  amount: 1,
                },
              ],
              summary: 'invalid spend',
            };
            const text = JSON.stringify(parsed);
            return { text, parsed, usage: usageFromText('scripted', prompt.system, prompt.user, text) };
          }
        }
        return inner.complete(prompt, options);
      },
      async completeJson(prompt: LlmPrompt) {
        return (await this.complete(prompt, { expectJson: true })).parsed;
      },
    };

    const { play, created } = await startTable(scripted);
    const result = await play.submitIntent(created.game.id, created.token, 'I sneak along the curtains.');
    expect(resolveCalls).toBeGreaterThanOrEqual(2);
    expect(result.resolved?.retries).toBeGreaterThanOrEqual(1);
    expect(result.resolved?.narration.length).toBeGreaterThan(10);
    // After retry the mock issues a valid check, which is logged.
    expect(result.state.game.campaignSummary.length).toBeGreaterThan(0);
    play.games.close();
  });
});
