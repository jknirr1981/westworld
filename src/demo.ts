/**
 * Demo CLI: seeded 2v2 combat (Fighter + Rogue vs Guard + Goblin).
 * Prints HP and key events each step.
 */
import {
  createSeededRng,
  createFighterPc,
  createRoguePc,
  createGuard,
  createGoblin,
  createEncounter,
  startEncounter,
  attack,
  nextTurn,
  endEncounter,
  summarizeHp,
  getCurrentCreature,
  createSession,
  setEncounter,
  serializeSession,
  deserializeSession,
} from './index.js';

const SEED = 42;

function banner(title: string): void {
  console.log('\n' + '='.repeat(60));
  console.log(title);
  console.log('='.repeat(60));
}

function main(): void {
  banner('Westworld Rules Engine — 2v2 Demo (seed=' + SEED + ')');

  const rng = createSeededRng(SEED);

  const fighter = createFighterPc('pc-fighter', 'Aldric the Fighter');
  const rogue = createRoguePc('pc-rogue', 'Nyx the Rogue');
  const guard = createGuard('npc-guard', 'City Guard');
  const goblin = createGoblin('npc-goblin', 'Goblin Scout');

  let session = createSession('demo-session', 'Demo Encounter', SEED, [
    fighter,
    rogue,
    guard,
    goblin,
  ]);

  let enc = createEncounter('enc-1', [fighter, rogue, guard, goblin]);
  console.log('\nCreatures ready:');
  console.log(summarizeHp(enc));

  enc = startEncounter(enc, rng);
  session = setEncounter(session, enc);

  banner(`Encounter started — Round ${enc.round}`);
  console.log('Turn order:', enc.turnOrder.map((id) => enc.creatures[id].name).join(' → '));
  console.log(summarizeHp(enc));

  // Run several turns of simple AI: current creature attacks first living enemy
  const maxSteps = 16;
  for (let step = 0; step < maxSteps; step++) {
    if (enc.status !== 'active') break;

    const actor = getCurrentCreature(enc);
    if (!actor) break;

    banner(`Round ${enc.round} — ${actor.name}'s turn`);

    if (actor.hitPoints.current === 0 && !actor.isDead && !actor.isStable) {
      console.log(`${actor.name} is dying and would make a death save (skipped in short demo).`);
      enc = nextTurn(enc);
      session = setEncounter(session, enc);
      console.log(summarizeHp(enc));
      continue;
    }

    if (actor.isDead || actor.hitPoints.current <= 0) {
      console.log(`${actor.name} skips turn.`);
      enc = nextTurn(enc);
      session = setEncounter(session, enc);
      continue;
    }

    const isPc = actor.kind === 'pc';
    const foes = Object.values(enc.creatures).filter(
      (c) => !c.isDead && (isPc ? c.kind === 'npc' : c.kind === 'pc'),
    );

    if (foes.length === 0) {
      console.log('No living foes — ending encounter.');
      enc = endEncounter(enc);
      break;
    }

    const target = foes[0];
    const weaponIdx = 0;
    console.log(
      `${actor.name} attacks ${target.name} with ${actor.weapons[weaponIdx]?.name ?? 'weapon'}...`,
    );

    const result = attack(enc, actor.id, target.id, weaponIdx, rng);
    enc = result.encounter;
    session = setEncounter(session, enc);

    const roll = result.attackRoll;
    console.log(
      `  Attack roll: [${roll.rolls.join(', ')}] + ${roll.modifier} = ${roll.total} vs AC ${target.armorClass} → ${result.hit ? 'HIT' : 'MISS'}${result.critical ? ' (CRIT!)' : ''}`,
    );
    if (result.hit && result.damageRoll) {
      console.log(
        `  Damage: ${result.damageRoll.notation} = ${result.damageDealt} ${actor.weapons[weaponIdx]?.damageType ?? ''}`,
      );
    }
    console.log('  ' + summarizeHp(enc));

    const pcsAlive = Object.values(enc.creatures).some(
      (c) => c.kind === 'pc' && !c.isDead && c.hitPoints.current > 0,
    );
    const npcsAlive = Object.values(enc.creatures).some(
      (c) => c.kind === 'npc' && !c.isDead && c.hitPoints.current > 0,
    );
    if (!pcsAlive || !npcsAlive) {
      console.log('\nSide wiped — ending encounter.');
      enc = endEncounter(enc);
      session = setEncounter(session, enc);
      break;
    }

    enc = nextTurn(enc);
    session = setEncounter(session, enc);
  }

  if (enc.status === 'active') {
    enc = endEncounter(enc);
    session = setEncounter(session, enc);
  }

  banner('Final state');
  console.log(summarizeHp(enc));
  console.log(`Status: ${enc.status}, rounds fought: ${enc.round}`);
  console.log(`Combat log events: ${enc.log.length}`);

  // Prove JSON round-trip
  const json = serializeSession(session);
  const restored = deserializeSession(json);
  console.log(
    `\nSession JSON round-trip OK (id=${restored.id}, seed=${restored.seed}, bytes=${json.length})`,
  );
  console.log('\nDemo complete.');
}

main();
