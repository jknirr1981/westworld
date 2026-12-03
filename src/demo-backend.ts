/**
 * End-to-end backend demo: spy + sci-fi flows with the mock LLM provider.
 * The AI only proposes story setup and actions; the database owns the numbers.
 */
import { GameService } from './backend/service.js';
import type { ActionProposal, NarrationContext, ProposeActionsResult } from './backend/types.js';

function line(title: string): void {
  console.log(`\n=== ${title} ===`);
}

function printNarration(n: NarrationContext): void {
  console.log(`World: ${n.world.name}  [${n.world.genre}]  v${n.session.version}`);
  console.log(`Setting: ${n.world.settingSummary}`);
  if (n.encounter) {
    console.log(
      `Encounter: ${n.encounter.name} (${n.encounter.status}) round ${n.encounter.round}` +
        (n.encounter.currentActorName ? ` — now: ${n.encounter.currentActorName}` : ''),
    );
  }
  for (const a of n.actors) {
    const hp = a.resources.hp ?? '?';
    const cond = a.conditions.length ? ` conditions=[${a.conditions.join(', ')}]` : '';
    const dead = a.isDead ? ' DEAD' : '';
    console.log(
      `  - ${a.name} (${a.kind})${dead}  HP ${hp}${cond}\n    resources: ${JSON.stringify(a.resources)}\n    equipped: ${a.equipped.join(', ') || '(none)'}\n    inventory: ${a.inventorySummary}`,
    );
  }
  if (n.recentEvents.length) {
    console.log('Recent events:');
    for (const e of n.recentEvents.slice(-8)) {
      console.log(`  • ${e.type}: ${e.summary}`);
    }
  }
}

function mustOk(result: ProposeActionsResult, label: string): ProposeActionsResult & { ok: true } {
  if (!result.ok) {
    throw new Error(`${label} failed: ${result.error.code} ${result.error.message}`);
  }
  console.log(`  applied: ${result.applied.map((a) => a.summary).join(' | ')}`);
  return result;
}

async function runGenre(templateId: 'spy' | 'scifi', concept: string): Promise<void> {
  const service = new GameService({ databasePath: ':memory:' });
  try {
    line(`${templateId.toUpperCase()} — generate world from concept`);
    console.log(`Concept: ${concept}`);
    const generated = await service.generateWorld({ concept, templateId, seed: 42 });
    printNarration(generated.narration);

    const sessionId = generated.session.id;
    const pcs = generated.state.actors.filter((a) => a.kind === 'pc');
    const npcs = generated.state.actors.filter((a) => a.kind === 'npc');
    const hero = pcs[0]!;
    const villain = npcs[npcs.length - 1]!;

    line(`${templateId.toUpperCase()} — start encounter + damage + item use`);
    let version = generated.session.version;

    const start = mustOk(
      service.proposeActions(sessionId, {
        expectedVersion: version,
        proposedBy: 'demo',
        reason: 'Opening confrontation',
        actions: [
          {
            type: 'start_encounter',
            actorIds: [hero.id, villain.id],
            name: templateId === 'spy' ? 'Casino balcony ambush' : 'Airlock standoff',
          } satisfies ActionProposal,
        ],
      }),
      'start_encounter',
    );
    version = start.version;

    const fire: ActionProposal[] =
      templateId === 'spy'
        ? [
            { type: 'spend_resource', actorId: hero.id, resourceId: 'ammo', amount: 2 },
            { type: 'damage', actorId: villain.id, amount: 7, damageType: 'ballistic', source: 'Walther PPK' },
            { type: 'apply_condition', actorId: villain.id, conditionId: 'wounded' },
          ]
        : [
            { type: 'spend_resource', actorId: hero.id, resourceId: 'energy', amount: 3 },
            { type: 'damage', actorId: villain.id, amount: 9, damageType: 'energy', source: 'Pulse pistol' },
          ];

    const shot = mustOk(
      service.proposeActions(sessionId, {
        expectedVersion: version,
        proposedBy: 'demo',
        reason: 'Hero opens fire',
        actions: fire,
      }),
      'combat volley',
    );
    version = shot.version;

    // Villain hits back, then hero uses a healing item.
    const counter = mustOk(
      service.proposeActions(sessionId, {
        expectedVersion: version,
        proposedBy: 'demo',
        reason: 'Villain returns fire; hero patches up',
        actions: [
          { type: 'next_turn' },
          {
            type: 'damage',
            actorId: hero.id,
            amount: 6,
            damageType: templateId === 'spy' ? 'ballistic' : 'plasma',
            source: 'counterattack',
          },
        ],
      }),
      'counterattack',
    );
    version = counter.version;

    const heroState = service.getActor(hero.id);
    const kit = heroState.inventory.find((i) =>
      templateId === 'spy' ? i.item.name === 'Medkit' : i.item.name === 'Med-gel pack',
    );
    if (!kit) throw new Error('Expected a healing item on the hero');

    const used = mustOk(
      service.proposeActions(sessionId, {
        expectedVersion: version,
        proposedBy: 'demo',
        reason: 'Hero uses a healing item',
        actions: [{ type: 'use_item', instanceId: kit.id }],
      }),
      'use_item',
    );
    version = used.version;

    line(`${templateId.toUpperCase()} — authoritative narration snapshot`);
    printNarration(service.getNarrationContext(sessionId));
    console.log(`Session version is now ${version} (optimistic concurrency token for the next proposal).`);
  } finally {
    service.close();
  }
}

async function main(): Promise<void> {
  console.log('Westworld backend demo (mock LLM, in-memory SQLite)');
  console.log('Contract: the AI proposes; the backend validates, applies, logs, and returns state.');
  await runGenre(
    'spy',
    'A James Bond-style infiltration of a Monte Carlo arms auction run by Viktor Kade.',
  );
  await runGenre(
    'scifi',
    'A freelance freighter crew racing Corsair Vesh for a derelict seed-ship in the Kepler belt.',
  );
  line('Done');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
