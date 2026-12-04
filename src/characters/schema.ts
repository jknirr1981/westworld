import { z } from 'zod';
import { ABILITIES, SKILL_IDS } from './data/abilities.js';
import { GameError } from '../backend/types.js';

const abilityEnum = z.enum(ABILITIES);
const skillEnum = z.enum(SKILL_IDS as [string, ...string[]]);
const score = z.number().int().min(3).max(20);

export const abilityScoresSchema = z.object({
  str: score,
  dex: score,
  con: score,
  int: score,
  wis: score,
  cha: score,
});

export const characterChoicesSchema = z.object({
  name: z.string().trim().min(1, 'Character name is required').max(60),
  raceId: z.string().min(1),
  subraceId: z.string().min(1).nullable().optional(),
  classId: z.string().min(1),
  backgroundId: z.string().min(1).default('acolyte'),
  abilityMethod: z.enum(['roll', 'standard_array', 'point_buy']),
  baseAbilities: abilityScoresSchema,
  rollSetId: z.string().min(1).optional(),
  racialAbilityChoices: z.array(abilityEnum).optional(),
  racialSkillChoices: z.array(skillEnum).optional(),
  draconicAncestry: z.string().optional(),
  classSkills: z.array(skillEnum).default([]),
  backgroundSkills: z.array(skillEnum).optional(),
  expertise: z.array(z.string()).optional(),
  fightingStyle: z.string().optional(),
  equipment: z.record(z.string(), z.string()).optional(),
  cantrips: z.array(z.string()).default([]),
  spells: z.array(z.string()).default([]),
  racialCantrip: z.string().optional(),
  alignment: z.string().max(40).optional(),
  appearance: z.string().max(1000).optional(),
  description: z.string().max(1000).optional(),
  backstory: z.string().max(4000).optional(),
});

export type CharacterChoicesInput = z.input<typeof characterChoicesSchema>;
export type CharacterChoices = z.output<typeof characterChoicesSchema>;

export const levelUpSchema = z.object({
  hpMethod: z.enum(['roll', 'average']).default('average'),
  asi: z.partialRecord(abilityEnum, z.number().int().min(1).max(2)).optional(),
  expertise: z.array(z.string()).optional(),
  bonusSkills: z.array(skillEnum).optional(),
  fightingStyle: z.string().optional(),
  cantrips: z.array(z.string()).optional(),
  spells: z.array(z.string()).optional(),
});

export type LevelUpInput = z.input<typeof levelUpSchema>;
export type LevelUpChoices = z.output<typeof levelUpSchema>;

export const ROLL_KINDS = [
  'ability',
  'save',
  'skill',
  'initiative',
  'attack',
  'damage',
  'spell_attack',
  'spell_damage',
  'spell_heal',
] as const;

export const rollRequestSchema = z.object({
  kind: z.enum(ROLL_KINDS),
  key: z.string().optional(),
  mode: z.enum(['normal', 'advantage', 'disadvantage']).default('normal'),
  crit: z.boolean().optional(),
  dc: z.number().int().positive().optional(),
});

export type RollRequestInput = z.input<typeof rollRequestSchema>;
export type RollRequest = z.output<typeof rollRequestSchema>;

export function parseWith<T extends z.ZodTypeAny>(schema: T, raw: unknown, what: string): z.output<T> {
  const parsed = schema.safeParse(raw ?? {});
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    const where = first?.path?.length ? ` (${first.path.join('.')})` : '';
    throw new GameError('VALIDATION_FAILED', `Invalid ${what}: ${first?.message ?? 'bad input'}${where}`, parsed.error.issues);
  }
  return parsed.data;
}
