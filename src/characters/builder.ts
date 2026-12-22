/**
 * Character builder: ability generation, validation of every choice, derived
 * sheet math, level-up, and roll plans. Pure functions — no database access.
 * Mechanics follow SRD 5.1 (CC-BY-4.0); see ./attribution.ts.
 */
import { rollDice, type AdvantageMode, type Rng } from '../dice/index.js';
import { GameError } from '../backend/types.js';
import {
  ABILITIES,
  ABILITY_NAMES,
  POINT_BUY_BUDGET,
  POINT_BUY_COSTS,
  SKILLS,
  STANDARD_ARRAY,
  abilityMod,
  proficiencyBonusForLevel,
  type Ability,
  type AbilityScores,
  type SkillId,
} from './data/abilities.js';
import {
  ARMOR,
  GEAR,
  armorById,
  armorByName,
  weaponById,
  weaponByName,
  type ArmorData,
  type WeaponData,
} from './data/equipment.js';
import { DRACONIC_ANCESTRIES, raceById, racesForGenre, type RaceData, type SubraceData } from './data/races.js';
import { backgroundById } from './data/backgrounds.js';
import {
  FIGHTING_STYLES,
  classById,
  featuresUpTo,
  martialArtsDie,
  maxSpellLevelFor,
  monkSpeedBonus,
  rageDamage,
  sneakAttackDice,
  spellSlotsFor,
  type ClassData,
  type ItemRef,
} from './data/classes.js';
import { SPELLS, cantripDiceMultiplier, spellById, type SpellData } from './data/spells.js';
import { SRD_ATTRIBUTION } from './attribution.js';
import { armorDisplayName, weaponDisplayName, type GenreId, type GenreProfile } from './archetypes.js';
import type { CharacterChoices, LevelUpChoices, RollRequest } from './schema.js';

export const RULES_VERSION = 'srd-5.1';

function fail(message: string, details?: unknown): never {
  throw new GameError('VALIDATION_FAILED', message, details);
}

// ---------------------------------------------------------------- abilities

export interface AbilityRollDetail {
  dice: number[];
  dropped: number;
  total: number;
}

export interface AbilityRollSet {
  sets: AbilityRollDetail[];
  values: number[];
}

/** Roll 4d6 and drop the lowest die, six times. */
export function rollAbilitySet(rng: Rng): AbilityRollSet {
  const sets: AbilityRollDetail[] = [];
  for (let i = 0; i < 6; i++) {
    const dice = rollDice(4, 6, 0, rng).rolls.map((r) => r.value);
    const dropped = Math.min(...dice);
    const total = dice.reduce((a, b) => a + b, 0) - dropped;
    sets.push({ dice, dropped, total });
  }
  return { sets, values: sets.map((s) => s.total) };
}

export function pointBuyTotal(scores: AbilityScores): number {
  let total = 0;
  for (const a of ABILITIES) {
    const cost = POINT_BUY_COSTS[scores[a]];
    if (cost === undefined) fail(`Point buy only allows scores from 8 to 15 (${ABILITY_NAMES[a]} is ${scores[a]})`);
    total += cost;
  }
  return total;
}

const sortNum = (xs: number[]) => [...xs].sort((a, b) => a - b);

export function validateBaseAbilities(
  method: CharacterChoices['abilityMethod'],
  scores: AbilityScores,
  rolledValues?: number[],
): void {
  const values = ABILITIES.map((a) => scores[a]);
  if (method === 'standard_array') {
    if (sortNum(values).join(',') !== sortNum([...STANDARD_ARRAY]).join(',')) {
      fail(`Standard array scores must be exactly ${STANDARD_ARRAY.join(', ')} assigned to the six abilities`, { values });
    }
  } else if (method === 'point_buy') {
    const spent = pointBuyTotal(scores);
    if (spent > POINT_BUY_BUDGET) fail(`Point buy spent ${spent} points; the budget is ${POINT_BUY_BUDGET}`, { spent });
  } else {
    if (!rolledValues || rolledValues.length !== 6) fail('Rolled abilities need a roll set from the server (roll first)');
    if (sortNum(values).join(',') !== sortNum(rolledValues).join(',')) {
      fail(`Assigned scores must use exactly the rolled values: ${rolledValues.join(', ')}`, { values, rolledValues });
    }
  }
}

// ---------------------------------------------------------------- state

export interface HitPointEntry {
  level: number;
  method: 'max' | 'roll' | 'average';
  die: number;
  value: number;
}

export interface CharacterSheetState {
  rules: typeof RULES_VERSION;
  genreId: GenreId;
  archetypeName: string;
  name: string;
  raceId: string;
  subraceId: string | null;
  classId: string;
  backgroundId: string;
  level: number;
  abilityMethod: CharacterChoices['abilityMethod'];
  baseAbilities: AbilityScores;
  rollSetId?: string;
  rolledValues?: number[];
  racialAbilityChoices: Ability[];
  racialSkillChoices: SkillId[];
  draconicAncestry?: string;
  classSkills: SkillId[];
  backgroundSkills: SkillId[];
  bonusSkills: SkillId[];
  expertise: string[];
  fightingStyles: string[];
  equipmentChoices: Record<string, string>;
  cantrips: string[];
  spells: string[];
  racialCantrip?: string;
  asi: Array<{ level: number; increases: Partial<Record<Ability, number>> }>;
  hitPoints: HitPointEntry[];
  alignment: string;
  appearance: string;
  description: string;
  backstory: string;
}

export interface GrantItem {
  key: string;
  name: string;
  description: string;
  categoryId: string;
  quantity: number;
  equip: boolean;
  properties: Record<string, unknown>;
}

export interface SheetInventoryItem {
  id: string;
  name: string;
  quantity: number;
  equipped: boolean;
  categoryId?: string;
  properties: Record<string, unknown>;
}

function requireClass(id: string): ClassData {
  const cls = classById(id);
  if (!cls) fail(`Unknown class '${id}'`);
  return cls;
}

function requireRace(id: string, genre: GenreId): RaceData {
  const race = raceById(id);
  if (!race) fail(`Unknown race '${id}'`);
  if (!racesForGenre(genre).some((r) => r.id === id)) fail(`${race.name} is not available in this genre`);
  return race;
}

function subraceOf(race: RaceData, subraceId: string | null | undefined): SubraceData | null {
  if (race.subraces.length === 0) {
    if (subraceId) fail(`${race.name} has no subraces`);
    return null;
  }
  const id = subraceId ?? (race.subraces.length === 1 ? race.subraces[0]!.id : undefined);
  const sub = race.subraces.find((s) => s.id === id);
  if (!sub) fail(`Pick a subrace for ${race.name}: ${race.subraces.map((s) => s.id).join(', ')}`);
  return sub;
}

function distinct<T>(xs: T[], what: string): void {
  if (new Set(xs).size !== xs.length) fail(`Duplicate ${what} picked`);
}

export function racialBonuses(state: Pick<CharacterSheetState, 'raceId' | 'subraceId' | 'racialAbilityChoices'>): Partial<AbilityScores> {
  const race = raceById(state.raceId);
  const out: Partial<AbilityScores> = {};
  if (!race) return out;
  const add = (a: Ability, n: number) => (out[a] = (out[a] ?? 0) + n);
  for (const [a, n] of Object.entries(race.abilityBonuses)) add(a as Ability, n!);
  const sub = race.subraces.find((s) => s.id === state.subraceId);
  if (sub) for (const [a, n] of Object.entries(sub.abilityBonuses)) add(a as Ability, n!);
  if (race.abilityChoice) for (const a of state.racialAbilityChoices) add(a, race.abilityChoice.amount);
  return out;
}

