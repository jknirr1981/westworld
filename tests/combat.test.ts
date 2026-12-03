import { describe, it, expect } from 'vitest';
import { createSeededRng } from '../src/dice/index.js';
import {
  createFighterPc,
  createGoblin,
  createGuard,
  createRoguePc,
} from '../src/creatures/index.js';
import {
  createEncounter,
  startEncounter,
  attack,
  nextTurn,
  endEncounter,
  deathSavingThrow,
  dealDamage,
  heal,
  getCurrentCreature,
} from '../src/combat/index.js';

describe('encounter lifecycle', () => {
  it('rolls initiative and sets turn order deterministically', () => {
    const rng = createSeededRng(42);
    const a = createFighterPc('a', 'A');
    const b = createGoblin('b', 'B');
    let enc = createEncounter('e1', [a, b]);
    enc = startEncounter(enc, rng);
    expect(enc.status).toBe('active');
    expect(enc.round).toBe(1);
    expect(enc.turnOrder).toHaveLength(2);
    expect(enc.creatures.a.initiative).toBeTypeOf('number');
    expect(enc.creatures.b.initiative).toBeTypeOf('number');

    // Same seed → same order
    const rng2 = createSeededRng(42);
    let enc2 = createEncounter('e2', [createFighterPc('a', 'A'), createGoblin('b', 'B')]);
    enc2 = startEncounter(enc2, rng2);
    expect(enc2.turnOrder).toEqual(enc.turnOrder);
  });

  it('advances turns and rounds', () => {
    const rng = createSeededRng(1);
    let enc = createEncounter('e', [
      createFighterPc('a'),
      createGoblin('b'),
    ]);
    enc = startEncounter(enc, rng);
    const first = getCurrentCreature(enc)!.id;
    enc = nextTurn(enc);
    const second = getCurrentCreature(enc)!.id;
    expect(second).not.toBe(first);
    enc = nextTurn(enc);
    expect(enc.round).toBe(2);
    expect(getCurrentCreature(enc)!.id).toBe(first);
  });

  it('ends encounter', () => {
    let enc = createEncounter('e', [createGuard()]);
    enc = startEncounter(enc, createSeededRng(3));
    enc = endEncounter(enc);
    expect(enc.status).toBe('ended');
  });
});

describe('attacks', () => {
  it('can hit and reduce HP', () => {
    // Use a seed known to produce hits over several attempts
    let enc = createEncounter('e', [
      createFighterPc('fighter', 'Fighter'),
      createGoblin('goblin', 'Goblin'),
    ]);
    enc = startEncounter(enc, createSeededRng(10));

    let hitOnce = false;
    let hpBefore = enc.creatures.goblin.hitPoints.current;
    for (let seed = 0; seed < 80; seed++) {
      enc = createEncounter('e', [
        createFighterPc('fighter', 'Fighter'),
        createGoblin('goblin', 'Goblin'),
      ]);
      enc = startEncounter(enc, createSeededRng(seed));
      hpBefore = enc.creatures.goblin.hitPoints.current;
      const result = attack(
        enc,
        'fighter',
        'goblin',
        0,
        createSeededRng(seed + 1000),
      );
      if (result.hit) {
        hitOnce = true;
        expect(result.damageDealt).toBeGreaterThan(0);
        expect(result.encounter.creatures.goblin.hitPoints.current).toBeLessThan(
          hpBefore,
        );
        break;
      }
    }
    expect(hitOnce).toBe(true);
  });

  it('miss does not change HP', () => {
    // Force miss by attacking with very low bonus into high AC — use many seeds
    let foundMiss = false;
    for (let seed = 0; seed < 100; seed++) {
      const fighter = createFighterPc('fighter');
      // Weaken attack: remove proficiency conceptually by using goblin vs high AC
      const tank = createGuard('tank', 'Tank');
      // bump AC
      const highAc = { ...tank, armorClass: 30 };
      let enc = createEncounter('e', [fighter, highAc]);
      enc = startEncounter(enc, createSeededRng(seed));
      const hp = enc.creatures.tank.hitPoints.current;
      const result = attack(enc, 'fighter', 'tank', 0, createSeededRng(seed));
      if (!result.hit) {
        foundMiss = true;
        expect(result.encounter.creatures.tank.hitPoints.current).toBe(hp);
        break;
      }
    }
    expect(foundMiss).toBe(true);
  });
});

describe('death saves', () => {
  it('tracks successes/failures and can stabilize or die', () => {
    let enc = createEncounter('e', [createRoguePc('rogue')]);
    enc = startEncounter(enc, createSeededRng(1));
    enc = dealDamage(enc, 'rogue', enc.creatures.rogue.hitPoints.max);
    expect(enc.creatures.rogue.hitPoints.current).toBe(0);

    // Run death saves until stable or dead
    let terminal = false;
    for (let i = 0; i < 20; i++) {
      const c = enc.creatures.rogue;
      if (c.isDead || c.isStable || c.hitPoints.current > 0) {
        terminal = true;
        break;
      }
      enc = deathSavingThrow(enc, 'rogue', createSeededRng(50 + i));
    }
    const final = enc.creatures.rogue;
    expect(terminal || final.isDead || final.isStable || final.hitPoints.current > 0).toBe(
      true,
    );
  });

  it('heal restores from dying', () => {
    let enc = createEncounter('e', [createGuard('g')]);
    enc = startEncounter(enc, createSeededRng(2));
    enc = dealDamage(enc, 'g', 1000);
    // massive may kill — use exact max
    enc = createEncounter('e', [createGuard('g')]);
    enc = startEncounter(enc, createSeededRng(2));
    enc = dealDamage(enc, 'g', enc.creatures.g.hitPoints.max);
    expect(enc.creatures.g.hitPoints.current).toBe(0);
    enc = heal(enc, 'g', 3);
    expect(enc.creatures.g.hitPoints.current).toBe(3);
    expect(enc.creatures.g.isStable).toBe(false);
  });
});
