import type {
  AbilityName,
  AbilityScores,
  ConditionName,
  Creature,
  CreatureKind,
  HitPoints,
  WeaponAttack,
} from './types.js';
import { abilityModifier, createHitPoints, defaultAbilities } from './types.js';

export interface CreateCreatureOptions {
  id: string;
  name: string;
  kind?: CreatureKind;
  levelOrCr?: string;
  abilities?: AbilityScores;
  proficiencyBonus?: number;
  armorClass?: number;
  maxHp: number;
  currentHp?: number;
  speed?: number;
  conditions?: ConditionName[];
  weapons?: WeaponAttack[];
}

export function createCreature(opts: CreateCreatureOptions): Creature {
  return {
    id: opts.id,
    name: opts.name,
    kind: opts.kind ?? 'npc',
    levelOrCr: opts.levelOrCr,
    abilities: opts.abilities ?? defaultAbilities(10),
    proficiencyBonus: opts.proficiencyBonus ?? 2,
    armorClass: opts.armorClass ?? 10,
    hitPoints: createHitPoints(opts.maxHp, opts.currentHp),
    speed: opts.speed ?? 30,
    conditions: opts.conditions ? [...opts.conditions] : [],
    deathSaveSuccesses: 0,
    deathSaveFailures: 0,
    isStable: false,
    isDead: false,
    weapons: opts.weapons ? opts.weapons.map((w) => ({ ...w })) : [],
  };
}

export function cloneCreature(c: Creature): Creature {
  return {
    ...c,
    abilities: { ...c.abilities },
    hitPoints: { ...c.hitPoints },
    conditions: [...c.conditions],
    weapons: c.weapons.map((w) => ({ ...w })),
  };
}

export function hasCondition(c: Creature, name: ConditionName): boolean {
  return c.conditions.includes(name);
}

export function addCondition(c: Creature, name: ConditionName): Creature {
  if (c.conditions.includes(name)) return c;
  return { ...c, conditions: [...c.conditions, name] };
}

export function removeCondition(c: Creature, name: ConditionName): Creature {
  return {
    ...c,
    conditions: c.conditions.filter((x) => x !== name),
  };
}

export function isIncapacitated(c: Creature): boolean {
  return (
    c.isDead ||
    hasCondition(c, 'incapacitated') ||
    hasCondition(c, 'paralyzed') ||
    hasCondition(c, 'petrified') ||
    hasCondition(c, 'stunned') ||
    hasCondition(c, 'unconscious')
  );
}

/**
 * Apply damage: temp HP absorbed first, then current HP.
 * Massive damage (damage >= max HP while at 0, or bringing from positive
 * to negative by amount >= max) → instant death (SRD).
 * Dropping to 0 HP → unconscious + death saves reset.
 */
export function applyDamage(c: Creature, amount: number): Creature {
  if (amount < 0) throw new Error('Damage amount must be >= 0');
  if (amount === 0 || c.isDead) return c;

  let remaining = amount;
  let temp = c.hitPoints.temporary;
  let current = c.hitPoints.current;
  let wasAboveZero = current > 0;

  if (temp > 0) {
    const absorbed = Math.min(temp, remaining);
    temp -= absorbed;
    remaining -= absorbed;
  }

  if (remaining > 0) {
    current -= remaining;
  }

  let next: Creature = {
    ...c,
    hitPoints: {
      ...c.hitPoints,
      current: Math.max(0, current),
      temporary: temp,
    },
  };

  // Massive damage: if leftover damage after hitting 0 >= max HP → dead
  if (current < 0 && Math.abs(current) >= c.hitPoints.max) {
    return markDead(next);
  }

  if (next.hitPoints.current === 0 && !next.isDead) {
    // Already at 0 and taking more damage while making death saves:
    // each damage = 1 failure; critical hit damage = 2 (handled by caller via failures).
    // SRD: temporary HP absorbs damage first — if it absorbed ALL of the damage
    // (remaining === 0) the creature took no damage and suffers no failure.
    if (!wasAboveZero) {
      if (remaining <= 0) return next;
      return applyDamageWhileDying(next, 1);
    }
    next = {
      ...next,
      isStable: false,
      deathSaveSuccesses: 0,
      deathSaveFailures: 0,
    };
    next = addCondition(next, 'unconscious');
    next = addCondition(next, 'incapacitated');
    next = addCondition(next, 'prone');
  }

  return next;
}

/** Extra death-save failures from damage while at 0 HP. */
export function applyDamageWhileDying(
  c: Creature,
  failures: number,
): Creature {
  if (c.isDead || c.hitPoints.current > 0) return c;
  const fails = Math.min(3, c.deathSaveFailures + failures);
  let next: Creature = {
    ...c,
    isStable: false,
    deathSaveFailures: fails,
  };
  if (fails >= 3) {
    next = markDead(next);
  }
  return next;
}

export function applyHealing(c: Creature, amount: number): Creature {
  if (amount < 0) throw new Error('Healing amount must be >= 0');
  if (amount === 0 || c.isDead) return c;

  const current = Math.min(c.hitPoints.max, c.hitPoints.current + amount);
  let next: Creature = {
    ...c,
    hitPoints: { ...c.hitPoints, current },
    deathSaveSuccesses: 0,
    deathSaveFailures: 0,
    isStable: false,
  };

  if (current > 0) {
    next = removeCondition(next, 'unconscious');
    // Keep prone unless something else removes it; being healed does not
    // automatically stand you up — but remove incapacitated from unconscious.
    if (!hasCondition(next, 'paralyzed') && !hasCondition(next, 'stunned') && !hasCondition(next, 'petrified')) {
      next = removeCondition(next, 'incapacitated');
    }
  }

  return next;
}

export function setTemporaryHp(c: Creature, amount: number): Creature {
  if (!Number.isInteger(amount) || amount < 0) {
    throw new Error(`Temp HP must be a non-negative whole number (got ${amount})`);
  }
  // SRD: a dead creature cannot gain temporary HP; temp HP never revives or
  // stabilizes a creature at 0 HP (it does not change current HP or conditions).
  if (c.isDead) return c;
  // SRD: temp HP don't stack; take the higher value
  return {
    ...c,
    hitPoints: {
      ...c.hitPoints,
      temporary: Math.max(c.hitPoints.temporary, amount),
    },
  };
}

export function markDead(c: Creature): Creature {
  return {
    ...addCondition(
      addCondition(addCondition(c, 'unconscious'), 'incapacitated'),
      'prone',
    ),
    hitPoints: { ...c.hitPoints, current: 0, temporary: 0 },
    isDead: true,
    isStable: false,
    deathSaveSuccesses: 0,
    deathSaveFailures: 3,
  };
}

export function stabilize(c: Creature): Creature {
  if (c.isDead || c.hitPoints.current > 0) return c;
  return {
    ...c,
    isStable: true,
    deathSaveSuccesses: 0,
    deathSaveFailures: 0,
  };
}

export function getAttackBonus(c: Creature, weapon: WeaponAttack): number {
  const mod = abilityModifier(c.abilities[weapon.ability]);
  const prof = weapon.proficient ? c.proficiencyBonus : 0;
  return mod + prof;
}

export function getDamageModifier(c: Creature, weapon: WeaponAttack): number {
  return abilityModifier(c.abilities[weapon.ability]) + (weapon.damageBonus ?? 0);
}

export function getAbilityModifier(c: Creature, ability: AbilityName): number {
  return abilityModifier(c.abilities[ability]);
}

export type { Creature, AbilityScores, HitPoints, WeaponAttack, ConditionName, AbilityName, CreatureKind };