export function finalAbilities(state: CharacterSheetState): AbilityScores {
  const bonuses = racialBonuses(state);
  const out = {} as AbilityScores;
  for (const a of ABILITIES) {
    let v = state.baseAbilities[a] + (bonuses[a] ?? 0);
    for (const step of state.asi) v += step.increases[a] ?? 0;
    out[a] = Math.min(20, v);
  }
  if (state.classId === 'barbarian' && state.level >= 20) {
    out.str = Math.min(24, out.str + 4);
    out.con = Math.min(24, out.con + 4);
  }
  return out;
}

function fixedSkills(state: Pick<CharacterSheetState, 'raceId' | 'subraceId' | 'backgroundId'>): SkillId[] {
  const race = raceById(state.raceId);
  const sub = race?.subraces.find((s) => s.id === state.subraceId);
  const bg = backgroundById(state.backgroundId);
  return [...(race?.skillProficiencies ?? []), ...(sub?.skillProficiencies ?? []), ...(bg?.skillProficiencies ?? [])];
}

export function skillProficiencies(state: CharacterSheetState): Set<SkillId> {
  return new Set<SkillId>([
    ...fixedSkills(state),
    ...state.racialSkillChoices,
    ...state.backgroundSkills,
    ...state.classSkills,
    ...state.bonusSkills,
  ]);
}

function spellLimitFor(cls: ClassData, level: number, abilities: AbilityScores): number {
  const sc = cls.spellcasting;
  if (!sc || level < sc.startsAt) return 0;
  if (sc.style === 'known') return sc.spellsKnown?.[level - 1] ?? 0;
  const mod = abilityMod(abilities[sc.ability]);
  const base = sc.type === 'half' ? Math.floor(level / 2) : level;
  return Math.max(1, mod + base);
}

function cantripLimitFor(cls: ClassData, level: number): number {
  return cls.spellcasting?.cantripsKnown?.[level - 1] ?? 0;
}

function choosableSpellIds(cls: ClassData, level: number): Set<string> {
  const ids = new Set<string>();
  const max = maxSpellLevelFor(cls, level);
  for (const sp of allSpellsFor(cls.id)) if (sp.level >= 1 && sp.level <= max) ids.add(sp.id);
  for (const extra of cls.spellcasting?.expandedList ?? []) {
    if (level >= extra.level) for (const id of extra.spells) if ((spellById(id)?.level ?? 99) <= max) ids.add(id);
  }
  return ids;
}

function allSpellsFor(classId: string): SpellData[] {
  return SPELL_INDEX.get(classId) ?? [];
}

const SPELL_INDEX = new Map<string, SpellData[]>();
for (const sp of SPELLS) {
  for (const c of sp.classes) {
    if (!SPELL_INDEX.has(c)) SPELL_INDEX.set(c, []);
    SPELL_INDEX.get(c)!.push(sp);
  }
}

function subclassSpellIds(cls: ClassData, level: number): string[] {
  return (cls.spellcasting?.subclassSpells ?? []).filter((x) => level >= x.level).flatMap((x) => x.spells);
}

function validateSpellPicks(
  cls: ClassData,
  level: number,
  abilities: AbilityScores,
  cantrips: string[],
  spells: string[],
): void {
  distinct(cantrips, 'cantrip');
  distinct(spells, 'spell');
  const sc = cls.spellcasting;
  const cantripLimit = cantripLimitFor(cls, level);
  if (cantrips.length > cantripLimit) {
    fail(cantripLimit === 0 ? `${cls.name}s do not know cantrips` : `${cls.name} level ${level} knows at most ${cantripLimit} cantrips`);
  }
  for (const id of cantrips) {
    const sp = spellById(id);
    if (!sp || sp.level !== 0 || !sp.classes.includes(cls.id)) fail(`'${id}' is not a ${cls.name} cantrip`);
  }
  const limit = spellLimitFor(cls, level, abilities);
  if (!sc || level < sc.startsAt) {
    if (spells.length) fail(`${cls.name}s cannot cast spells until level ${sc?.startsAt ?? '—'}`);
    return;
  }
  const always = new Set(subclassSpellIds(cls, level));
  const counted = spells.filter((id) => !always.has(id));
  if (counted.length > limit) fail(`${cls.name} level ${level} can have at most ${limit} spells ${sc.style === 'known' ? 'known' : 'prepared'}`);
  const allowed = choosableSpellIds(cls, level);
  const max = maxSpellLevelFor(cls, level);
  for (const id of spells) {
    const sp = spellById(id);
    if (!sp) fail(`Unknown spell '${id}'`);
    if (sp.level === 0) fail(`'${sp.name}' is a cantrip; list it under cantrips`);
    if (sp.level > max) fail(`'${sp.name}' is level ${sp.level}; a level ${level} ${cls.name} can cast up to level ${max}`);
    if (!allowed.has(id) && !always.has(id)) fail(`'${sp.name}' is not on the ${cls.name} spell list`);
  }
}

// ---------------------------------------------------------------- creation

export interface BuildResult {
  state: CharacterSheetState;
  grants: GrantItem[];
  gold: number;
}

function itemsForRefs(refs: ItemRef[], profile: GenreProfile, keyPrefix: string): GrantItem[] {
  return refs.map((ref, i) => grantFor(ref, profile, `${keyPrefix}:${i}`));
}

export function grantFor(ref: ItemRef, profile: GenreProfile, key: string): GrantItem {
  const quantity = ref.quantity ?? 1;
  if ('weapon' in ref) {
    const w = weaponById(ref.weapon)!;
    const props = [
      ...w.properties.map((p) => p.replace('_', '-')),
      w.versatileDice ? `versatile ${w.versatileDice}` : '',
      w.range ? `range ${w.range}` : '',
    ].filter(Boolean);
    return {
      key,
      name: weaponDisplayName(profile, w),
      description: `${w.category === 'simple' ? 'Simple' : 'Martial'} ${w.kind} weapon (SRD ${w.name}): ${w.damageDice} ${w.damageType}${props.length ? '; ' + props.join(', ') : ''}.`,
      categoryId: w.kind === 'ranged' ? profile.categories.rangedWeapon : profile.categories.meleeWeapon,
      quantity,
      equip: false,
      properties: {
        srdWeaponId: w.id,
        damageDice: w.damageDice,
        damageType: profile.damageType(w),
        ranged: w.kind === 'ranged',
        stackable: false,
        weight: w.weight,
      },
    };
  }
  if ('armor' in ref) {
    const a = armorById(ref.armor)!;
    const ac =
      a.category === 'shield'
        ? '+2 AC'
        : `AC ${a.baseAc}${a.dexCap === null ? ' + Dex' : a.dexCap > 0 ? ` + Dex (max ${a.dexCap})` : ''}`;
    return {
      key,
      name: armorDisplayName(profile, a),
      description: `${a.category === 'shield' ? 'Shield' : `${a.category[0]!.toUpperCase()}${a.category.slice(1)} armor`} (SRD ${a.name}): ${ac}${a.strengthReq ? `, Str ${a.strengthReq}` : ''}${a.stealthDisadvantage ? ', stealth disadvantage' : ''}.`,
      categoryId: profile.categories.armor,
      quantity,
      equip: true,
      properties: { srdArmorId: a.id, stackable: false, weight: a.weight },
    };
  }
  const g = GEAR[ref.gear]!;
  const isHealing = g.heal !== undefined;
  return {
    key,
    name: profile.gearNames[g.id] ?? g.name,
    description: g.description,
    categoryId: isHealing ? profile.categories.healing : profile.categories.gear,
    quantity: ref.quantity ?? g.quantity ?? 1,
    equip: false,
    properties: isHealing ? { srdGearId: g.id, onUse: { consume: true, heal: g.heal } } : { srdGearId: g.id },
  };
}

