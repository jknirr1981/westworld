import { afterEach, describe, expect, it } from 'vitest';
import { GameService } from '../../src/backend/service.js';
import { clearCustomTemplates } from '../../src/backend/templates/index.js';
import { parseGeneratedWorld } from '../../src/backend/schema/worldgen.js';
import { getTemplate } from '../../src/backend/templates/index.js';

afterEach(() => {
  clearCustomTemplates();
});

describe('full mock-AI flow', () => {
  it('goes from concept to world to combat to item use to snapshot (spy)', async () => {
    const service = new GameService();
    const concept = 'A James Bond-style infiltration of a Monte Carlo arms auction run by Viktor Kade.';
    const prompt = service.buildWorldGenPrompt(concept, 'spy');
    expect(prompt.user).toContain('TEMPLATE_ID: spy');
    expect(prompt.user).toContain(concept);

    const generated = await service.generateWorld({ concept, templateId: 'spy', seed: 42 });
    expect(generated.world.templateId).toBe('spy');
    expect(generated.world.concept).toBe(concept);
    expect(generated.state.actors.filter((a) => a.kind === 'pc').length).toBeGreaterThanOrEqual(1);
    expect(generated.state.actors.filter((a) => a.kind === 'npc').length).toBeGreaterThanOrEqual(1);
    const hero = generated.state.actors.find((a) => a.kind === 'pc')!;
    const villain = generated.state.actors.find((a) => a.name.includes('Kade'))!;
    expect(hero.resources.hp.current).toBeGreaterThan(0);
    expect(hero.inventory.length).toBeGreaterThan(0);

    let version = generated.session.version;
    const start = service.proposeActions(generated.session.id, {
      expectedVersion: version,
      proposedBy: 'narrator',
      reason: 'Casino balcony ambush',
      actions: [{ type: 'start_encounter', actorIds: [hero.id, villain.id], name: 'Ambush' }],
    });
    expect(start.ok).toBe(true);
    if (!start.ok) return;
    version = start.version;

    const volley = service.proposeActions(generated.session.id, {
      expectedVersion: version,
      proposedBy: 'narrator',
      reason: 'Hero fires',
      actions: [
        { type: 'spend_resource', actorId: hero.id, resourceId: 'ammo', amount: 2 },
        { type: 'damage', actorId: villain.id, amount: 7, damageType: 'ballistic', source: 'Walther PPK' },
      ],
    });
    expect(volley.ok).toBe(true);
    if (!volley.ok) return;
    expect(volley.state.actors.find((a) => a.id === villain.id)!.resources.hp.current).toBe(
      villain.resources.hp.current - 7,
    );
    version = volley.version;

    const returnFire = service.proposeActions(generated.session.id, {
      expectedVersion: version,
      actions: [{ type: 'damage', actorId: hero.id, amount: 6, damageType: 'ballistic' }],
    });
    expect(returnFire.ok).toBe(true);
    if (!returnFire.ok) return;
    version = returnFire.version;
    const hpAfterHit = service.getActor(hero.id).resources.hp.current;
    const kit = service.getActor(hero.id).inventory.find((i) => i.item.name === 'Medkit')!;

    const used = service.proposeActions(generated.session.id, {
      expectedVersion: version,
      actions: [{ type: 'use_item', instanceId: kit.id }],
    });
    expect(used.ok).toBe(true);
    if (!used.ok) return;
    expect(used.state.actors.find((a) => a.id === hero.id)!.resources.hp.current).toBe(hpAfterHit + 6);
    expect(used.narration.world.templateId).toBe('spy');
    expect(used.narration.actors.find((a) => a.id === hero.id)?.inventorySummary).not.toMatch(/Medkit/);
    expect(used.narration.session.version).toBe(used.version);
    expect(used.narration.recentEvents.length).toBeGreaterThan(0);
    service.close();
  });

  it('runs the same loop for sci-fi, including shields absorbing damage', async () => {
    const service = new GameService();
    const generated = await service.generateWorld({
      concept: 'A freelance freighter crew racing Corsair Vesh for a derelict seed-ship.',
      templateId: 'scifi',
      seed: 42,
    });
    const hero = generated.state.actors.find((a) => a.kind === 'pc')!;
    const villain = generated.state.actors.find((a) => a.name.includes('Vesh'))!;
    expect(hero.resources.shields.current).toBeGreaterThan(0);

    const start = service.proposeActions(generated.session.id, {
      expectedVersion: generated.session.version,
      actions: [{ type: 'start_encounter', actorIds: [hero.id, villain.id], name: 'Airlock standoff' }],
    });
    expect(start.ok).toBe(true);
    if (!start.ok) return;

    const shot = service.proposeActions(generated.session.id, {
      expectedVersion: start.version,
      actions: [
        { type: 'damage', actorId: hero.id, amount: 4, damageType: 'plasma' },
        { type: 'damage', actorId: villain.id, amount: 9, damageType: 'energy' },
      ],
    });
    expect(shot.ok).toBe(true);
    if (!shot.ok) return;
    const heroAfter = shot.state.actors.find((a) => a.id === hero.id)!;
    // Shields absorb first — HP should be unchanged for a 4-point hit against 10 shields.
    expect(heroAfter.resources.hp.current).toBe(hero.resources.hp.current);
    expect(heroAfter.resources.shields.current).toBe(hero.resources.shields.current - 4);
    expect(shot.state.actors.find((a) => a.id === villain.id)!.resources.hp.current).toBeLessThan(
      villain.resources.hp.current,
    );

    const gel = heroAfter.inventory.find((i) => i.item.name === 'Med-gel pack')!;
    const used = service.proposeActions(generated.session.id, {
      expectedVersion: shot.version,
      actions: [{ type: 'use_item', instanceId: gel.id }],
    });
    expect(used.ok).toBe(true);
    if (!used.ok) return;
    expect(used.narration.world.templateId).toBe('scifi');
    const remainingGel = used.state.actors
      .find((a) => a.id === hero.id)!
      .inventory.find((i) => i.item.name === 'Med-gel pack');
    expect(remainingGel?.quantity ?? 0).toBe(1);
    service.close();
  });

  it('accepts an already-generated JSON payload (ingest path) after validation', async () => {
    const service = new GameService();
    const template = getTemplate('wwii');
    const raw = await service.llm.completeJson({
      system: 'test',
      user: `TEMPLATE_ID: wwii\nCONCEPT: A quiet patrol along the hedgerows at dusk.`,
    });
    const draft = parseGeneratedWorld(template, raw);
    const ingested = service.ingestGeneratedWorld({
      concept: 'A quiet patrol along the hedgerows at dusk.',
      templateId: 'wwii',
      generated: draft,
      seed: 1,
    });
    expect(ingested.world.templateId).toBe('wwii');
    expect(ingested.state.actors.length).toBeGreaterThan(1);
    service.close();
  });
});
