import type { Rng } from './rng.js';
import { createDefaultRng } from './rng.js';

export type AdvantageMode = 'normal' | 'advantage' | 'disadvantage';

export interface DieRoll {
  sides: number;
  value: number;
}

export interface DiceRollResult {
  notation: string;
  rolls: DieRoll[];
  modifier: number;
  total: number;
}

export interface D20RollResult {
  mode: AdvantageMode;
  rolls: number[];
  kept: number;
  modifier: number;
  total: number;
  natural: number;
  isCriticalHit: boolean;
  isCriticalMiss: boolean;
}

function rollDie(sides: number, rng: Rng): number {
  if (sides < 1) throw new Error(`Invalid die sides: ${sides}`);
  return Math.floor(rng() * sides) + 1;
}

/**
 * Roll NdM+mod style dice.
 * Example: rollDice(2, 6, 3, rng) => 2d6+3
 */
export function rollDice(
  count: number,
  sides: number,
  modifier = 0,
  rng: Rng = createDefaultRng(),
): DiceRollResult {
  if (count < 0) throw new Error(`Invalid die count: ${count}`);
  const rolls: DieRoll[] = [];
  let sum = 0;
  for (let i = 0; i < count; i++) {
    const value = rollDie(sides, rng);
    rolls.push({ sides, value });
    sum += value;
  }
  const total = sum + modifier;
  const modStr =
    modifier === 0 ? '' : modifier > 0 ? `+${modifier}` : `${modifier}`;
  return {
    notation: `${count}d${sides}${modStr}`,
    rolls,
    modifier,
    total,
  };
}

/**
 * Roll a single d20 with optional advantage/disadvantage and modifier.
 * Critical hit = natural 20; critical miss = natural 1 (SRD attack basics).
 */
export function rollD20(
  modifier = 0,
  mode: AdvantageMode = 'normal',
  rng: Rng = createDefaultRng(),
): D20RollResult {
  const a = rollDie(20, rng);
  let rolls = [a];
  let kept = a;

  if (mode === 'advantage') {
    const b = rollDie(20, rng);
    rolls = [a, b];
    kept = Math.max(a, b);
  } else if (mode === 'disadvantage') {
    const b = rollDie(20, rng);
    rolls = [a, b];
    kept = Math.min(a, b);
  }

  return {
    mode,
    rolls,
    kept,
    modifier,
    total: kept + modifier,
    natural: kept,
    isCriticalHit: kept === 20,
    isCriticalMiss: kept === 1,
  };
}

/** Parse simple notations like "1d8", "2d6+3", "1d4-1". */
export function parseDiceNotation(notation: string): {
  count: number;
  sides: number;
  modifier: number;
} {
  const m = notation.trim().match(/^(\d+)d(\d+)([+-]\d+)?$/i);
  if (!m) throw new Error(`Unsupported dice notation: ${notation}`);
  return {
    count: parseInt(m[1], 10),
    sides: parseInt(m[2], 10),
    modifier: m[3] ? parseInt(m[3], 10) : 0,
  };
}

export function rollNotation(
  notation: string,
  rng: Rng = createDefaultRng(),
): DiceRollResult {
  const { count, sides, modifier } = parseDiceNotation(notation);
  return rollDice(count, sides, modifier, rng);
}
