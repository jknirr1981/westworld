import { afterEach, describe, expect, it } from 'vitest';
import { GameService } from '../../src/backend/service.js';
import { clearCustomTemplates } from '../../src/backend/templates/index.js';

afterEach(() => {
  clearCustomTemplates();
});

async function spyWorld(service: GameService) {
  return service.generateWorld({
    concept: 'A Bond-style infiltration of a Monte Carlo arms auction.',
    templateId: 'spy',
    seed: 7,
  });
}

function heroAndVillain(result: Awaited<ReturnType<typeof spyWorld>>) {
  const hero = result.state.actors.find((a) => a.kind === 'pc')!;
  const villain = result.state.actors.find((a) => a.name === 'Viktor Kade')!;
  return { hero, villain, sessionId: result.session.id, version: result.session.version };
}

describe('action validation and application', () => {
  it('applies damage, spending, and conditions atomically and bumps the version', async () => {
    const service = new GameService();
    const generated = await spyWorld(service);
    const { hero, villain, sessionId, version } = heroAndVillain(generated);
    const before = villain.resources.hp.current;

    const result = service.proposeActions(sessionId, {
      expectedVersion: version,
      proposedBy: 'ai',
      reason: 'opening shot',
      actions: [
        { type: 'spend_resource', actorId: hero.id, resourceId: 'ammo', amount: 2 },
        { type: 'damage', actorId: villain.id, amount: 5, damageType: 'ballistic' },
        { type: 'apply_condition', actorId: villain.id, conditionId: 'wounded' },
      ],
    });

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.version).toBe(version + 1);
    const after = result.state.actors.find((a) => a.id === villain.id)!;
    expect(after.resources.hp.current).toBe(before - 5);
    expect(after.conditions.some((c) => c.conditionId === 'wounded')).toBe(true);
    const heroAfter = result.state.actors.find((a) => a.id === hero.id)!;
    expect(heroAfter.resources.ammo.current).toBe(hero.resources.ammo.current - 2);
    service.close();
  });

  it('rejects a stale expectedVersion with VERSION_CONFLICT and does not mutate', async () => {
    const service = new GameService();
    const generated = await spyWorld(service);
    const { villain, sessionId, version } = heroAndVillain(generated);
    const first = service.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [{ type: 'damage', actorId: villain.id, amount: 1, damageType: 'ballistic' }],
    });
    expect(first.ok).toBe(true);

    const stale = service.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [{ type: 'damage', actorId: villain.id, amount: 3, damageType: 'ballistic' }],
    });
    expect(stale.ok).toBe(false);
    if (stale.ok) return;
    expect(stale.error.code).toBe('VERSION_CONFLICT');
    const hp = service.getActor(villain.id).resources.hp.current;
    expect(hp).toBe(villain.resources.hp.current - 1);
    service.close();
  });

  it('rolls back the whole batch when a later action is invalid', async () => {
    const service = new GameService();
    const generated = await spyWorld(service);
    const { hero, villain, sessionId, version } = heroAndVillain(generated);
    const ammoBefore = hero.resources.ammo.current;
    const hpBefore = villain.resources.hp.current;

    const result = service.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [
        { type: 'spend_resource', actorId: hero.id, resourceId: 'ammo', amount: 1 },
        { type: 'damage', actorId: villain.id, amount: 4, damageType: 'ballistic' },
        { type: 'spend_resource', actorId: hero.id, resourceId: 'ammo', amount: 9999 },
      ],
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.error.code).toBe('RESOURCE_RANGE');
    expect(service.getSession(sessionId).version).toBe(version);
    expect(service.getActor(hero.id).resources.ammo.current).toBe(ammoBefore);
    expect(service.getActor(villain.id).resources.hp.current).toBe(hpBefore);
    service.close();
  });

  it('rejects unknown entities, damage types, conditions, and stats', async () => {
    const service = new GameService();
    const generated = await spyWorld(service);
    const { hero, sessionId, version } = heroAndVillain(generated);

    const unknownActor = service.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [{ type: 'damage', actorId: 'does-not-exist', amount: 1 }],
    });
    expect(unknownActor.ok).toBe(false);
    if (!unknownActor.ok) expect(unknownActor.error.code).toBe('ENTITY_NOT_FOUND');

    const badType = service.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [{ type: 'damage', actorId: hero.id, amount: 1, damageType: 'plasma' }],
    });
    expect(badType.ok).toBe(false);
    if (!badType.ok) expect(badType.error.code).toBe('UNKNOWN_DAMAGE_TYPE');

    const badCond = service.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [{ type: 'apply_condition', actorId: hero.id, conditionId: 'petrified' }],
    });
    expect(badCond.ok).toBe(false);
    if (!badCond.ok) expect(badCond.error.code).toBe('UNKNOWN_CONDITION');

    const badStat = service.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [{ type: 'set_stat', actorId: hero.id, statId: 'strength', value: 10 }],
    });
    expect(badStat.ok).toBe(false);
    if (!badStat.ok) expect(badStat.error.code).toBe('UNKNOWN_STAT');

    service.close();
  });

  it('rejects spending past a resource minimum and restoring past its max', async () => {
    const service = new GameService();
    const generated = await spyWorld(service);
    const { hero, sessionId, version } = heroAndVillain(generated);

    const overspend = service.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [{ type: 'spend_resource', actorId: hero.id, resourceId: 'favors', amount: 99 }],
    });
    expect(overspend.ok).toBe(false);
    if (!overspend.ok) expect(overspend.error.code).toBe('RESOURCE_RANGE');

    const overheal = service.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [{ type: 'restore_resource', actorId: hero.id, resourceId: 'nerve', amount: 50 }],
    });
    expect(overheal.ok).toBe(false);
    if (!overheal.ok) expect(overheal.error.code).toBe('RESOURCE_RANGE');
    service.close();
  });

  it('starts, advances, and ends an encounter; rejects a second start', async () => {
    const service = new GameService();
    const generated = await spyWorld(service);
    const { hero, villain, sessionId, version } = heroAndVillain(generated);

    const start = service.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [{ type: 'start_encounter', actorIds: [hero.id, villain.id], name: 'Ambush' }],
    });
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    expect(start.state.encounter?.status).toBe('active');
    expect(start.state.encounter?.turnOrder).toHaveLength(2);

    const again = service.proposeActions(sessionId, {
      expectedVersion: start.version,
      actions: [{ type: 'start_encounter', actorIds: [hero.id] }],
    });
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error.code).toBe('ENCOUNTER_STATE');

    const next = service.proposeActions(sessionId, {
      expectedVersion: start.version,
      actions: [{ type: 'next_turn' }, { type: 'next_turn' }],
    });
    expect(next.ok).toBe(true);
    if (!next.ok) return;
    expect(next.state.encounter?.round).toBeGreaterThanOrEqual(2);

    const end = service.proposeActions(sessionId, {
      expectedVersion: next.version,
      actions: [{ type: 'end_encounter' }],
    });
    expect(end.ok).toBe(true);
    if (!end.ok) return;
    expect(end.state.encounter?.status).toBe('ended');
    service.close();
  });

  it('kills and stabilizes, and spawn_npc adds an opponent', async () => {
    const service = new GameService();
    const generated = await spyWorld(service);
    const { villain, sessionId, version } = heroAndVillain(generated);

    const spawned = service.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [
        {
          type: 'spawn_npc',
          npc: { name: 'Bodyguard', concept: 'A silent extra with a submachine gun.' },
        },
      ],
    });
    expect(spawned.ok).toBe(true);
    if (!spawned.ok) return;
    expect(spawned.state.actors.some((a) => a.name === 'Bodyguard')).toBe(true);

    const killed = service.proposeActions(sessionId, {
      expectedVersion: spawned.version,
      actions: [{ type: 'kill', actorId: villain.id }],
    });
    expect(killed.ok).toBe(true);
    if (!killed.ok) return;
    expect(killed.state.actors.find((a) => a.id === villain.id)?.extras.isDead).toBe(true);

    const stable = service.proposeActions(sessionId, {
      expectedVersion: killed.version,
      actions: [{ type: 'stabilize', actorId: villain.id }],
    });
    expect(stable.ok).toBe(true);
    if (!stable.ok) return;
    expect(stable.state.actors.find((a) => a.id === villain.id)?.extras.isStable).toBe(true);
    service.close();
  });

  it('uses the SRD engine for fantasy damage, temp HP, and death', async () => {
    const service = new GameService();
    const generated = await service.generateWorld({
      concept: 'A goblin ambush on the old forest road.',
      templateId: 'fantasy',
      seed: 3,
    });
    const hero = generated.state.actors.find((a) => a.kind === 'pc')!;
    const goblin = generated.state.actors.find((a) => a.kind === 'npc')!;
    expect(generated.world.templateSnapshot.engineBridge).toBe('srd');

    const buff = service.proposeActions(generated.session.id, {
      expectedVersion: generated.session.version,
      actions: [{ type: 'set_resource', actorId: hero.id, resourceId: 'temporary_hp', current: 5 }],
    });
    expect(buff.ok).toBe(true);
    if (!buff.ok) return;

    const hit = service.proposeActions(generated.session.id, {
      expectedVersion: buff.version,
      actions: [{ type: 'damage', actorId: hero.id, amount: 3, damageType: 'slashing' }],
    });
    expect(hit.ok).toBe(true);
    if (!hit.ok) return;
    const after = hit.state.actors.find((a) => a.id === hero.id)!;
    expect(after.resources.temporary_hp.current).toBe(2);
    expect(after.resources.hp.current).toBe(hero.resources.hp.current);

    const slay = service.proposeActions(generated.session.id, {
      expectedVersion: hit.version,
      actions: [{ type: 'damage', actorId: goblin.id, amount: 200, damageType: 'slashing' }],
    });
    expect(slay.ok).toBe(true);
    if (!slay.ok) return;
    const dead = slay.state.actors.find((a) => a.id === goblin.id)!;
    expect(dead.extras.isDead).toBe(true);
    expect(dead.resources.hp.current).toBe(0);
    service.close();
  });
});