export function buildCharacter(
  choices: CharacterChoices,
  ctx: { profile: GenreProfile; rolledValues?: number[] },
): BuildResult {
  const genre = ctx.profile.id;
  const cls = requireClass(choices.classId);
  const race = requireRace(choices.raceId, genre);
  const sub = subraceOf(race, choices.subraceId);
  const bg = backgroundById(choices.backgroundId);
  if (!bg) fail(`Unknown background '${choices.backgroundId}'`);

  validateBaseAbilities(choices.abilityMethod, choices.baseAbilities, ctx.rolledValues);

  // Racial ability choices
  const racialAbilityChoices = choices.racialAbilityChoices ?? [];
  if (race.abilityChoice) {
    distinct(racialAbilityChoices, 'racial ability');
    if (racialAbilityChoices.length !== race.abilityChoice.count) {
      fail(`${race.name} picks ${race.abilityChoice.count} different abilities for +${race.abilityChoice.amount}`);
    }
    for (const a of racialAbilityChoices) {
      if (race.abilityChoice.exclude.includes(a)) fail(`${race.name} cannot put the bonus into ${ABILITY_NAMES[a]}`);
    }
  } else if (racialAbilityChoices.length) {
    fail(`${race.name} has fixed ability bonuses`);
  }

  // Skills
  const fixed = fixedSkills({ raceId: race.id, subraceId: sub?.id ?? null, backgroundId: bg.id });
  const racialSkillChoices = (choices.racialSkillChoices ?? []) as SkillId[];
  if (race.skillChoice) {
    distinct(racialSkillChoices, 'racial skill');
    if (racialSkillChoices.length !== race.skillChoice.count) fail(`${race.name} picks ${race.skillChoice.count} bonus skill(s)`);
  } else if (racialSkillChoices.length) {
    fail(`${race.name} does not pick bonus skills`);
  }
  let backgroundSkills: SkillId[] = [];
  if (bg.skillChoice) {
    backgroundSkills = (choices.backgroundSkills ?? []) as SkillId[];
    distinct(backgroundSkills, 'background skill');
    if (backgroundSkills.length !== bg.skillChoice) fail(`${bg.name} picks ${bg.skillChoice} skills`);
  } else if (choices.backgroundSkills?.length) {
    fail(`${bg.name} has fixed skills (${bg.skillProficiencies.join(', ')})`);
  }
  const classSkills = choices.classSkills as SkillId[];
  distinct(classSkills, 'class skill');
  if (classSkills.length !== cls.skillChoices.count) {
    fail(`${cls.name} picks exactly ${cls.skillChoices.count} class skills`, { picked: classSkills });
  }
  for (const s of classSkills) {
    if (!cls.skillChoices.from.includes(s)) fail(`'${s}' is not a ${cls.name} skill option`);
  }
  const before = [...fixed, ...racialSkillChoices, ...backgroundSkills];
  const overlap = [...classSkills, ...racialSkillChoices, ...backgroundSkills].filter(
    (s, i, all) => all.indexOf(s) !== i || fixed.includes(s),
  );
  if (overlap.length) fail(`Already proficient in ${overlap.join(', ')}; pick a different skill`);
  void before;

  // Ancestry
  let draconicAncestry: string | undefined;
  if (race.draconicAncestry || cls.id === 'sorcerer') {
    draconicAncestry = choices.draconicAncestry ?? (cls.id === 'sorcerer' && !race.draconicAncestry ? 'red' : undefined);
    if (!draconicAncestry || !DRACONIC_ANCESTRIES.some((d) => d.id === draconicAncestry)) {
      fail(`Pick a draconic ancestry: ${DRACONIC_ANCESTRIES.map((d) => d.id).join(', ')}`);
    }
  }

  // Racial cantrip (High Elf)
  let racialCantrip: string | undefined;
  if (sub?.cantripChoiceFromClass) {
    racialCantrip = choices.racialCantrip;
    const sp = racialCantrip ? spellById(racialCantrip) : undefined;
    if (!sp || sp.level !== 0 || !sp.classes.includes(sub.cantripChoiceFromClass)) {
      fail(`${sub.name} picks one ${sub.cantripChoiceFromClass} cantrip`);
    }
  } else if (choices.racialCantrip) {
    fail('Only High Elves pick a racial cantrip');
  }

  const state: CharacterSheetState = {
    rules: RULES_VERSION,
    genreId: genre,
    archetypeName: ctx.profile.archetypes[cls.id]?.name ?? cls.name,
    name: choices.name.trim(),
    raceId: race.id,
    subraceId: sub?.id ?? null,
    classId: cls.id,
    backgroundId: bg.id,
    level: 1,
    abilityMethod: choices.abilityMethod,
    baseAbilities: { ...choices.baseAbilities },
    rollSetId: choices.rollSetId,
    rolledValues: ctx.rolledValues,
    racialAbilityChoices,
    racialSkillChoices: racialSkillChoices as SkillId[],
    draconicAncestry,
    classSkills,
    backgroundSkills,
    bonusSkills: [],
    expertise: [],
    fightingStyles: [],
    equipmentChoices: {},
    cantrips: choices.cantrips,
    spells: choices.spells,
    racialCantrip,
    asi: [],
    hitPoints: [{ level: 1, method: 'max', die: cls.hitDie, value: cls.hitDie }],
    alignment: choices.alignment?.trim() ?? '',
    appearance: choices.appearance?.trim() ?? '',
    description: choices.description?.trim() ?? '',
    backstory: choices.backstory?.trim() ?? '',
  };

  // Expertise (Rogue at 1)
  const expertise = choices.expertise ?? [];
  validateExpertise(state, cls, 1, expertise);
  state.expertise = expertise;

  // Fighting style (Fighter at 1)
  if (cls.fightingStyleLevel === 1) {
    if (!choices.fightingStyle || !cls.fightingStyles?.includes(choices.fightingStyle)) {
      fail(`Pick a fighting style: ${cls.fightingStyles?.join(', ')}`);
    }
    state.fightingStyles = [choices.fightingStyle];
  } else if (choices.fightingStyle) {
    fail(`${cls.name}s do not pick a fighting style at level 1`);
  }

  // Spells
  const abilities = finalAbilities(state);
  validateSpellPicks(cls, 1, abilities, state.cantrips, state.spells);
  if (racialCantrip && state.cantrips.includes(racialCantrip)) {
    fail(`'${spellById(racialCantrip)?.name ?? racialCantrip}' is already your High Elf bonus cantrip; pick a different class cantrip`);
  }

  // Equipment
  const grants: GrantItem[] = itemsForRefs(cls.equipment.fixed, ctx.profile, 'fixed');
  let firstWeaponMarked = false;
  for (const choice of cls.equipment.choices) {
    const optionId = choices.equipment?.[choice.id] ?? choice.options[0]!.id;
    const option = choice.options.find((o) => o.id === optionId);
    if (!option) fail(`'${optionId}' is not an option for ${choice.label}`, { options: choice.options.map((o) => o.id) });
    state.equipmentChoices[choice.id] = option.id;
    const items = itemsForRefs(option.items, ctx.profile, `choice:${choice.id}`);
    for (const g of items) {
      if (!firstWeaponMarked && g.properties.srdWeaponId) {
        g.equip = true;
        firstWeaponMarked = true;
      }
    }
    grants.push(...items);
  }
  for (const key of Object.keys(choices.equipment ?? {})) {
    if (!cls.equipment.choices.some((c) => c.id === key)) fail(`Unknown equipment choice '${key}' for ${cls.name}`);
  }
  if (!firstWeaponMarked) {
    const w = grants.find((g) => g.properties.srdWeaponId);
    if (w) w.equip = true;
  }
  // Only one body armor equipped.
  let bodyEquipped = false;
  for (const g of grants) {
    const a = armorById(g.properties.srdArmorId as string | undefined);
    if (a && a.category !== 'shield') {
      g.equip = !bodyEquipped;
      bodyEquipped = true;
    }
  }
  bg.equipment.forEach((e, i) => grants.push(grantFor({ gear: e.gearId, quantity: e.quantity }, ctx.profile, `bg:${i}`)));
  return { state, grants, gold: cls.startingGold + bg.gold };
}

