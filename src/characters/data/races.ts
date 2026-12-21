/**
 * SRD 5.1 races and subraces (mechanical summary, paraphrased).
 * Source: System Reference Document 5.1 (CC-BY-4.0). See ../attribution.ts.
 */
import type { Ability, SkillId } from './abilities.js';

export interface Trait {
  name: string;
  summary: string;
}

export interface RacialSpell {
  spellId: string;
  /** Character level at which it becomes available. */
  level: number;
  ability: Ability;
  note?: string;
}

export interface SubraceData {
  id: string;
  name: string;
  abilityBonuses: Partial<Record<Ability, number>>;
  traits: Trait[];
  hpPerLevel?: number;
  weaponProficiencies?: string[];
  armorProficiencies?: string[];
  skillProficiencies?: SkillId[];
  /** Choose one cantrip from this class list (High Elf). */
  cantripChoiceFromClass?: string;
  cantripAbility?: Ability;
  extraLanguages?: number;
}

export interface RaceData {
  id: string;
  name: string;
  size: 'Small' | 'Medium';
  speed: number;
  abilityBonuses: Partial<Record<Ability, number>>;
  /** Pick N different abilities to get +1 each (Half-Elf), excluding listed ones. */
  abilityChoice?: { count: number; amount: number; exclude: Ability[] };
  /** Pick N skills of your choice (Half-Elf). */
  skillChoice?: { count: number };
  skillProficiencies?: SkillId[];
  weaponProficiencies?: string[];
  armorProficiencies?: string[];
  toolChoice?: string[];
  darkvision?: number;
  languages: string[];
  extraLanguages?: number;
  traits: Trait[];
  resistances?: string[];
  heavyArmorNoSpeedPenalty?: boolean;
  racialSpells?: RacialSpell[];
  subraces: SubraceData[];
  /** Dragonborn ancestry choice. */
  draconicAncestry?: boolean;
  /** Only offered in these genres (undefined = fantasy and custom). */
  genres?: string[];
}

export const DRACONIC_ANCESTRIES = [
  { id: 'black', name: 'Black', damageType: 'acid', breath: '5 by 30 ft line (Dex save)' },
  { id: 'blue', name: 'Blue', damageType: 'lightning', breath: '5 by 30 ft line (Dex save)' },
  { id: 'brass', name: 'Brass', damageType: 'fire', breath: '5 by 30 ft line (Dex save)' },
  { id: 'bronze', name: 'Bronze', damageType: 'lightning', breath: '5 by 30 ft line (Dex save)' },
  { id: 'copper', name: 'Copper', damageType: 'acid', breath: '5 by 30 ft line (Dex save)' },
  { id: 'gold', name: 'Gold', damageType: 'fire', breath: '15 ft cone (Dex save)' },
  { id: 'green', name: 'Green', damageType: 'poison', breath: '15 ft cone (Con save)' },
  { id: 'red', name: 'Red', damageType: 'fire', breath: '15 ft cone (Dex save)' },
  { id: 'silver', name: 'Silver', damageType: 'cold', breath: '15 ft cone (Con save)' },
  { id: 'white', name: 'White', damageType: 'cold', breath: '15 ft cone (Con save)' },
] as const;

