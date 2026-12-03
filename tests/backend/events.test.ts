import { afterEach, describe, expect, it } from 'vitest';
import { GameService } from '../../src/backend/service.js';
import { clearCustomTemplates } from '../../src/backend/templates/index.js';

afterEach(() => {
  clearCustomTemplates();
});

describe('event log', () => {
  it('is append-only and records every applied change with who/what/why', async () => {
    const service = new GameService();
    const generated = await service.generateWorld({
      concept: 'A Bond-style infiltration of a Monte Carlo arms auction.',
      templateId: 'spy',
      seed: 5,
    });
    const hero = generated.state.actors.find((a) => a.kind === 'pc')!;
    const first = service.getEventLog(generated.world.id);
    expect(first.some((e) => e.type === 'world_generated')).toBe(true);
    const countAfterGen = first.length;

    const result = service.proposeActions(generated.session.id, {
      expectedVersion: generated.session.version,
      proposedBy: 'narrator-ai',
      reason: 'A silenced shot in the stairwell',
      actions: [
        { type: 'spend_resource', actorId: hero.id, resourceId: 'ammo', amount: 1 },
        { type: 'set_resource', actorId: hero.id, resourceId: 'heat', current: 2 },
      ],
    });
    expect(result.ok).toBe(true);

    const events = service.getEventLog(generated.world.id, { sessionId: generated.session.id });
    expect(events.length).toBeGreaterThan(countAfterGen);
    const applied = events.filter((e) => e.type === 'spend_resource' || e.type === 'set_resource');
    expect(applied).toHaveLength(2);
    for (const e of applied) {
      expect(e.proposedBy).toBe('narrator-ai');
      expect(e.reason).toBe('A silenced shot in the stairwell');
      expect(e.versionAfter).toBe(generated.session.version + 1);
      expect((e.payload as { summary: string }).summary.length).toBeGreaterThan(0);
    }
    expect(events.some((e) => e.type === 'actions_applied')).toBe(true);

    // Failed proposals must not append action events.
    const failed = service.proposeActions(generated.session.id, {
      expectedVersion: generated.session.version + 1,
      proposedBy: 'narrator-ai',
      reason: 'should not land',
      actions: [{ type: 'spend_resource', actorId: hero.id, resourceId: 'ammo', amount: 999 }],
    });
    expect(failed.ok).toBe(false);
    const afterFail = service.getEventLog(generated.world.id, { sessionId: generated.session.id });
    expect(afterFail).toHaveLength(events.length);
    expect(afterFail.some((e) => e.reason === 'should not land')).toBe(false);
    service.close();
  });

  it('supports pagination and world-wide queries', async () => {
    const service = new GameService();
    const generated = await service.generateWorld({
      concept: 'A WWII recon patrol along a hedgerow.',
      templateId: 'wwii',
      seed: 2,
    });
    const hero = generated.state.actors.find((a) => a.kind === 'pc')!;
    let version = generated.session.version;
    for (let i = 0; i < 3; i++) {
      const r = service.proposeActions(generated.session.id, {
        expectedVersion: version,
        actions: [{ type: 'spend_resource', actorId: hero.id, resourceId: 'ammo', amount: 1 }],
      });
      expect(r.ok).toBe(true);
      if (r.ok) version = r.version;
    }
    const page = service.getEventLog(generated.world.id, { limit: 2, offset: 0 });
    expect(page).toHaveLength(2);
    const rest = service.getEventLog(generated.world.id, { limit: 50, offset: 2 });
    expect(rest.length).toBeGreaterThan(0);
    expect(rest[0]!.id).not.toBe(page[0]!.id);
    service.close();
  });
});