function validateExpertise(state: CharacterSheetState, cls: ClassData, level: number, picks: string[]): void {
  const due = cls.expertiseLevels?.includes(level) ?? false;
  if (!due) {
    if (picks.length) fail(`${cls.name} does not gain Expertise at level ${level}`);
    return;
  }
  distinct(picks, 'expertise');
  if (picks.length !== 2) fail(`Pick exactly 2 skills for Expertise`);
  const prof = skillProficiencies(state);
  for (const p of picks) {
    if (state.expertise.includes(p)) fail(`Already have Expertise in ${p}`);
    if (p === 'thieves_tools' && cls.id === 'rogue') continue;
    if (!prof.has(p as SkillId)) fail(`Expertise requires proficiency in '${p}'`);
  }
}

// ---------------------------------------------------------------- derived sheet

export interface SkillView {
  id: SkillId;
  name: string;
  label: string;
  ability: Ability;
  modifier: number;
  proficient: boolean;
  expertise: boolean;
}

export interface AttackView {
  id: string;
  name: string;
  srdWeaponId?: string;
  inventoryId?: string;
  equipped: boolean;
  ability: Ability;
  proficient: boolean;
  toHit: number;
  damageDice: string;
  damageBonus: number;
  damage: string;
  damageType?: string;
  versatile?: string;
  range?: string;
  properties: string[];
  critRange: number;
  notes: string[];
}

export interface SpellView {
  id: string;
  name: string;
  level: number;
  school: string;
  summary: string;
  castingTime: string;
  range: string;
  duration: string;
  concentration: boolean;
  ritual: boolean;
  source: 'class' | 'subclass' | 'race';
  ability: Ability;
  attackBonus?: number;
  saveDc?: number;
  saveAbility?: Ability;
  damage?: string;
  damageType?: string;
  heal?: string;
}

export interface ResourceView {
  id: string;
  name: string;
  max: number | null;
  unlimited?: boolean;
  die?: string;
  recharge: string;
}

export interface CharacterSheet {
  rules: string;
  attribution: string;
  identity: {
    name: string;
    level: number;
    classId: string;
    className: string;
    archetype: string;
    archetypeDescription: string;
    subclass: string | null;
    race: string;
    subrace: string | null;
    background: string;
    genre: GenreId;
    alignment: string;
    appearance: string;
    description: string;
    backstory: string;
    size: string;
  };
  abilities: Record<Ability, { score: number; modifier: number; label: string; base: number; racial: number; save: number; saveProficient: boolean }>;
  proficiencyBonus: number;
  maxHp: number;
  hitDice: { die: string; total: number };
  armorClass: number;
  acBreakdown: string;
  initiative: number;
  speed: number;
  passivePerception: number;
  darkvision: number | null;
  skills: SkillView[];
  attacks: AttackView[];
  attacksPerAction: number;
  spellcasting: null | {
    ability: Ability;
    label: string;
    saveDc: number;
    attackBonus: number;
    style: 'known' | 'prepared';
    slots: Record<number, number>;
    maxSpellLevel: number;
    cantripsKnown: number;
    spellsLimit: number;
    cantrips: SpellView[];
    spells: SpellView[];
  };
  resources: ResourceView[];
  features: Array<{ name: string; summary: string; source: string; level?: number }>;
  proficiencies: { armor: string[]; weapons: string[]; tools: string[]; languages: string[]; savingThrows: Ability[] };
  resistances: string[];
  fightingStyles: string[];
  equipment: Array<{ id: string; name: string; quantity: number; equipped: boolean }>;
  levelUp: LevelUpPreview | null;
  warnings: string[];
}

export interface LevelUpPreview {
  nextLevel: number;
  hitDie: number;
  averageHp: number;
  asi: boolean;
  expertise: boolean;
  bonusSkills: number;
  fightingStyle: string[] | null;
  newCantrips: number;
  spellLimit: number;
  maxSpellLevel: number;
  newFeatures: Array<{ name: string; summary: string }>;
  subclassUnlocked: string | null;
}

function sign(n: number): string {
  return n >= 0 ? `+${n}` : `${n}`;
}

function formatDamage(dice: string, bonus: number): string {
  if (dice === '1d1') return `${1 + bonus}`;
  return bonus === 0 ? dice : `${dice}${sign(bonus)}`;
}

function avgDie(dice: string): number {
  const m = dice.match(/^(\d+)d(\d+)/);
  if (!m) return 0;
  return (Number(m[1]) * (Number(m[2]) + 1)) / 2;
}

function hpBonusPerLevel(state: CharacterSheetState): number {
  let bonus = 0;
  const race = raceById(state.raceId);
  bonus += race?.subraces.find((s) => s.id === state.subraceId)?.hpPerLevel ?? 0;
  const cls = classById(state.classId);
  if (cls?.id === 'sorcerer' && state.level >= cls.subclass.level) bonus += 1;
  return bonus;
}

export function maxHitPoints(state: CharacterSheetState, abilities = finalAbilities(state)): number {
  const conMod = abilityMod(abilities.con);
  const bonus = hpBonusPerLevel(state);
  return state.hitPoints.reduce((sum, hp) => sum + Math.max(1, hp.value + conMod) + bonus, 0);
}

function weaponProficient(cls: ClassData, race: RaceData | undefined, sub: SubraceData | null | undefined, w: WeaponData): boolean {
  if (cls.weaponProficiencies.categories.includes(w.category)) return true;
  if (cls.weaponProficiencies.specific.includes(w.id)) return true;
  if (race?.weaponProficiencies?.includes(w.id)) return true;
  if (sub?.weaponProficiencies?.includes(w.id)) return true;
  return false;
}

function armorProficiencies(cls: ClassData, state: CharacterSheetState): Set<string> {
  const set = new Set<string>(cls.armorProficiencies);
  if (cls.id === 'cleric' && state.level >= 1) set.add('heavy');
  return set;
}

function isMonkWeapon(w: WeaponData): boolean {
  if (w.id === 'shortsword') return true;
  return w.category === 'simple' && w.kind === 'melee' && !w.properties.includes('heavy') && !w.properties.includes('two_handed');
}

