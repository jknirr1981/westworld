/**
 * Core creature data model — SRD 5e mechanical concepts only.
 */

export type AbilityName =
  | 'strength'
  | 'dexterity'
  | 'constitution'
  | 'intelligence'
  | 'wisdom'
  | 'charisma';

export type CreatureKind = 'pc' | 'npc';

/** SRD condition names (subset commonly used in combat). */
export type ConditionName =
  | 'blinded'
  | 'charmed'
  | 'deafened'
  | 'frightened'
  | 'grappled'
  | 'incapacitated'
  | 'invisible'
  | 'paralyzed'
  | 'petrified'
  | 'poisoned'
  | 'prone'
  | 'restrained'
  | 'stunned'
  | 'unconscious'
  | 'exhaustion';

export interface AbilityScores {
  strength: number;
  dexterity: number;
  constitution: number;
  intelligence: number;
  wisdom: number;
  charisma: number;
}

export interface HitPoints {
  current: number;
  max: number;
  temporary: number;
}

export interface WeaponAttack {
  name: string;
  /** Ability used for attack/damage (typically strength or dexterity). */
  ability: AbilityName;
  /** Proficient with this weapon? */
  proficient: boolean;
  /** Damage dice notation without ability mod, e.g. "1d8" or "2d6". */
  damageDice: string;
  /** Damage type label (SRD), e.g. "slashing". */
  damageType: string;
  /** Extra flat damage beyond ability mod (magic weapons, etc.). */
  damageBonus?: number;
  /** Reach / ranged flag for narration; engine treats as melee unless noted. */
  ranged?: boolean;
}

export interface Creature {
  id: string;
  name: string;
  kind: CreatureKind;
  /** Challenge rating or level label for display only. */
  levelOrCr?: string;
  abilities: AbilityScores;
  /** Proficiency bonus (SRD table). */
  proficiencyBonus: number;
  armorClass: number;
  hitPoints: HitPoints;
  speed: number;
  conditions: ConditionName[];
  /** Death saving throw successes (0–3). */
  deathSaveSuccesses: number;
  /** Death saving throw failures (0–3). */
  deathSaveFailures: number;
  /** Stable at 0 HP without being dead. */
  isStable: boolean;
  /** Truly dead (3 death save failures, or massive damage, etc.). */
  isDead: boolean;
  weapons: WeaponAttack[];
  /** Initiative roll result once combat starts (undefined out of combat). */
  initiative?: number;
}

export function abilityModifier(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function createHitPoints(max: number, current?: number): HitPoints {
  const cur = current ?? max;
  return {
    current: Math.min(Math.max(0, cur), max),
    max,
    temporary: 0,
  };
}

export function createAbilityScores(
  partial: Partial<AbilityScores> & AbilityScores,
): AbilityScores {
  return { ...partial };
}

export function defaultAbilities(score = 10): AbilityScores {
  return {
    strength: score,
    dexterity: score,
    constitution: score,
    intelligence: score,
    wisdom: score,
    charisma: score,
  };
}
