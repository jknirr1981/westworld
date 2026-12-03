import { describe, it, expect } from 'vitest';
import {
  createCreature,
  applyDamage,
  applyHealing,
  setTemporaryHp,
  abilityModifier,
  hasCondition,
  applyDamageWhileDying,
  createFighterPc,
} from '../src/creatures/index.js';

describe('abilityModifier', () => {
  it('matches SRD table', () => {
    expect(abilityModifier(1)).toBe(-5);
    expect(abilityModifier(10)).toBe(0);
    expect(abilityModifier(11)).toBe(0);
    expect(abilityModifier(16)).toBe(3);
    expect(abilityModifier(20)).toBe(5);
  });
});

describe('damage and healing', () => {
  it('reduces HP and knocks unconscious at 0', () => {
    let c = createCreature({
      id: 't',
      name: 'Test',
      maxHp: 10,
      armorClass: 12,
    });
    c = applyDamage(c, 4);
    expect(c.hitPoints.current).toBe(6);
    c = applyDamage(c, 6);
    expect(c.hitPoints.current).toBe(0);
    expect(hasCondition(c, 'unconscious')).toBe(true);
    expect(c.deathSaveFailures).toBe(0);
  });

  it('temp HP absorbs damage first', () => {
    let c = createCreature({ id: 't', name: 'T', maxHp: 10 });
    c = setTemporaryHp(c, 5);
    c = applyDamage(c, 3);
    expect(c.hitPoints.temporary).toBe(2);
    expect(c.hitPoints.current).toBe(10);
    c = applyDamage(c, 5);
    expect(c.hitPoints.temporary).toBe(0);
    expect(c.hitPoints.current).toBe(7);
  });

  it('temp HP does not stack; takes higher', () => {
    let c = createCreature({ id: 't', name: 'T', maxHp: 10 });
    c = setTemporaryHp(c, 5);
    c = setTemporaryHp(c, 3);
    expect(c.hitPoints.temporary).toBe(5);
    c = setTemporaryHp(c, 8);
    expect(c.hitPoints.temporary).toBe(8);
  });

  it('massive damage kills instantly', () => {
    let c = createCreature({ id: 't', name: 'T', maxHp: 10 });
    c = applyDamage(c, 25); // 15 leftover after hitting 0 >= max 10
    expect(c.isDead).toBe(true);
    expect(c.hitPoints.current).toBe(0);
  });

  it('healing clears unconscious and death saves', () => {
    let c = createFighterPc();
    c = applyDamage(c, 100);
    // may be dead from massive — use controlled drop
    c = createFighterPc();
    c = applyDamage(c, c.hitPoints.max);
    expect(c.hitPoints.current).toBe(0);
    expect(hasCondition(c, 'unconscious')).toBe(true);
    c = applyHealing(c, 5);
    expect(c.hitPoints.current).toBe(5);
    expect(hasCondition(c, 'unconscious')).toBe(false);
    expect(c.deathSaveSuccesses).toBe(0);
  });

  it('damage while dying adds failures', () => {
    let c = createCreature({ id: 't', name: 'T', maxHp: 10, currentHp: 0 });
    c = {
      ...c,
      conditions: ['unconscious', 'incapacitated', 'prone'],
    };
    c = applyDamageWhileDying(c, 1);
    expect(c.deathSaveFailures).toBe(1);
    c = applyDamageWhileDying(c, 2);
    expect(c.isDead).toBe(true);
  });
});
