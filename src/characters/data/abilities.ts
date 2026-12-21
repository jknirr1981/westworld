/**
 * SRD 5.1 ability scores and skills.
 * Source: System Reference Document 5.1 (CC-BY-4.0). See ../attribution.ts.
 */
export const ABILITIES = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;
export type Ability = (typeof ABILITIES)[number];

export const ABILITY_NAMES: Record<Ability, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

/** Long names used by the existing engine/templates (fantasy stat ids). */
export const ABILITY_LONG_IDS: Record<Ability, string> = {
  str: 'strength',
  dex: 'dexterity',
  con: 'constitution',
  int: 'intelligence',
  wis: 'wisdom',
  cha: 'charisma',
};

export function toAbility(id: string): Ability | undefined {
  const lower = id.trim().toLowerCase();
  if ((ABILITIES as readonly string[]).includes(lower)) return lower as Ability;
  const found = (Object.entries(ABILITY_LONG_IDS) as [Ability, string][]).find(([, long]) => long === lower);
  return found?.[0];
}

export type AbilityScores = Record<Ability, number>;

export function abilityMod(score: number): number {
  return Math.floor((score - 10) / 2);
}

export function proficiencyBonusForLevel(level: number): number {
  return 2 + Math.floor((Math.max(1, Math.min(20, level)) - 1) / 4);
}

export const SKILLS = [
  { id: 'acrobatics', name: 'Acrobatics', ability: 'dex' },
  { id: 'animal_handling', name: 'Animal Handling', ability: 'wis' },
  { id: 'arcana', name: 'Arcana', ability: 'int' },
  { id: 'athletics', name: 'Athletics', ability: 'str' },
  { id: 'deception', name: 'Deception', ability: 'cha' },
  { id: 'history', name: 'History', ability: 'int' },
  { id: 'insight', name: 'Insight', ability: 'wis' },
  { id: 'intimidation', name: 'Intimidation', ability: 'cha' },
  { id: 'investigation', name: 'Investigation', ability: 'int' },
  { id: 'medicine', name: 'Medicine', ability: 'wis' },
  { id: 'nature', name: 'Nature', ability: 'int' },
  { id: 'perception', name: 'Perception', ability: 'wis' },
  { id: 'performance', name: 'Performance', ability: 'cha' },
  { id: 'persuasion', name: 'Persuasion', ability: 'cha' },
  { id: 'religion', name: 'Religion', ability: 'int' },
  { id: 'sleight_of_hand', name: 'Sleight of Hand', ability: 'dex' },
  { id: 'stealth', name: 'Stealth', ability: 'dex' },
  { id: 'survival', name: 'Survival', ability: 'wis' },
] as const satisfies ReadonlyArray<{ id: string; name: string; ability: Ability }>;

export type SkillId = (typeof SKILLS)[number]['id'];
export const SKILL_IDS = SKILLS.map((s) => s.id) as SkillId[];

export function skillById(id: string) {
  return SKILLS.find((s) => s.id === id);
}

export function toSkill(id: string): SkillId | undefined {
  const norm = id.trim().toLowerCase().replace(/[\s-]+/g, '_');
  return SKILLS.find((s) => s.id === norm)?.id;
}

export const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8] as const;
export const POINT_BUY_BUDGET = 27;
export const POINT_BUY_COSTS: Record<number, number> = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
