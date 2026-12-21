import { STANDARD_CREATION } from '../templates/roles.js';
import type { CreationRules, GenreTemplate, RoleDefinition } from '../types.js';
import { GameError } from '../types.js';

const SRD_COSTS: Record<number, number> = {
  8: 0,
  9: 1,
  10: 2,
  11: 3,
  12: 4,
  13: 5,
  14: 7,
  15: 9,
};

export function creationRulesFor(template: GenreTemplate): CreationRules {
  if (template.creation) return template.creation;
  if (template.engineBridge === 'srd') {
    return {
      standardArray: [15, 14, 13, 12, 10, 8],
      pointBuyBudget: 27,
      pointBuyStart: 8,
      pointBuyMin: 8,
      pointBuyMax: 15,
      pointBuyMethod: 'srd',
    };
  }
  return STANDARD_CREATION;
}

export function pointBuyCost(rules: CreationRules, value: number): number {
  if (rules.pointBuyMethod === 'srd') {
    const cost = SRD_COSTS[value];
    if (cost === undefined) {
      throw new GameError(
        'VALIDATION_FAILED',
        `Point-buy value ${value} is not allowed (SRD allows 8–15)`,
      );
    }
    return cost;
  }
  return Math.max(0, value - rules.pointBuyStart);
}

export function totalPointBuyCost(rules: CreationRules, stats: Record<string, number>): number {
  return Object.values(stats).reduce((sum, v) => sum + pointBuyCost(rules, v), 0);
}

export interface CharacterCreateInput {
  name: string;
  roleId: string;
  method: 'standard_array' | 'point_buy';
  stats: Record<string, number>;
  backstory?: string;
}

export interface ValidatedCharacterCreate {
  name: string;
  role: RoleDefinition;
  stats: Record<string, number>;
  backstory: string;
  method: CharacterCreateInput['method'];
}

export function validateCharacterCreation(
  template: GenreTemplate,
  input: CharacterCreateInput,
): ValidatedCharacterCreate {
  if (!input || typeof input !== 'object') {
    throw new GameError('VALIDATION_FAILED', 'Character data is required');
  }
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) throw new GameError('VALIDATION_FAILED', 'Character name is required');
  if (name.length > 60) throw new GameError('VALIDATION_FAILED', 'Character name is too long');

  const roles = template.roles ?? [];
  if (roles.length === 0) {
    throw new GameError('VALIDATION_FAILED', 'This template has no playable roles defined');
  }
  const role = roles.find((r) => r.id === input.roleId);
  if (!role) {
    throw new GameError('VALIDATION_FAILED', `Unknown role '${input.roleId}'`, {
      roleId: input.roleId,
    });
  }

  if (input.method !== 'standard_array' && input.method !== 'point_buy') {
    throw new GameError('VALIDATION_FAILED', 'method must be standard_array or point_buy');
  }

  const rules = creationRulesFor(template);
  const stats: Record<string, number> = {};
  for (const def of template.stats) {
    const value = input.stats?.[def.id];
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      throw new GameError('VALIDATION_FAILED', `Stat '${def.id}' must be a whole number`);
    }
    const lo = Math.max(def.min, rules.pointBuyMin);
    const hi = Math.min(def.max, rules.pointBuyMax);
    // standard array values may be outside point-buy min/max but must be in the array and template range
    if (value < def.min || value > def.max) {
      throw new GameError(
        'VALIDATION_FAILED',
        `Stat '${def.id}' must be between ${def.min} and ${def.max}`,
      );
    }
    if (input.method === 'point_buy' && (value < lo || value > hi)) {
      throw new GameError(
        'VALIDATION_FAILED',
        `Stat '${def.id}' must be between ${lo} and ${hi} for point-buy`,
      );
    }
    stats[def.id] = value;
  }
  for (const key of Object.keys(input.stats ?? {})) {
    if (!template.stats.some((s) => s.id === key)) {
      throw new GameError('UNKNOWN_STAT', `Unknown stat '${key}' for template '${template.id}'`);
    }
  }

  if (input.method === 'standard_array') {
    if (template.stats.length !== rules.standardArray.length) {
      throw new GameError(
        'VALIDATION_FAILED',
        'Standard array length does not match the number of template stats',
      );
    }
    const expected = [...rules.standardArray].sort((a, b) => a - b);
    const actual = template.stats.map((s) => stats[s.id]!).sort((a, b) => a - b);
    if (expected.join(',') !== actual.join(',')) {
      throw new GameError(
        'VALIDATION_FAILED',
        `Stats must be a permutation of the standard array [${rules.standardArray.join(', ')}]`,
        { expected, actual },
      );
    }
  } else {
    const spent = totalPointBuyCost(rules, stats);
    if (spent > rules.pointBuyBudget) {
      throw new GameError(
        'VALIDATION_FAILED',
        `Point-buy spent ${spent} exceeds budget of ${rules.pointBuyBudget}`,
        { spent, budget: rules.pointBuyBudget },
      );
    }
  }

  return {
    name,
    role,
    stats,
    backstory: (typeof input.backstory === 'string' ? input.backstory : '').trim().slice(0, 1500),
    method: input.method,
  };
}