export function computeSheet(
  state: CharacterSheetState,
  inventory: SheetInventoryItem[],
  profile: GenreProfile,
): CharacterSheet {
  const cls = requireClass(state.classId);
  const race = raceById(state.raceId);
  const sub = race?.subraces.find((s) => s.id === state.subraceId) ?? null;
  const bg = backgroundById(state.backgroundId);
  const level = state.level;
  const abilities = finalAbilities(state);
  const mods = Object.fromEntries(ABILITIES.map((a) => [a, abilityMod(abilities[a])])) as Record<Ability, number>;
  const prof = proficiencyBonusForLevel(level);
  const warnings: string[] = [];
  const hasSubclass = level >= cls.subclass.level;

  // Saving throws
  const saveProfs = new Set<Ability>(cls.savingThrows);
  if (cls.id === 'monk' && level >= 14) ABILITIES.forEach((a) => saveProfs.add(a));
  if (cls.id === 'rogue' && level >= 15) saveProfs.add('wis');
  const auraBonus = cls.id === 'paladin' && level >= 6 ? Math.max(1, mods.cha) : 0;
  const racial = racialBonuses(state);
  const abilityView = Object.fromEntries(
    ABILITIES.map((a) => [
      a,
      {
        score: abilities[a],
        modifier: mods[a],
        label: profile.abilityLabels[a],
        base: state.baseAbilities[a],
        racial: racial[a] ?? 0,
        save: mods[a] + (saveProfs.has(a) ? prof : 0) + auraBonus,
        saveProficient: saveProfs.has(a),
      },
    ]),
  ) as CharacterSheet['abilities'];

  // Skills
  const profSkills = skillProficiencies(state);
  const jack = cls.id === 'bard' && level >= 2 ? Math.floor(prof / 2) : 0;
  const athlete = cls.id === 'fighter' && level >= 7 ? Math.ceil(prof / 2) : 0;
  const nonProfBonus = (ability: Ability) => Math.max(jack, ['str', 'dex', 'con'].includes(ability) ? athlete : 0);
  const skills: SkillView[] = SKILLS.map((s) => {
    const proficient = profSkills.has(s.id);
    const expertise = state.expertise.includes(s.id);
    const modifier = mods[s.ability] + (proficient ? prof * (expertise ? 2 : 1) : nonProfBonus(s.ability));
    return {
      id: s.id,
      name: s.name,
      label: profile.skillLabels[s.id] ?? s.name,
      ability: s.ability,
      modifier,
      proficient,
      expertise,
    };
  });

  // Armor class
  const armorProf = armorProficiencies(cls, state);
  const equipped = inventory.filter((i) => i.equipped);
  const armorOf = (i: SheetInventoryItem): ArmorData | undefined =>
    armorById(i.properties.srdArmorId as string | undefined) ?? armorByName(i.name);
  const bodyItem = equipped.find((i) => armorOf(i) && armorOf(i)!.category !== 'shield');
  const body = bodyItem ? armorOf(bodyItem) : undefined;
  const shieldItem = equipped.find((i) => armorOf(i)?.category === 'shield');
  const legacyBonus = equipped
    .filter((i) => !armorOf(i) && typeof i.properties.armorBonus === 'number')
    .reduce((sum, i) => sum + (i.properties.armorBonus as number), 0);
  const options: Array<{ ac: number; text: string }> = [];
  if (body) {
    const dex = body.dexCap === null ? mods.dex : Math.min(mods.dex, body.dexCap);
    options.push({ ac: body.baseAc + dex, text: `${bodyItem!.name} ${body.baseAc}${body.dexCap === 0 ? '' : ` + Dex ${sign(dex)}`}` });
    if (!armorProf.has(body.category)) warnings.push(`Not proficient with ${body.category} armor: disadvantage on Str/Dex rolls and no spellcasting.`);
  } else {
    options.push({ ac: 10 + mods.dex, text: `10 + Dex ${sign(mods.dex)}` });
    if (cls.id === 'barbarian') options.push({ ac: 10 + mods.dex + mods.con, text: `Unarmored Defense 10 + Dex ${sign(mods.dex)} + Con ${sign(mods.con)}` });
    if (cls.id === 'monk' && !shieldItem) options.push({ ac: 10 + mods.dex + mods.wis, text: `Unarmored Defense 10 + Dex ${sign(mods.dex)} + Wis ${sign(mods.wis)}` });
    if (cls.id === 'sorcerer' && hasSubclass) options.push({ ac: 13 + mods.dex, text: `Draconic Resilience 13 + Dex ${sign(mods.dex)}` });
  }
  const best = options.reduce((a, b) => (b.ac > a.ac ? b : a));
  let armorClass = best.ac;
  const acParts = [best.text];
  if (shieldItem) {
    armorClass += 2;
    acParts.push(`${shieldItem.name} +2`);
    if (!armorProf.has('shield')) warnings.push('Not proficient with shields.');
  }
  if (body && state.fightingStyles.includes('defense')) {
    armorClass += 1;
    acParts.push('Defense style +1');
  }
  if (legacyBonus) {
    armorClass += legacyBonus;
    acParts.push(`gear +${legacyBonus}`);
  }

  // Speed
  let speed = race?.speed ?? 30;
  if (body?.strengthReq && abilities.str < body.strengthReq && !race?.heavyArmorNoSpeedPenalty) {
    speed -= 10;
    warnings.push(`${bodyItem!.name} needs Strength ${body.strengthReq}: speed -10 ft.`);
  }
  if (cls.id === 'monk' && !body && !shieldItem) speed += monkSpeedBonus(level);
  if (cls.id === 'barbarian' && level >= 5 && body?.category !== 'heavy') speed += 10;

  // Attacks
  const attacks: AttackView[] = [];
  const archery = state.fightingStyles.includes('archery');
  const dueling = state.fightingStyles.includes('dueling');
  const critRange = cls.id === 'fighter' && level >= 15 ? 18 : cls.id === 'fighter' && level >= 3 ? 19 : 20;
  const classNotes = (w: { kind: 'melee' | 'ranged'; finesse: boolean }) => {
    const notes: string[] = [];
    if (cls.id === 'barbarian' && w.kind === 'melee') notes.push(`+${rageDamage(level)} damage while raging (Str attacks)`);
    if (cls.id === 'rogue' && (w.finesse || w.kind === 'ranged')) notes.push(`Sneak Attack +${sneakAttackDice(level)} once per turn`);
    if (cls.id === 'paladin' && level >= 2 && w.kind === 'melee') notes.push('Divine Smite: spend a slot for +2d8 radiant');
    if (cls.id === 'paladin' && level >= 11 && w.kind === 'melee') notes.push('Improved Divine Smite +1d8 radiant');
    if (state.fightingStyles.includes('great_weapon_fighting') && w.kind === 'melee') notes.push('Great Weapon Fighting: reroll 1s and 2s (two-handed)');
    return notes;
  };
  for (const item of inventory) {
    const w = weaponById(item.properties.srdWeaponId as string | undefined) ?? weaponByName(item.name);
    if (w) {
      const finesse = w.properties.includes('finesse');
      const monkOk = cls.id === 'monk' && isMonkWeapon(w);
      let ability: Ability = w.kind === 'ranged' ? 'dex' : 'str';
      if (finesse || monkOk) ability = mods.dex > mods.str ? 'dex' : 'str';
      const proficient = weaponProficient(cls, race, sub, w);
      let dice = w.damageDice;
      if (monkOk && avgDie(martialArtsDie(level)) > avgDie(dice)) dice = martialArtsDie(level);
      const toHit = mods[ability] + (proficient ? prof : 0) + (archery && w.kind === 'ranged' ? 2 : 0);
      const twoHanded = w.properties.includes('two_handed');
      const bonus = mods[ability] + (dueling && w.kind === 'melee' && !twoHanded ? 2 : 0);
      const damageType = (item.properties.damageType as string | undefined) ?? profile.damageType(w) ?? w.damageType;
      attacks.push({
        id: item.id,
        name: item.name,
        srdWeaponId: w.id,
        inventoryId: item.id,
        equipped: item.equipped,
        ability,
        proficient,
        toHit,
        damageDice: dice,
        damageBonus: bonus,
        damage: formatDamage(dice, bonus),
        damageType,
        versatile: w.versatileDice ? formatDamage(w.versatileDice, mods[ability]) : undefined,
        range: w.range,
        properties: w.properties,
        critRange,
        notes: [...(proficient ? [] : ['Not proficient: no proficiency bonus to hit']), ...classNotes({ kind: w.kind, finesse })],
      });
    } else if (typeof item.properties.damageDice === 'string') {
      const ranged = !!item.properties.ranged;
      const ability: Ability = ranged ? 'dex' : 'str';
      const proficient = item.properties.proficient !== false;
      const dice = item.properties.damageDice as string;
      const bonus = mods[ability] + (typeof item.properties.damageBonus === 'number' ? item.properties.damageBonus : 0);
      attacks.push({
        id: item.id,
        name: item.name,
        inventoryId: item.id,
        equipped: item.equipped,
        ability,
        proficient,
        toHit: mods[ability] + (proficient ? prof : 0) + (archery && ranged ? 2 : 0),
        damageDice: dice,
        damageBonus: bonus,
        damage: formatDamage(dice, bonus),
        damageType: item.properties.damageType as string | undefined,
        properties: ranged ? ['ranged'] : [],
        critRange,
        notes: classNotes({ kind: ranged ? 'ranged' : 'melee', finesse: false }),
      });
    }
  }
  attacks.sort((a, b) => Number(b.equipped) - Number(a.equipped));
  {
    const monk = cls.id === 'monk';
    const ability: Ability = monk && mods.dex > mods.str ? 'dex' : 'str';
    const dice = monk ? martialArtsDie(level) : '1d1';
    attacks.push({
      id: 'unarmed',
      name: 'Unarmed strike',
      equipped: true,
      ability,
      proficient: true,
      toHit: mods[ability] + prof,
      damageDice: dice,
      damageBonus: mods[ability],
      damage: formatDamage(dice, mods[ability]),
      damageType: profile.id === 'spy' ? 'unarmed' : profile.damageType({ kind: 'melee', damageType: 'bludgeoning' } as WeaponData),
      properties: [],
      critRange,
      notes: monk ? ['Martial Arts: bonus-action unarmed strike after attacking'] : [],
    });
  }

  // Spellcasting
  let spellcasting: CharacterSheet['spellcasting'] = null;
  const spellView = (sp: SpellData, ability: Ability, source: SpellView['source']): SpellView => {
    const mod = mods[ability];
    const view: SpellView = {
      id: sp.id,
      name: sp.name,
      level: sp.level,
      school: sp.school,
      summary: sp.summary,
      castingTime: sp.castingTime,
      range: sp.range,
      duration: sp.duration,
      concentration: !!sp.concentration,
      ritual: !!sp.ritual,
      source,
      ability,
    };
    if (sp.attack) view.attackBonus = prof + mod;
    if (sp.save) {
      view.saveDc = 8 + prof + mod;
      view.saveAbility = sp.save;
    }
    if (sp.damage) {
      view.damage = spellDamageNotation(sp, level, mod);
      view.damageType = sp.damage.type;
    }
    if (sp.heal) view.heal = spellHealNotation(sp, mod, cls.id === 'cleric' && hasSubclass);
    return view;
  };
  const sc = cls.spellcasting;
  const racialSpells = (race?.racialSpells ?? []).filter((r) => level >= r.level);
  if (sc && level >= sc.startsAt) {
    const mod = mods[sc.ability];
    const always = subclassSpellIds(cls, level);
    const spells = [
      ...always.map((id) => spellById(id)).filter(Boolean).map((sp) => spellView(sp!, sc.ability, 'subclass')),
      ...state.spells.filter((id) => !always.includes(id)).map((id) => spellById(id)).filter(Boolean).map((sp) => spellView(sp!, sc.ability, 'class')),
      ...racialSpells.map((r) => spellById(r.spellId)).filter((sp) => sp && sp.level > 0).map((sp) => spellView(sp!, 'cha', 'race')),
    ].sort((a, b) => a.level - b.level || a.name.localeCompare(b.name));
    const cantrips = [
      ...state.cantrips.map((id) => spellById(id)).filter(Boolean).map((sp) => spellView(sp!, sc.ability, 'class')),
      ...(state.racialCantrip ? [spellView(spellById(state.racialCantrip)!, sub?.cantripAbility ?? 'int', 'race')] : []),
      ...racialSpells.map((r) => spellById(r.spellId)).filter((sp) => sp && sp.level === 0).map((sp) => spellView(sp!, 'cha', 'race')),
    ];
    spellcasting = {
      ability: sc.ability,
      label: profile.powersLabel,
      saveDc: 8 + prof + mod,
      attackBonus: prof + mod,
      style: sc.style,
      slots: spellSlotsFor(cls, level),
      maxSpellLevel: maxSpellLevelFor(cls, level),
      cantripsKnown: cantripLimitFor(cls, level),
      spellsLimit: spellLimitFor(cls, level, abilities),
      cantrips,
      spells,
    };
  } else if (state.racialCantrip || racialSpells.length) {
    const ability: Ability = state.racialCantrip ? (sub?.cantripAbility ?? 'int') : 'cha';
    spellcasting = {
      ability,
      label: profile.powersLabel,
      saveDc: 8 + prof + mods[ability],
      attackBonus: prof + mods[ability],
      style: 'known',
      slots: {},
      maxSpellLevel: 0,
      cantripsKnown: 0,
      spellsLimit: 0,
      cantrips: [
        ...(state.racialCantrip ? [spellView(spellById(state.racialCantrip)!, ability, 'race')] : []),
        ...racialSpells.map((r) => spellById(r.spellId)).filter((sp) => sp && sp.level === 0).map((sp) => spellView(sp!, 'cha', 'race')),
      ],
      spells: racialSpells.map((r) => spellById(r.spellId)).filter((sp) => sp && sp.level > 0).map((sp) => spellView(sp!, 'cha', 'race')),
    };
  }

  // Resources
  const resources: ResourceView[] = [];
  for (const r of cls.resources) {
    let max: number | null = 0;
    let unlimited = false;
    if (r.byLevel) {
      const v = r.byLevel[level - 1] ?? 0;
      if (v === -1) {
        unlimited = true;
        max = null;
      } else max = v;
    } else if (r.formula === 'cha_mod') max = Math.max(1, mods.cha);
    else if (r.formula === 'level') max = level;
    else if (r.formula === 'level_x5') max = level * 5;
    else if (r.formula === 'level_from_2') max = level >= 2 ? level : 0;
    if (!unlimited && !max) continue;
    resources.push({
      id: r.id,
      name: r.name,
      max,
      unlimited: unlimited || undefined,
      die: r.dieByLevel?.[level - 1] || undefined,
      recharge: r.id === 'bardic_inspiration' && level >= 5 ? 'short_or_long' : r.recharge,
    });
  }
  if (race?.draconicAncestry) {
    const dice = level >= 16 ? '5d6' : level >= 11 ? '4d6' : level >= 6 ? '3d6' : '2d6';
    resources.push({ id: 'breath_weapon', name: 'Breath Weapon', max: 1, die: dice, recharge: 'short_or_long' });
  }

  // Features
  const features: CharacterSheet['features'] = [];
  for (const t of race?.traits ?? []) features.push({ ...t, source: race!.name });
  for (const t of sub?.traits ?? []) features.push({ ...t, source: sub!.name });
  if (bg) features.push({ ...bg.feature, source: `${bg.name} background` });
  for (const feat of featuresUpTo(cls, level)) {
    features.push({
      name: feat.name,
      summary: feat.summary,
      source: feat.subclass ? cls.subclass.name : cls.name,
      level: feat.level,
    });
  }
  for (const fs of state.fightingStyles) features.push({ name: 'Fighting Style', summary: FIGHTING_STYLES[fs] ?? fs, source: cls.name });
  if (state.draconicAncestry) {
    const d = DRACONIC_ANCESTRIES.find((x) => x.id === state.draconicAncestry);
    if (d) features.push({ name: `${d.name} ancestry`, summary: `${d.damageType} damage${race?.draconicAncestry ? `; breath: ${d.breath}` : ''}.`, source: race?.draconicAncestry ? race.name : cls.subclass.name });
  }

  const resistances = [...(race?.resistances ?? [])];
  if (race?.draconicAncestry && state.draconicAncestry) {
    const d = DRACONIC_ANCESTRIES.find((x) => x.id === state.draconicAncestry);
    if (d) resistances.push(d.damageType);
  }

  const weaponProfs = [
    ...cls.weaponProficiencies.categories.map((c) => `${c} weapons`),
    ...cls.weaponProficiencies.specific,
    ...(race?.weaponProficiencies ?? []),
    ...(sub?.weaponProficiencies ?? []),
  ].map((x) => (weaponById(x) ? weaponDisplayName(profile, weaponById(x)!) : x));

  const perception = skills.find((s) => s.id === 'perception')!;
  const initiative = mods.dex + nonProfBonus('dex');
  const maxHp = maxHitPoints(state, abilities);
  const archetype = profile.archetypes[cls.id];

  return {
    rules: RULES_VERSION,
    attribution: SRD_ATTRIBUTION,
    identity: {
      name: state.name,
      level,
      classId: cls.id,
      className: cls.name,
      archetype: archetype?.name ?? cls.name,
      archetypeDescription: archetype?.description || cls.description,
      subclass: hasSubclass ? cls.subclass.name : null,
      race: race?.name ?? state.raceId,
      subrace: sub?.name ?? null,
      background: bg?.name ?? state.backgroundId,
      genre: state.genreId,
      alignment: state.alignment,
      appearance: state.appearance,
      description: state.description,
      backstory: state.backstory,
      size: race?.size ?? 'Medium',
    },
    abilities: abilityView,
    proficiencyBonus: prof,
    maxHp,
    hitDice: { die: `d${cls.hitDie}`, total: level },
    armorClass,
    acBreakdown: acParts.join(' + '),
    initiative,
    speed,
    passivePerception: 10 + perception.modifier,
    darkvision: race?.darkvision ?? null,
    skills,
    attacks,
    attacksPerAction: cls.attacksByLevel?.[level - 1] ?? 1,
    spellcasting,
    resources,
    features,
    proficiencies: {
      armor: [...armorProf].map((a) => (a === 'shield' ? 'shields' : `${a} armor`)),
      weapons: [...new Set(weaponProfs)],
      tools: [...cls.toolProficiencies, ...(bg?.toolProficiencies ?? [])],
      languages: race?.languages ?? ['Common'],
      savingThrows: [...saveProfs],
    },
    resistances,
    fightingStyles: state.fightingStyles,
    equipment: inventory.map((i) => ({ id: i.id, name: i.name, quantity: i.quantity, equipped: i.equipped })),
    levelUp: levelUpPreview(state),
    warnings,
  };
}

