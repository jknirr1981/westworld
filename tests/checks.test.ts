import { describe, it, expect } from 'vitest';
import { createSeededRng } from '../src/dice/index.js';
import { createFighterPc } from '../src/creatures/index.js';
import { abilityCheck, savingThrow } from '../src/checks/index.js';

describe('abilityCheck / savingThrow', () => {
  it('applies ability modifier and optional proficiency', () => {
    const pc = createFighterPc();
    const rng = createSeededRng(11);
    const check = abilityCheck(pc, 'strength', { rng, dc: 10 });
    // STR 16 → +3
    expect(check.roll.modifier).toBe(3);
    expect(check.success).toBe(check.roll.total >= 10);

    const save = savingThrow(pc, 'strength', {
      proficient: true,
      rng: createSeededRng(11),
      dc: 15,
    });
    // +3 ability +2 prof = +5
    expect(save.roll.modifier).toBe(5);
    expect(save.proficient).toBe(true);
  });
});
