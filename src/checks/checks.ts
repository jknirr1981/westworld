import {
  rollD20,
  type AdvantageMode,
  type D20RollResult,
  type Rng,
  createDefaultRng,
} from '../dice/index.js';
import {
  type AbilityName,
  type Creature,
  getAbilityModifier,
} from '../creatures/index.js';

export interface CheckResult {
  creatureId: string;
  ability: AbilityName;
  roll: D20RollResult;
  dc?: number;
  success?: boolean;
  proficient: boolean;
}

/**
 * Ability check: d20 + ability modifier (+ proficiency if proficient).
 */
export function abilityCheck(
  creature: Creature,
  ability: AbilityName,
  options: {
    proficient?: boolean;
    advantage?: AdvantageMode;
    dc?: number;
    rng?: Rng;
  } = {},
): CheckResult {
  const {
    proficient = false,
    advantage = 'normal',
    dc,
    rng = createDefaultRng(),
  } = options;
  const mod =
    getAbilityModifier(creature, ability) +
    (proficient ? creature.proficiencyBonus : 0);
  const roll = rollD20(mod, advantage, rng);
  return {
    creatureId: creature.id,
    ability,
    roll,
    dc,
    success: dc !== undefined ? roll.total >= dc : undefined,
    proficient,
  };
}

/**
 * Saving throw: same math as ability check; proficiency is caller's concern
 * (pass proficient: true when the creature is proficient in that save).
 */
export function savingThrow(
  creature: Creature,
  ability: AbilityName,
  options: {
    proficient?: boolean;
    advantage?: AdvantageMode;
    dc?: number;
    rng?: Rng;
  } = {},
): CheckResult {
  return abilityCheck(creature, ability, options);
}