export function spellDamageNotation(sp: SpellData, characterLevel: number, mod: number): string | undefined {
  if (!sp.damage) return undefined;
  let dice = sp.damage.dice;
  if (sp.level === 0 && sp.damage.scales) {
    const m = dice.match(/^(\d+)d(\d+)(.*)$/);
    if (m) dice = `${Number(m[1]) * cantripDiceMultiplier(characterLevel)}d${m[2]}${m[3]}`;
  }
  if (sp.damage.addMod) dice = addModifier(dice, mod);
  return dice;
}

export function spellHealNotation(sp: SpellData, mod: number, discipleOfLife: boolean): string | undefined {
  if (!sp.heal) return undefined;
  let dice = sp.heal.dice;
  if (sp.heal.addMod) dice = addModifier(dice, mod);
  if (discipleOfLife && sp.level >= 1) dice = addModifier(dice, 2 + sp.level);
  return dice;
}

function addModifier(notation: string, n: number): string {
  const m = notation.match(/^(\d+d\d+)([+-]\d+)?$/);
  if (!m) return notation;
  const total = (m[2] ? Number(m[2]) : 0) + n;
  return total === 0 ? m[1]! : `${m[1]}${sign(total)}`;
}

export function doubleDice(notation: string): string {
  const m = notation.match(/^(\d+)d(\d+)([+-]\d+)?$/);
  if (!m) return notation;
  // Flat 1d1 represents constant 1 damage (e.g. non-Monk unarmed strike); SRD crits only double rolled dice.
  if (m[2] === '1') return notation;
  return `${Number(m[1]) * 2}d${m[2]}${m[3] ?? ''}`;
}