export const RACES: RaceData[] = [
  {
    id: 'dwarf',
    name: 'Dwarf',
    size: 'Medium',
    speed: 25,
    abilityBonuses: { con: 2 },
    darkvision: 60,
    languages: ['Common', 'Dwarvish'],
    weaponProficiencies: ['battleaxe', 'handaxe', 'light_hammer', 'warhammer'],
    toolChoice: ["Smith's tools", "Brewer's supplies", "Mason's tools"],
    resistances: ['poison'],
    heavyArmorNoSpeedPenalty: true,
    traits: [
      { name: 'Darkvision', summary: 'See in dim light within 60 ft as if bright, and in darkness as if dim (no color).' },
      { name: 'Dwarven Resilience', summary: 'Advantage on saves against poison and resistance to poison damage.' },
      { name: 'Dwarven Combat Training', summary: 'Proficient with battleaxe, handaxe, light hammer, and warhammer.' },
      { name: 'Tool Proficiency', summary: "Proficient with smith's tools, brewer's supplies, or mason's tools." },
      { name: 'Stonecunning', summary: 'Add double proficiency to History checks about the origin of stonework.' },
      { name: 'Heavy Armor Speed', summary: 'Speed is not reduced by wearing heavy armor.' },
    ],
    subraces: [
      {
        id: 'hill_dwarf',
        name: 'Hill Dwarf',
        abilityBonuses: { wis: 1 },
        hpPerLevel: 1,
        traits: [{ name: 'Dwarven Toughness', summary: 'Hit point maximum increases by 1 per level.' }],
      },
    ],
  },
  {
    id: 'elf',
    name: 'Elf',
    size: 'Medium',
    speed: 30,
    abilityBonuses: { dex: 2 },
    darkvision: 60,
    languages: ['Common', 'Elvish'],
    skillProficiencies: ['perception'],
    traits: [
      { name: 'Darkvision', summary: 'See in dim light within 60 ft as if bright, and in darkness as if dim.' },
      { name: 'Keen Senses', summary: 'Proficient in Perception.' },
      { name: 'Fey Ancestry', summary: "Advantage on saves against being charmed; magic can't put you to sleep." },
      { name: 'Trance', summary: 'Meditate 4 hours instead of sleeping 8.' },
    ],
    subraces: [
      {
        id: 'high_elf',
        name: 'High Elf',
        abilityBonuses: { int: 1 },
        weaponProficiencies: ['longsword', 'shortsword', 'shortbow', 'longbow'],
        cantripChoiceFromClass: 'wizard',
        cantripAbility: 'int',
        extraLanguages: 1,
        traits: [
          { name: 'Elf Weapon Training', summary: 'Proficient with longsword, shortsword, shortbow, and longbow.' },
          { name: 'Cantrip', summary: 'Know one wizard cantrip (Intelligence is your casting ability for it).' },
          { name: 'Extra Language', summary: 'Speak, read, and write one extra language.' },
        ],
      },
    ],
  },
  {
    id: 'halfling',
    name: 'Halfling',
    size: 'Small',
    speed: 25,
    abilityBonuses: { dex: 2 },
    languages: ['Common', 'Halfling'],
    traits: [
      { name: 'Lucky', summary: 'Reroll a natural 1 on an attack roll, ability check, or saving throw (must use the new roll).' },
      { name: 'Brave', summary: 'Advantage on saves against being frightened.' },
      { name: 'Halfling Nimbleness', summary: 'Move through the space of any creature larger than you.' },
    ],
    subraces: [
      {
        id: 'lightfoot',
        name: 'Lightfoot',
        abilityBonuses: { cha: 1 },
        traits: [{ name: 'Naturally Stealthy', summary: 'Can try to hide when obscured only by a creature at least one size larger.' }],
      },
    ],
  },
  {
    id: 'human',
    name: 'Human',
    size: 'Medium',
    speed: 30,
    abilityBonuses: { str: 1, dex: 1, con: 1, int: 1, wis: 1, cha: 1 },
    languages: ['Common'],
    extraLanguages: 1,
    traits: [
      { name: 'Ability Score Increase', summary: 'Every ability score increases by 1.' },
      { name: 'Languages', summary: 'Common plus one extra language of your choice.' },
    ],
    subraces: [],
    genres: ['fantasy', 'scifi', 'spy', 'wwii', 'custom'],
  },
  {
    id: 'dragonborn',
    name: 'Dragonborn',
    size: 'Medium',
    speed: 30,
    abilityBonuses: { str: 2, cha: 1 },
    languages: ['Common', 'Draconic'],
    draconicAncestry: true,
    traits: [
      { name: 'Draconic Ancestry', summary: 'Pick a dragon type; it sets your breath weapon and damage resistance.' },
      { name: 'Breath Weapon', summary: 'Action: exhale energy (save DC 8 + Con mod + proficiency). 2d6 damage, rising to 3d6 at 6th, 4d6 at 11th, 5d6 at 16th level. Once per short or long rest.' },
      { name: 'Damage Resistance', summary: 'Resistance to the damage type of your ancestry.' },
    ],
    subraces: [],
  },
  {
    id: 'gnome',
    name: 'Gnome',
    size: 'Small',
    speed: 25,
    abilityBonuses: { int: 2 },
    darkvision: 60,
    languages: ['Common', 'Gnomish'],
    traits: [
      { name: 'Darkvision', summary: 'See in dim light within 60 ft as if bright, and in darkness as if dim.' },
      { name: 'Gnome Cunning', summary: 'Advantage on Int, Wis, and Cha saves against magic.' },
    ],
    subraces: [
      {
        id: 'rock_gnome',
        name: 'Rock Gnome',
        abilityBonuses: { con: 1 },
        traits: [
          { name: "Artificer's Lore", summary: 'Double proficiency on History checks about magic items, alchemical objects, or tech devices.' },
          { name: 'Tinker', summary: "Proficient with tinker's tools; build tiny clockwork devices." },
        ],
      },
    ],
  },
  {
    id: 'half_elf',
    name: 'Half-Elf',
    size: 'Medium',
    speed: 30,
    abilityBonuses: { cha: 2 },
    abilityChoice: { count: 2, amount: 1, exclude: ['cha'] },
    skillChoice: { count: 2 },
    darkvision: 60,
    languages: ['Common', 'Elvish'],
    extraLanguages: 1,
    traits: [
      { name: 'Ability Score Increase', summary: 'Charisma +2, and two other abilities of your choice +1.' },
      { name: 'Darkvision', summary: 'See in dim light within 60 ft as if bright, and in darkness as if dim.' },
      { name: 'Fey Ancestry', summary: "Advantage on saves against being charmed; magic can't put you to sleep." },
      { name: 'Skill Versatility', summary: 'Proficiency in two skills of your choice.' },
    ],
    subraces: [],
  },
  {
    id: 'half_orc',
    name: 'Half-Orc',
    size: 'Medium',
    speed: 30,
    abilityBonuses: { str: 2, con: 1 },
    darkvision: 60,
    languages: ['Common', 'Orc'],
    skillProficiencies: ['intimidation'],
    traits: [
      { name: 'Darkvision', summary: 'See in dim light within 60 ft as if bright, and in darkness as if dim.' },
      { name: 'Menacing', summary: 'Proficient in Intimidation.' },
      { name: 'Relentless Endurance', summary: 'When reduced to 0 HP but not killed outright, drop to 1 HP instead. Once per long rest.' },
      { name: 'Savage Attacks', summary: 'On a melee weapon critical hit, roll one weapon damage die an extra time.' },
    ],
    subraces: [],
  },
  {
    id: 'tiefling',
    name: 'Tiefling',
    size: 'Medium',
    speed: 30,
    abilityBonuses: { int: 1, cha: 2 },
    darkvision: 60,
    languages: ['Common', 'Infernal'],
    resistances: ['fire'],
    racialSpells: [
      { spellId: 'thaumaturgy', level: 1, ability: 'cha' },
      { spellId: 'hellish_rebuke', level: 3, ability: 'cha', note: 'Once per long rest, cast as a 2nd-level spell.' },
      { spellId: 'darkness', level: 5, ability: 'cha', note: 'Once per long rest.' },
    ],
    traits: [
      { name: 'Darkvision', summary: 'See in dim light within 60 ft as if bright, and in darkness as if dim.' },
      { name: 'Hellish Resistance', summary: 'Resistance to fire damage.' },
      { name: 'Infernal Legacy', summary: 'Know thaumaturgy; hellish rebuke at 3rd level and darkness at 5th, each once per long rest (Charisma).' },
    ],
    subraces: [],
  },
  {
    id: 'specialist',
    name: 'Specialist (flexible origin)',
    size: 'Medium',
    speed: 30,
    abilityBonuses: {},
    abilityChoice: { count: 2, amount: 1, exclude: [] },
    skillChoice: { count: 1 },
    languages: ['Common'],
    extraLanguages: 1,
    traits: [
      { name: 'Trained', summary: 'Two different abilities of your choice +1, and one extra skill proficiency.' },
    ],
    subraces: [],
    genres: ['scifi', 'spy', 'wwii', 'custom'],
  },
];

export function raceById(id: string): RaceData | undefined {
  return RACES.find((r) => r.id === id);
}

export function racesForGenre(genre: string): RaceData[] {
  const g = ['fantasy', 'scifi', 'spy', 'wwii'].includes(genre) ? genre : 'custom';
  return RACES.filter((r) => {
    if (r.genres) return r.genres.includes(g);
    return g === 'fantasy' || g === 'custom';
  });
}
