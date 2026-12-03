import { describe, it, expect } from 'vitest';
import {
  createSeededRng,
  rollDice,
  rollD20,
  parseDiceNotation,
  rollNotation,
} from '../src/dice/index.js';

describe('seeded RNG', () => {
  it('is deterministic for the same seed', () => {
    const a = createSeededRng(123);
    const b = createSeededRng(123);
    const seqA = [a(), a(), a(), a(), a()];
    const seqB = [b(), b(), b(), b(), b()];
    expect(seqA).toEqual(seqB);
  });

  it('differs across seeds', () => {
    const a = createSeededRng(1);
    const b = createSeededRng(2);
    expect([a(), a(), a()]).not.toEqual([b(), b(), b()]);
  });
});

describe('rollDice', () => {
  it('rolls within bounds and applies modifier', () => {
    const rng = createSeededRng(7);
    for (let i = 0; i < 50; i++) {
      const r = rollDice(2, 6, 3, rng);
      expect(r.rolls).toHaveLength(2);
      for (const die of r.rolls) {
        expect(die.value).toBeGreaterThanOrEqual(1);
        expect(die.value).toBeLessThanOrEqual(6);
      }
      expect(r.total).toBe(
        r.rolls[0].value + r.rolls[1].value + 3,
      );
    }
  });
});

describe('rollD20', () => {
  it('supports advantage (keeps higher)', () => {
    const rng = createSeededRng(99);
    const r = rollD20(2, 'advantage', rng);
    expect(r.rolls).toHaveLength(2);
    expect(r.kept).toBe(Math.max(r.rolls[0], r.rolls[1]));
    expect(r.total).toBe(r.kept + 2);
  });

  it('supports disadvantage (keeps lower)', () => {
    const rng = createSeededRng(99);
    const r = rollD20(0, 'disadvantage', rng);
    expect(r.kept).toBe(Math.min(r.rolls[0], r.rolls[1]));
  });

  it('flags crits on natural 20 / 1', () => {
    // Brute-force until we see both with a fixed seed stream
    const rng = createSeededRng(1);
    let saw20 = false;
    let saw1 = false;
    for (let i = 0; i < 500; i++) {
      const r = rollD20(0, 'normal', rng);
      if (r.natural === 20) {
        expect(r.isCriticalHit).toBe(true);
        saw20 = true;
      }
      if (r.natural === 1) {
        expect(r.isCriticalMiss).toBe(true);
        saw1 = true;
      }
    }
    expect(saw20 && saw1).toBe(true);
  });
});

describe('parseDiceNotation', () => {
  it('parses NdM±mod', () => {
    expect(parseDiceNotation('2d6+3')).toEqual({
      count: 2,
      sides: 6,
      modifier: 3,
    });
    expect(parseDiceNotation('1d8')).toEqual({
      count: 1,
      sides: 8,
      modifier: 0,
    });
    expect(parseDiceNotation('1d4-1')).toEqual({
      count: 1,
      sides: 4,
      modifier: -1,
    });
  });

  it('rollNotation matches parse', () => {
    const rng = createSeededRng(5);
    const r = rollNotation('1d6+2', rng);
    expect(r.modifier).toBe(2);
    expect(r.total).toBe(r.rolls[0].value + 2);
  });
});