// ---------------------------------------------------------------- level up

export function levelUpPreview(state: CharacterSheetState): LevelUpPreview | null {
  if (state.level >= 20) return null;
  const cls = requireClass(state.classId);
  const next = state.level + 1;
  const abilities = finalAbilities(state);
  return {
    nextLevel: next,
    hitDie: cls.hitDie,
    averageHp: cls.hitDie / 2 + 1,
    asi: cls.asiLevels.includes(next),
    expertise: cls.expertiseLevels?.includes(next) ?? false,
    bonusSkills: cls.id === 'bard' && next === cls.subclass.level ? 3 : 0,
    fightingStyle:
      cls.fightingStyleLevel === next
        ? (cls.fightingStyles ?? [])
        : cls.id === 'fighter' && next === 10
          ? (cls.fightingStyles ?? []).filter((s) => !state.fightingStyles.includes(s))
          : null,
    newCantrips: Math.max(0, cantripLimitFor(cls, next) - state.cantrips.length),
    spellLimit: spellLimitFor(cls, next, abilities),
    maxSpellLevel: maxSpellLevelFor(cls, next),
    newFeatures: cls.features.filter((x) => x.level === next).map((x) => ({ name: x.name, summary: x.summary })),
    subclassUnlocked: next === cls.subclass.level ? cls.subclass.name : null,
  };
}

export interface LevelUpResult {
  state: CharacterSheetState;
  hp: { method: 'roll' | 'average'; die: number; roll?: number; value: number; conMod: number; gained: number };
  previousMaxHp: number;
  newMaxHp: number;
}

export function levelUp(state: CharacterSheetState, input: LevelUpChoices, rng: Rng): LevelUpResult {
  const cls = requireClass(state.classId);
  if (state.level >= 20) fail('Already at level 20');
  const next = state.level + 1;
  const preview = levelUpPreview(state)!;
  const prevMax = maxHitPoints(state);
  const current = finalAbilities(state);
  const draft: CharacterSheetState = structuredClone(state);
  draft.level = next;

  // ASI
  if (preview.asi) {
    const asi = (input.asi ?? {}) as Partial<Record<Ability, number>>;
    const total = Object.values(asi).reduce<number>((a, b) => a + (b ?? 0), 0);
    if (total !== 2) fail(`Level ${next} grants an Ability Score Improvement: spend exactly 2 points (+2 to one or +1 to two)`);
    for (const [a, n] of Object.entries(asi)) {
      if (current[a as Ability] + (n ?? 0) > 20) fail(`${ABILITY_NAMES[a as Ability]} cannot go above 20`);
    }
    draft.asi.push({ level: next, increases: { ...asi } });
  } else if (input.asi && Object.keys(input.asi).length) {
    fail(`No Ability Score Improvement at level ${next}`);
  }

  // Skills / expertise
  const bonusSkills = input.bonusSkills ?? [];
  if (preview.bonusSkills) {
    distinct(bonusSkills, 'bonus skill');
    if (bonusSkills.length !== preview.bonusSkills) fail(`${cls.subclass.name} grants ${preview.bonusSkills} skill proficiencies; pick them`);
    const prof = skillProficiencies(draft);
    for (const s of bonusSkills) if (prof.has(s as SkillId)) fail(`Already proficient in ${s}`);
    draft.bonusSkills.push(...(bonusSkills as SkillId[]));
  } else if (bonusSkills.length) {
    fail(`No bonus skills at level ${next}`);
  }
  const expertise = input.expertise ?? [];
  validateExpertise(draft, cls, next, expertise);
  draft.expertise.push(...expertise);

  // Fighting style
  if (preview.fightingStyle) {
    if (!input.fightingStyle || !preview.fightingStyle.includes(input.fightingStyle)) {
      fail(`Pick a fighting style: ${preview.fightingStyle.join(', ')}`);
    }
    draft.fightingStyles.push(input.fightingStyle);
  } else if (input.fightingStyle) {
    fail(`No fighting style choice at level ${next}`);
  }

  // Spells
  const newCantrips = input.cantrips ?? [];
  const newSpells = input.spells ?? [];
  draft.cantrips = [...draft.cantrips, ...newCantrips];
  draft.spells = [...draft.spells, ...newSpells];
  validateSpellPicks(cls, next, finalAbilities(draft), draft.cantrips, draft.spells);

  // Hit points
  const conMod = abilityMod(finalAbilities(draft).con);
  let value: number;
  let roll: number | undefined;
  if (input.hpMethod === 'roll') {
    roll = rollDice(1, cls.hitDie, 0, rng).total;
    value = roll;
  } else {
    value = cls.hitDie / 2 + 1;
  }
  draft.hitPoints.push({ level: next, method: input.hpMethod, die: cls.hitDie, value });
  const newMax = maxHitPoints(draft);
  return {
    state: draft,
    hp: { method: input.hpMethod, die: cls.hitDie, roll, value, conMod, gained: newMax - prevMax },
    previousMaxHp: prevMax,
    newMaxHp: newMax,
  };
}

// ---------------------------------------------------------------- rolls

export interface RollPlan {
  kind: RollRequest['kind'];
  label: string;
  d20?: { modifier: number; mode: AdvantageMode; critRange: number };
  dice?: { notation: string; damageType?: string; heal?: boolean };
  dc?: number;
}

export function planRoll(sheet: CharacterSheet, req: RollRequest): RollPlan {
  const mode = req.mode ?? 'normal';
  const key = req.key ?? '';
  const name = sheet.identity.name;
  const findAbility = (k: string): Ability => {
    const a = (ABILITIES as readonly string[]).includes(k)
      ? (k as Ability)
      : (Object.entries(ABILITY_NAMES).find(([, n]) => n.toLowerCase() === k.toLowerCase())?.[0] as Ability | undefined);
    if (!a) fail(`Unknown ability '${k}'`);
    return a;
  };
  const findAttack = () => {
    const atk = sheet.attacks.find((x) => x.id === key || x.name.toLowerCase() === key.toLowerCase()) ?? (key ? undefined : sheet.attacks[0]);
    if (!atk) fail(`${name} has no attack '${key}'`);
    return atk;
  };
  const findSpell = () => {
    const all = [...(sheet.spellcasting?.cantrips ?? []), ...(sheet.spellcasting?.spells ?? [])];
    const sp = all.find((x) => x.id === key);
    if (!sp) fail(`${name} does not have the spell '${key}' ready`);
    return sp;
  };
  switch (req.kind) {
    case 'ability': {
      const a = findAbility(key);
      const skillish = sheet.skills.find((s) => s.ability === a && !s.proficient);
      const extra = skillish ? skillish.modifier - sheet.abilities[a].modifier : 0;
      return { kind: req.kind, label: `${name} ${sheet.abilities[a].label} check`, d20: { modifier: sheet.abilities[a].modifier + Math.max(0, extra), mode, critRange: 21 }, dc: req.dc };
    }
    case 'save': {
      const a = findAbility(key);
      return { kind: req.kind, label: `${name} ${sheet.abilities[a].label} save`, d20: { modifier: sheet.abilities[a].save, mode, critRange: 21 }, dc: req.dc };
    }
    case 'skill': {
      const s = sheet.skills.find((x) => x.id === key || x.name.toLowerCase() === key.toLowerCase() || x.label.toLowerCase() === key.toLowerCase());
      if (!s) fail(`Unknown skill '${key}'`);
      return { kind: req.kind, label: `${name} ${s.label} check`, d20: { modifier: s.modifier, mode, critRange: 21 }, dc: req.dc };
    }
    case 'initiative':
      return { kind: req.kind, label: `${name} initiative`, d20: { modifier: sheet.initiative, mode, critRange: 21 } };
    case 'attack': {
      const atk = findAttack();
      return { kind: req.kind, label: `${name} attacks with ${atk.name}`, d20: { modifier: atk.toHit, mode, critRange: atk.critRange }, dc: req.dc };
    }
    case 'damage': {
      const atk = findAttack();
      const base = atk.damageDice === '1d1' ? `1d1${atk.damageBonus ? sign(atk.damageBonus) : ''}` : addModifier(atk.damageDice, atk.damageBonus);
      return { kind: req.kind, label: `${name} ${atk.name} damage${req.crit ? ' (critical)' : ''}`, dice: { notation: req.crit ? doubleDice(base) : base, damageType: atk.damageType } };
    }
    case 'spell_attack': {
      if (!sheet.spellcasting) fail(`${name} cannot cast spells`);
      const sp = key ? findSpell() : undefined;
      const bonus = sp?.attackBonus ?? sheet.spellcasting.attackBonus;
      return { kind: req.kind, label: `${name} ${sp ? sp.name : 'spell'} attack`, d20: { modifier: bonus, mode, critRange: 20 }, dc: req.dc };
    }
    case 'spell_damage': {
      const sp = findSpell();
      if (!sp.damage) fail(`${sp.name} has no damage roll`);
      return { kind: req.kind, label: `${name} ${sp.name} damage${req.crit ? ' (critical)' : ''}`, dice: { notation: req.crit ? doubleDice(sp.damage) : sp.damage, damageType: sp.damageType } };
    }
    case 'spell_heal': {
      const sp = findSpell();
      if (!sp.heal) fail(`${sp.name} does not heal`);
      return { kind: req.kind, label: `${name} ${sp.name} healing`, dice: { notation: sp.heal, heal: true } };
    }
  }
}

export { ARMOR };
