/**
 * SRD 5.1 classes with their SRD subclass, levels 1–20.
 * Feature summaries are short paraphrases of mechanics, not reproduced rules text.
 * Source: System Reference Document 5.1 (CC-BY-4.0). See ../attribution.ts.
 */
import type { Ability, SkillId } from './abilities.js';
import { SKILL_IDS } from './abilities.js';

export interface ClassFeature {
  level: number;
  name: string;
  summary: string;
  subclass?: boolean;
}

export type ItemRef =
  | { weapon: string; quantity?: number }
  | { armor: string; quantity?: number }
  | { gear: string; quantity?: number };

export interface EquipmentOption {
  id: string;
  label: string;
  items: ItemRef[];
}

export interface EquipmentChoice {
  id: string;
  label: string;
  options: EquipmentOption[];
}

export type CasterType = 'full' | 'half' | 'pact' | 'none';

export interface SpellcastingInfo {
  ability: Ability;
  type: CasterType;
  /** 'known' = fixed list chosen at level-up; 'prepared' = ability mod + level (or half level). */
  style: 'known' | 'prepared';
  /** Cantrips known per level (index 0 = level 1). */
  cantripsKnown?: number[];
  /** Spells known per level for 'known' casters. */
  spellsKnown?: number[];
  /** Spells always prepared from the subclass, by character level. */
  subclassSpells?: Array<{ level: number; spells: string[] }>;
  /** Extra spells added to the class list for choosing (e.g. Fiend). */
  expandedList?: Array<{ level: number; spells: string[] }>;
  /** Spellcasting starts at this class level. */
  startsAt: number;
}

export interface ClassResource {
  id: string;
  name: string;
  recharge: 'short' | 'long' | 'short_or_long';
  /** Max uses by level (index 0 = level 1). 0 = not yet available; -1 = unlimited. */
  byLevel?: number[];
  /** Special formulas resolved by the builder. */
  formula?: 'cha_mod' | 'level' | 'level_x5' | 'level_from_2';
  dieByLevel?: string[];
}

export interface ClassData {
  id: string;
  name: string;
  hitDie: number;
  primaryAbilities: Ability[];
  savingThrows: Ability[];
  armorProficiencies: Array<'light' | 'medium' | 'heavy' | 'shield'>;
  weaponProficiencies: { categories: Array<'simple' | 'martial'>; specific: string[] };
  toolProficiencies: string[];
  skillChoices: { count: number; from: SkillId[] };
  equipment: { fixed: ItemRef[]; choices: EquipmentChoice[] };
  startingGold: number;
  subclass: { id: string; name: string; level: number; description: string };
  asiLevels: number[];
  features: ClassFeature[];
  spellcasting?: SpellcastingInfo;
  resources: ClassResource[];
  /** Expertise picks gained at these levels (2 skills each). */
  expertiseLevels?: number[];
  fightingStyleLevel?: number;
  fightingStyles?: string[];
  /** Attacks per Attack action by level (index 0 = level 1). */
  attacksByLevel?: number[];
  description: string;
}

const f = (level: number, name: string, summary: string, subclass = false): ClassFeature => ({ level, name, summary, subclass });
const STD_ASI = [4, 8, 12, 16, 19];
const lv = (pairs: Array<[number, number]>): number[] => {
  const out: number[] = [];
  for (let level = 1; level <= 20; level++) {
    let v = 0;
    for (const [from, value] of pairs) if (level >= from) v = value;
    out.push(v);
  }
  return out;
};
const dieLv = (pairs: Array<[number, string]>): string[] => {
  const out: string[] = [];
  for (let level = 1; level <= 20; level++) {
    let v = '';
    for (const [from, value] of pairs) if (level >= from) v = value;
    out.push(v);
  }
  return out;
};
const ONE_ATTACK = lv([[1, 1]]);
const EXTRA_ATTACK_5 = lv([[1, 1], [5, 2]]);

export const FIGHTING_STYLES: Record<string, string> = {
  archery: 'Archery: +2 to attack rolls with ranged weapons.',
  defense: 'Defense: +1 AC while wearing armor.',
  dueling: 'Dueling: +2 damage with a one-handed melee weapon and no other weapon.',
  great_weapon_fighting: 'Great Weapon Fighting: reroll 1s and 2s on damage dice for two-handed melee weapons.',
  protection: 'Protection: use your reaction and shield to impose disadvantage on an attack against an ally next to you.',
  two_weapon_fighting: 'Two-Weapon Fighting: add your ability modifier to off-hand attack damage.',
};

export const CLASSES: ClassData[] = [
  {
    id: 'barbarian',
    name: 'Barbarian',
    description: 'A fierce warrior who channels primal rage.',
    hitDie: 12,
    primaryAbilities: ['str'],
    savingThrows: ['str', 'con'],
    armorProficiencies: ['light', 'medium', 'shield'],
    weaponProficiencies: { categories: ['simple', 'martial'], specific: [] },
    toolProficiencies: [],
    skillChoices: { count: 2, from: ['animal_handling', 'athletics', 'intimidation', 'nature', 'perception', 'survival'] },
    equipment: {
      fixed: [{ gear: 'explorers_pack' }, { weapon: 'javelin', quantity: 4 }],
      choices: [
        { id: 'main', label: 'Main weapon', options: [
          { id: 'greataxe', label: 'Greataxe', items: [{ weapon: 'greataxe' }] },
          { id: 'greatsword', label: 'Greatsword', items: [{ weapon: 'greatsword' }] },
          { id: 'maul', label: 'Maul', items: [{ weapon: 'maul' }] },
        ] },
        { id: 'side', label: 'Backup weapon', options: [
          { id: 'handaxes', label: 'Two handaxes', items: [{ weapon: 'handaxe', quantity: 2 }] },
          { id: 'spear', label: 'Spear', items: [{ weapon: 'spear' }] },
          { id: 'mace', label: 'Mace', items: [{ weapon: 'mace' }] },
        ] },
      ],
    },
    startingGold: 10,
    subclass: { id: 'berserker', name: 'Path of the Berserker', level: 3, description: 'Rage turned into a relentless frenzy.' },
    asiLevels: STD_ASI,
    attacksByLevel: EXTRA_ATTACK_5,
    resources: [
      { id: 'rage', name: 'Rage', recharge: 'long', byLevel: lv([[1, 2], [3, 3], [6, 4], [12, 5], [17, 6], [20, -1]]) },
    ],
    features: [
      f(1, 'Rage', 'Bonus action: advantage on Strength checks and saves, bonus melee damage (+2, +3 at 9th, +4 at 16th), resistance to bludgeoning, piercing, and slashing. Lasts 1 minute.'),
      f(1, 'Unarmored Defense', 'Without armor, AC = 10 + Dex mod + Con mod (a shield still adds).'),
      f(2, 'Reckless Attack', 'Gain advantage on Strength melee attacks this turn; attacks against you have advantage until your next turn.'),
      f(2, 'Danger Sense', 'Advantage on Dex saves against effects you can see.'),
      f(3, 'Frenzy', 'While raging you can frenzy to make one extra melee attack as a bonus action each turn; gain a level of exhaustion when it ends.', true),
      f(5, 'Extra Attack', 'Attack twice when you take the Attack action.'),
      f(5, 'Fast Movement', '+10 ft speed while not wearing heavy armor.'),
      f(6, 'Mindless Rage', "Can't be charmed or frightened while raging.", true),
      f(7, 'Feral Instinct', 'Advantage on initiative; can act normally on a surprised turn if you rage.'),
      f(9, 'Brutal Critical', 'Roll one extra weapon damage die on a melee critical hit (two at 13th, three at 17th).'),
      f(10, 'Intimidating Presence', 'Action: frighten a creature you can see (Wis save vs 8 + prof + Cha).', true),
      f(11, 'Relentless Rage', 'Drop to 1 HP instead of 0 while raging on a Con save (DC 10, +5 each use).'),
      f(14, 'Retaliation', 'Reaction: melee attack a creature within 5 ft that damages you.', true),
      f(15, 'Persistent Rage', 'Rage only ends early if you fall unconscious or choose to end it.'),
      f(18, 'Indomitable Might', 'Strength checks use at least your Strength score.'),
      f(20, 'Primal Champion', 'Strength and Constitution +4 (maximum 24).'),
    ],
  },
  {
    id: 'bard',
    name: 'Bard',
    description: 'An inspiring performer whose words and music carry magic.',
    hitDie: 8,
    primaryAbilities: ['cha'],
    savingThrows: ['dex', 'cha'],
    armorProficiencies: ['light'],
    weaponProficiencies: { categories: ['simple'], specific: ['hand_crossbow', 'longsword', 'rapier', 'shortsword'] },
    toolProficiencies: ['Three musical instruments'],
    skillChoices: { count: 3, from: [...SKILL_IDS] },
    equipment: {
      fixed: [{ armor: 'leather' }, { weapon: 'dagger' }, { gear: 'lute' }],
      choices: [
        { id: 'weapon', label: 'Weapon', options: [
          { id: 'rapier', label: 'Rapier', items: [{ weapon: 'rapier' }] },
          { id: 'longsword', label: 'Longsword', items: [{ weapon: 'longsword' }] },
          { id: 'quarterstaff', label: 'Quarterstaff', items: [{ weapon: 'quarterstaff' }] },
        ] },
        { id: 'pack', label: 'Pack', options: [
          { id: 'diplomat', label: "Diplomat's pack", items: [{ gear: 'diplomats_pack' }] },
          { id: 'entertainer', label: "Entertainer's pack", items: [{ gear: 'entertainers_pack' }] },
        ] },
      ],
    },
    startingGold: 10,
    subclass: { id: 'lore', name: 'College of Lore', level: 3, description: 'Collectors of secrets, skills, and cutting words.' },
    asiLevels: STD_ASI,
    attacksByLevel: ONE_ATTACK,
    expertiseLevels: [3, 10],
    spellcasting: {
      ability: 'cha', type: 'full', style: 'known', startsAt: 1,
      cantripsKnown: lv([[1, 2], [4, 3], [10, 4]]),
      spellsKnown: [4, 5, 6, 7, 8, 9, 10, 11, 12, 14, 15, 15, 16, 18, 19, 19, 20, 22, 22, 22],
    },
    resources: [
      { id: 'bardic_inspiration', name: 'Bardic Inspiration', recharge: 'long', formula: 'cha_mod', dieByLevel: dieLv([[1, 'd6'], [5, 'd8'], [10, 'd10'], [15, 'd12']]) },
    ],
    features: [
      f(1, 'Spellcasting', 'Cast bard spells using Charisma.'),
      f(1, 'Bardic Inspiration', 'Bonus action: give an ally an inspiration die to add to one roll (Cha mod uses per long rest; short rest from 5th).'),
      f(2, 'Jack of All Trades', 'Add half your proficiency bonus to ability checks you are not proficient in.'),
      f(2, 'Song of Rest', 'Allies who spend Hit Dice during a short rest regain extra HP (d6, rising with level).'),
      f(3, 'Bonus Proficiencies', 'Gain proficiency in three skills of your choice.', true),
      f(3, 'Cutting Words', 'Reaction: spend Bardic Inspiration to subtract the die from an enemy attack, check, or damage roll.', true),
      f(3, 'Expertise', 'Double proficiency for two chosen proficient skills (two more at 10th).'),
      f(5, 'Font of Inspiration', 'Bardic Inspiration recharges on a short or long rest.'),
      f(6, 'Countercharm', 'Action: allies within 30 ft gain advantage on saves against being frightened or charmed.'),
      f(6, 'Additional Magical Secrets', 'Learn two spells from any class list.', true),
      f(10, 'Magical Secrets', 'Learn two spells from any class list (again at 14th and 18th).'),
      f(14, 'Peerless Skill', 'Spend Bardic Inspiration on your own ability check.', true),
      f(20, 'Superior Inspiration', 'Regain one Bardic Inspiration when you roll initiative with none left.'),
    ],
  },
  {
    id: 'cleric',
    name: 'Cleric',
    description: 'A priestly champion who wields divine magic.',
    hitDie: 8,
    primaryAbilities: ['wis'],
    savingThrows: ['wis', 'cha'],
    armorProficiencies: ['light', 'medium', 'shield'],
    weaponProficiencies: { categories: ['simple'], specific: [] },
    toolProficiencies: [],
    skillChoices: { count: 2, from: ['history', 'insight', 'medicine', 'persuasion', 'religion'] },
    equipment: {
      fixed: [{ armor: 'shield' }, { gear: 'holy_symbol' }],
      choices: [
        { id: 'weapon', label: 'Weapon', options: [
          { id: 'mace', label: 'Mace', items: [{ weapon: 'mace' }] },
          { id: 'warhammer', label: 'Warhammer (needs proficiency)', items: [{ weapon: 'warhammer' }] },
        ] },
        { id: 'armor', label: 'Armor', options: [
          { id: 'scale', label: 'Scale mail', items: [{ armor: 'scale_mail' }] },
          { id: 'leather', label: 'Leather armor', items: [{ armor: 'leather' }] },
          { id: 'chain', label: 'Chain mail (Life Domain grants heavy armor)', items: [{ armor: 'chain_mail' }] },
        ] },
        { id: 'ranged', label: 'Ranged or extra weapon', options: [
          { id: 'crossbow', label: 'Light crossbow and 20 bolts', items: [{ weapon: 'light_crossbow' }, { gear: 'bolts', quantity: 20 }] },
          { id: 'spear', label: 'Spear', items: [{ weapon: 'spear' }] },
        ] },
        { id: 'pack', label: 'Pack', options: [
          { id: 'priest', label: "Priest's pack", items: [{ gear: 'priests_pack' }] },
          { id: 'explorer', label: "Explorer's pack", items: [{ gear: 'explorers_pack' }] },
        ] },
      ],
    },
    startingGold: 10,
    subclass: { id: 'life', name: 'Life Domain', level: 1, description: 'Healers devoted to vitality and protection.' },
    asiLevels: STD_ASI,
    attacksByLevel: ONE_ATTACK,
    spellcasting: {
      ability: 'wis', type: 'full', style: 'prepared', startsAt: 1,
      cantripsKnown: lv([[1, 3], [4, 4], [10, 5]]),
      subclassSpells: [
        { level: 1, spells: ['bless', 'cure_wounds'] },
        { level: 3, spells: ['lesser_restoration', 'spiritual_weapon'] },
      ],
    },
    resources: [
      { id: 'channel_divinity', name: 'Channel Divinity', recharge: 'short_or_long', byLevel: lv([[2, 1], [6, 2], [18, 3]]) },
    ],
    features: [
      f(1, 'Spellcasting', 'Prepare cleric spells (Wis mod + level) and cast using Wisdom.'),
      f(1, 'Bonus Proficiency', 'Proficiency with heavy armor.', true),
      f(1, 'Disciple of Life', 'Healing spells of 1st level or higher restore an extra 2 + the spell level HP.', true),
      f(2, 'Channel Divinity: Turn Undead', 'Undead within 30 ft must make a Wis save or flee for 1 minute.'),
      f(2, 'Channel Divinity: Preserve Life', 'Restore HP equal to 5 × cleric level, split among creatures within 30 ft (up to half their max).', true),
      f(5, 'Destroy Undead', 'Turned undead of low challenge are destroyed outright (threshold rises with level).'),
      f(6, 'Blessed Healer', 'When you heal another with a spell, you regain 2 + spell level HP.', true),
      f(8, 'Divine Strike', 'Once per turn, weapon hits deal +1d8 radiant (2d8 at 14th).', true),
      f(10, 'Divine Intervention', 'Call on your deity for aid; succeeds if you roll ≤ your cleric level on d100.'),
      f(17, 'Supreme Healing', 'Healing spell dice always roll their maximum.', true),
      f(20, 'Divine Intervention Improvement', 'Divine Intervention succeeds automatically.'),
    ],
  },
  {
    id: 'druid',
    name: 'Druid',
    description: 'A priest of nature who can take the shapes of beasts.',
    hitDie: 8,
    primaryAbilities: ['wis'],
    savingThrows: ['int', 'wis'],
    armorProficiencies: ['light', 'medium', 'shield'],
    weaponProficiencies: { categories: [], specific: ['club', 'dagger', 'dart', 'javelin', 'mace', 'quarterstaff', 'scimitar', 'sickle', 'sling', 'spear'] },
    toolProficiencies: ['Herbalism kit'],
    skillChoices: { count: 2, from: ['arcana', 'animal_handling', 'insight', 'medicine', 'nature', 'perception', 'religion', 'survival'] },
    equipment: {
      fixed: [{ armor: 'leather' }, { gear: 'explorers_pack' }, { gear: 'druidic_focus' }],
      choices: [
        { id: 'offhand', label: 'Shield or weapon', options: [
          { id: 'shield', label: 'Wooden shield', items: [{ armor: 'shield' }] },
          { id: 'quarterstaff', label: 'Quarterstaff', items: [{ weapon: 'quarterstaff' }] },
        ] },
        { id: 'weapon', label: 'Weapon', options: [
          { id: 'scimitar', label: 'Scimitar', items: [{ weapon: 'scimitar' }] },
          { id: 'club', label: 'Club', items: [{ weapon: 'club' }] },
        ] },
      ],
    },
    startingGold: 10,
    subclass: { id: 'land', name: 'Circle of the Land', level: 2, description: 'Mystics tied to a particular landscape.' },
    asiLevels: STD_ASI,
    attacksByLevel: ONE_ATTACK,
    spellcasting: {
      ability: 'wis', type: 'full', style: 'prepared', startsAt: 1,
      cantripsKnown: lv([[1, 2], [2, 3], [4, 4], [10, 5]]),
    },
    resources: [
      { id: 'wild_shape', name: 'Wild Shape', recharge: 'short_or_long', byLevel: lv([[2, 2], [20, -1]]) },
    ],
    features: [
      f(1, 'Druidic', 'You know the secret language of druids.'),
      f(1, 'Spellcasting', 'Prepare druid spells (Wis mod + level) and cast using Wisdom.'),
      f(2, 'Wild Shape', 'Action: become a beast you have seen (CR 1/4, no fly/swim; limits rise at 4th and 8th). Twice per short rest.'),
      f(2, 'Bonus Cantrip', 'Learn one extra druid cantrip.', true),
      f(2, 'Natural Recovery', 'Once per day on a short rest, recover spell slots totaling up to half your druid level.', true),
      f(3, 'Circle Spells', 'Gain always-prepared spells tied to your chosen land.', true),
      f(6, "Land's Stride", 'Nonmagical difficult terrain costs no extra movement; advantage against magical plants.', true),
      f(10, "Nature's Ward", "Immune to poison and disease; can't be charmed or frightened by elementals or fey.", true),
      f(14, "Nature's Sanctuary", 'Beasts and plants must make a Wis save to attack you.', true),
      f(18, 'Timeless Body', 'You age 1 year for every 10.'),
      f(18, 'Beast Spells', 'Cast spells while in Wild Shape.'),
      f(20, 'Archdruid', 'Unlimited Wild Shape; ignore some spell components.'),
    ],
  },
  {
    id: 'fighter',
    name: 'Fighter',
    description: 'A master of weapons, armor, and battlefield tactics.',
    hitDie: 10,
    primaryAbilities: ['str', 'dex'],
    savingThrows: ['str', 'con'],
    armorProficiencies: ['light', 'medium', 'heavy', 'shield'],
    weaponProficiencies: { categories: ['simple', 'martial'], specific: [] },
    toolProficiencies: [],
    skillChoices: { count: 2, from: ['acrobatics', 'animal_handling', 'athletics', 'history', 'insight', 'intimidation', 'perception', 'survival'] },
    equipment: {
      fixed: [],
      choices: [
        { id: 'armor', label: 'Armor', options: [
          { id: 'chain', label: 'Chain mail', items: [{ armor: 'chain_mail' }] },
          { id: 'leather_bow', label: 'Leather armor, longbow, 20 arrows', items: [{ armor: 'leather' }, { weapon: 'longbow' }, { gear: 'arrows', quantity: 20 }] },
        ] },
        { id: 'weapons', label: 'Weapons', options: [
          { id: 'sword_board', label: 'Longsword and shield', items: [{ weapon: 'longsword' }, { armor: 'shield' }] },
          { id: 'axe_board', label: 'Battleaxe and shield', items: [{ weapon: 'battleaxe' }, { armor: 'shield' }] },
          { id: 'two_martial', label: 'Greatsword and shortsword', items: [{ weapon: 'greatsword' }, { weapon: 'shortsword' }] },
        ] },
        { id: 'ranged', label: 'Ranged', options: [
          { id: 'crossbow', label: 'Light crossbow and 20 bolts', items: [{ weapon: 'light_crossbow' }, { gear: 'bolts', quantity: 20 }] },
          { id: 'handaxes', label: 'Two handaxes', items: [{ weapon: 'handaxe', quantity: 2 }] },
        ] },
        { id: 'pack', label: 'Pack', options: [
          { id: 'dungeoneer', label: "Dungeoneer's pack", items: [{ gear: 'dungeoneers_pack' }] },
          { id: 'explorer', label: "Explorer's pack", items: [{ gear: 'explorers_pack' }] },
        ] },
      ],
    },
    startingGold: 10,
    subclass: { id: 'champion', name: 'Champion', level: 3, description: 'Raw physical excellence and brutal critical hits.' },
    asiLevels: [4, 6, 8, 12, 14, 16, 19],
    attacksByLevel: lv([[1, 1], [5, 2], [11, 3], [20, 4]]),
    fightingStyleLevel: 1,
    fightingStyles: ['archery', 'defense', 'dueling', 'great_weapon_fighting', 'protection', 'two_weapon_fighting'],
    resources: [
      { id: 'second_wind', name: 'Second Wind', recharge: 'short_or_long', byLevel: lv([[1, 1]]) },
      { id: 'action_surge', name: 'Action Surge', recharge: 'short_or_long', byLevel: lv([[2, 1], [17, 2]]) },
      { id: 'indomitable', name: 'Indomitable', recharge: 'long', byLevel: lv([[9, 1], [13, 2], [17, 3]]) },
    ],
    features: [
      f(1, 'Fighting Style', 'Adopt a fighting style specialty.'),
      f(1, 'Second Wind', 'Bonus action: regain 1d10 + fighter level HP. Once per short rest.'),
      f(2, 'Action Surge', 'Take one additional action on your turn (two uses at 17th). Recharges on a short rest.'),
      f(3, 'Improved Critical', 'Weapon attacks score a critical hit on 19–20.', true),
      f(5, 'Extra Attack', 'Attack twice per Attack action (three at 11th, four at 20th).'),
      f(7, 'Remarkable Athlete', 'Add half proficiency (round up) to Str, Dex, and Con checks you are not proficient in; longer running jumps.', true),
      f(9, 'Indomitable', 'Reroll a failed saving throw (more uses at 13th and 17th).'),
      f(10, 'Additional Fighting Style', 'Choose a second fighting style.', true),
      f(11, 'Extra Attack (2)', 'Attack three times per Attack action.'),
      f(13, 'Indomitable (two uses)', 'Indomitable can be used twice between long rests.'),
      f(15, 'Superior Critical', 'Weapon attacks score a critical hit on 18–20.', true),
      f(17, 'Action Surge (two uses) & Indomitable (three uses)', 'Two Action Surges per rest; Indomitable three times per long rest.'),
      f(18, 'Survivor', 'At the start of each turn, regain 5 + Con mod HP if at or below half HP (and above 0).', true),
      f(20, 'Extra Attack (3)', 'Attack four times per Attack action.'),
    ],
  },
  {
    id: 'monk',
    name: 'Monk',
    description: 'A martial artist who channels inner energy called ki.',
    hitDie: 8,
    primaryAbilities: ['dex', 'wis'],
    savingThrows: ['str', 'dex'],
    armorProficiencies: [],
    weaponProficiencies: { categories: ['simple'], specific: ['shortsword'] },
    toolProficiencies: ["One type of artisan's tools or a musical instrument"],
    skillChoices: { count: 2, from: ['acrobatics', 'athletics', 'history', 'insight', 'religion', 'stealth'] },
    equipment: {
      fixed: [{ weapon: 'dart', quantity: 10 }],
      choices: [
        { id: 'weapon', label: 'Weapon', options: [
          { id: 'shortsword', label: 'Shortsword', items: [{ weapon: 'shortsword' }] },
          { id: 'spear', label: 'Spear', items: [{ weapon: 'spear' }] },
          { id: 'quarterstaff', label: 'Quarterstaff', items: [{ weapon: 'quarterstaff' }] },
        ] },
        { id: 'pack', label: 'Pack', options: [
          { id: 'dungeoneer', label: "Dungeoneer's pack", items: [{ gear: 'dungeoneers_pack' }] },
          { id: 'explorer', label: "Explorer's pack", items: [{ gear: 'explorers_pack' }] },
        ] },
      ],
    },
    startingGold: 5,
    subclass: { id: 'open_hand', name: 'Way of the Open Hand', level: 3, description: 'Masters of unarmed combat.' },
    asiLevels: STD_ASI,
    attacksByLevel: EXTRA_ATTACK_5,
    resources: [{ id: 'ki', name: 'Ki points', recharge: 'short_or_long', formula: 'level_from_2' }],
    features: [
      f(1, 'Unarmored Defense', 'Without armor or a shield, AC = 10 + Dex mod + Wis mod.'),
      f(1, 'Martial Arts', 'Use Dex for unarmed strikes and monk weapons; martial arts die (d4 → d6 at 5th, d8 at 11th, d10 at 17th); bonus-action unarmed strike.'),
      f(2, 'Ki', 'Ki points equal to monk level: Flurry of Blows, Patient Defense, Step of the Wind.'),
      f(2, 'Unarmored Movement', 'Speed bonus without armor or shield (+10 ft, rising to +30 ft at 18th).'),
      f(3, 'Open Hand Technique', 'Flurry of Blows hits can knock prone, push 15 ft, or deny reactions.', true),
      f(3, 'Deflect Missiles', 'Reaction: reduce ranged weapon damage by 1d10 + Dex mod + level; catch and throw it back.'),
      f(4, 'Slow Fall', 'Reaction: reduce falling damage by 5 × monk level.'),
      f(5, 'Extra Attack', 'Attack twice when you take the Attack action.'),
      f(5, 'Stunning Strike', 'Spend 1 ki on a melee hit: target makes a Con save or is stunned until your next turn.'),
      f(6, 'Ki-Empowered Strikes', 'Unarmed strikes count as magical.'),
      f(6, 'Wholeness of Body', 'Action: regain 3 × monk level HP once per long rest.', true),
      f(7, 'Evasion', 'Dex saves for half damage deal none on success, half on failure.'),
      f(7, 'Stillness of Mind', 'Action: end a charm or fear effect on yourself.'),
      f(10, 'Purity of Body', 'Immune to disease and poison.'),
      f(11, 'Tranquility', 'Gain a sanctuary effect after each long rest.', true),
      f(13, 'Tongue of the Sun and Moon', 'Understand all spoken languages.'),
      f(14, 'Diamond Soul', 'Proficiency in all saving throws; spend 1 ki to reroll a failed save.'),
      f(15, 'Timeless Body', "You don't need food or water and age slowly."),
      f(17, 'Quivering Palm', 'Set lethal vibrations in a creature you hit (3 ki).', true),
      f(18, 'Empty Body', 'Spend ki to become invisible or step into the Ethereal Plane.'),
      f(20, 'Perfect Self', 'Regain 4 ki when you roll initiative with none left.'),
    ],
  },
  {
    id: 'paladin',
    name: 'Paladin',
    description: 'A holy warrior bound by a sacred oath.',
    hitDie: 10,
    primaryAbilities: ['str', 'cha'],
    savingThrows: ['wis', 'cha'],
    armorProficiencies: ['light', 'medium', 'heavy', 'shield'],
    weaponProficiencies: { categories: ['simple', 'martial'], specific: [] },
    toolProficiencies: [],
    skillChoices: { count: 2, from: ['athletics', 'insight', 'intimidation', 'medicine', 'persuasion', 'religion'] },
    equipment: {
      fixed: [{ armor: 'chain_mail' }, { gear: 'holy_symbol' }],
      choices: [
        { id: 'weapons', label: 'Weapons', options: [
          { id: 'sword_board', label: 'Longsword and shield', items: [{ weapon: 'longsword' }, { armor: 'shield' }] },
          { id: 'two_martial', label: 'Greatsword and longsword', items: [{ weapon: 'greatsword' }, { weapon: 'longsword' }] },
        ] },
        { id: 'secondary', label: 'Secondary', options: [
          { id: 'javelins', label: 'Five javelins', items: [{ weapon: 'javelin', quantity: 5 }] },
          { id: 'mace', label: 'Mace', items: [{ weapon: 'mace' }] },
        ] },
        { id: 'pack', label: 'Pack', options: [
          { id: 'priest', label: "Priest's pack", items: [{ gear: 'priests_pack' }] },
          { id: 'explorer', label: "Explorer's pack", items: [{ gear: 'explorers_pack' }] },
        ] },
      ],
    },
    startingGold: 10,
    subclass: { id: 'devotion', name: 'Oath of Devotion', level: 3, description: 'The classic knight sworn to honesty, courage, and mercy.' },
    asiLevels: STD_ASI,
    attacksByLevel: EXTRA_ATTACK_5,
    fightingStyleLevel: 2,
    fightingStyles: ['defense', 'dueling', 'great_weapon_fighting', 'protection'],
    spellcasting: {
      ability: 'cha', type: 'half', style: 'prepared', startsAt: 2,
      subclassSpells: [
        { level: 3, spells: ['protection_from_evil_and_good', 'sanctuary'] },
        { level: 5, spells: ['lesser_restoration', 'zone_of_truth'] },
      ],
    },
    resources: [
      { id: 'lay_on_hands', name: 'Lay on Hands pool (HP)', recharge: 'long', formula: 'level_x5' },
      { id: 'channel_divinity', name: 'Channel Divinity', recharge: 'short_or_long', byLevel: lv([[3, 1]]) },
    ],
    features: [
      f(1, 'Divine Sense', 'Action: sense celestials, fiends, and undead within 60 ft (1 + Cha mod uses per long rest).'),
      f(1, 'Lay on Hands', 'Pool of healing equal to 5 × paladin level; also cures disease or poison for 5 points.'),
      f(2, 'Fighting Style', 'Adopt a fighting style specialty.'),
      f(2, 'Spellcasting', 'Prepare paladin spells (Cha mod + half level) and cast using Charisma.'),
      f(2, 'Divine Smite', 'Expend a spell slot on a melee hit for +2d8 radiant (+1d8 per slot level above 1st, +1d8 vs undead/fiends).'),
      f(3, 'Divine Health', 'Immune to disease.'),
      f(3, 'Oath Spells', 'Always-prepared Devotion spells.', true),
      f(3, 'Channel Divinity: Sacred Weapon', 'Add Cha mod to attack rolls with one weapon for 1 minute; it sheds light.', true),
      f(3, 'Channel Divinity: Turn the Unholy', 'Fiends and undead within 30 ft must make a Wis save or be turned.', true),
      f(5, 'Extra Attack', 'Attack twice when you take the Attack action.'),
      f(6, 'Aura of Protection', 'You and allies within 10 ft add your Cha mod (min +1) to saving throws.'),
      f(7, 'Aura of Devotion', "You and allies within 10 ft can't be charmed.", true),
      f(10, 'Aura of Courage', "You and allies within 10 ft can't be frightened."),
      f(11, 'Improved Divine Smite', 'Melee weapon hits deal an extra 1d8 radiant.'),
      f(14, 'Cleansing Touch', 'Action: end one spell on yourself or a willing creature (Cha mod uses per long rest).'),
      f(15, 'Purity of Spirit', 'Always under the effect of protection from evil and good.', true),
      f(18, 'Aura Improvements', 'Your auras extend to 30 ft.'),
      f(20, 'Holy Nimbus', 'Emanate radiant light that damages enemies and grants advantage on saves against fiends and undead.', true),
    ],
  },
  {
    id: 'ranger',
    name: 'Ranger',
    description: 'A hunter and tracker at home in the wild.',
    hitDie: 10,
    primaryAbilities: ['dex', 'wis'],
    savingThrows: ['str', 'dex'],
    armorProficiencies: ['light', 'medium', 'shield'],
    weaponProficiencies: { categories: ['simple', 'martial'], specific: [] },
    toolProficiencies: [],
    skillChoices: { count: 3, from: ['animal_handling', 'athletics', 'insight', 'investigation', 'nature', 'perception', 'stealth', 'survival'] },
    equipment: {
      fixed: [{ weapon: 'longbow' }, { gear: 'arrows', quantity: 20 }],
      choices: [
        { id: 'armor', label: 'Armor', options: [
          { id: 'scale', label: 'Scale mail', items: [{ armor: 'scale_mail' }] },
          { id: 'leather', label: 'Leather armor', items: [{ armor: 'leather' }] },
        ] },
        { id: 'melee', label: 'Melee weapons', options: [
          { id: 'shortswords', label: 'Two shortswords', items: [{ weapon: 'shortsword', quantity: 2 }] },
          { id: 'handaxes', label: 'Two handaxes', items: [{ weapon: 'handaxe', quantity: 2 }] },
        ] },
        { id: 'pack', label: 'Pack', options: [
          { id: 'dungeoneer', label: "Dungeoneer's pack", items: [{ gear: 'dungeoneers_pack' }] },
          { id: 'explorer', label: "Explorer's pack", items: [{ gear: 'explorers_pack' }] },
        ] },
      ],
    },
    startingGold: 10,
    subclass: { id: 'hunter', name: 'Hunter', level: 3, description: 'A bulwark between civilization and the terrors of the wild.' },
    asiLevels: STD_ASI,
    attacksByLevel: EXTRA_ATTACK_5,
    fightingStyleLevel: 2,
    fightingStyles: ['archery', 'defense', 'dueling', 'two_weapon_fighting'],
    spellcasting: {
      ability: 'wis', type: 'half', style: 'known', startsAt: 2,
      spellsKnown: [0, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11],
    },
    resources: [],
    features: [
      f(1, 'Favored Enemy', 'Advantage on Survival checks to track, and Int checks to recall information about a chosen enemy type.'),
      f(1, 'Natural Explorer', 'Expertise-like benefits while traveling in a chosen terrain.'),
      f(2, 'Fighting Style', 'Adopt a fighting style specialty.'),
      f(2, 'Spellcasting', 'Cast ranger spells using Wisdom.'),
      f(3, "Hunter's Prey", 'Choose Colossus Slayer (+1d8 once per turn vs a wounded target), Giant Killer, or Horde Breaker.', true),
      f(3, 'Primeval Awareness', 'Spend a spell slot to sense certain creature types nearby.'),
      f(5, 'Extra Attack', 'Attack twice when you take the Attack action.'),
      f(7, 'Defensive Tactics', 'Choose Escape the Horde, Multiattack Defense, or Steel Will.', true),
      f(8, "Land's Stride", 'Nonmagical difficult terrain costs no extra movement.'),
      f(10, 'Hide in Plain Sight', 'Camouflage yourself for +10 to Stealth while motionless.'),
      f(11, 'Multiattack', 'Choose Volley or Whirlwind Attack.', true),
      f(14, 'Vanish', 'Hide as a bonus action; cannot be tracked nonmagically.'),
      f(15, "Superior Hunter's Defense", 'Choose Evasion, Stand Against the Tide, or Uncanny Dodge.', true),
      f(18, 'Feral Senses', 'No disadvantage attacking creatures you cannot see; aware of invisible creatures within 30 ft.'),
      f(20, 'Foe Slayer', 'Once per turn add Wis mod to an attack or damage roll against a favored enemy.'),
    ],
  },
  {
    id: 'rogue',
    name: 'Rogue',
    description: 'A scoundrel who relies on stealth, skill, and precision.',
    hitDie: 8,
    primaryAbilities: ['dex'],
    savingThrows: ['dex', 'int'],
    armorProficiencies: ['light'],
    weaponProficiencies: { categories: ['simple'], specific: ['hand_crossbow', 'longsword', 'rapier', 'shortsword'] },
    toolProficiencies: ["Thieves' tools"],
    skillChoices: { count: 4, from: ['acrobatics', 'athletics', 'deception', 'insight', 'intimidation', 'investigation', 'perception', 'performance', 'persuasion', 'sleight_of_hand', 'stealth'] },
    equipment: {
      fixed: [{ armor: 'leather' }, { weapon: 'dagger', quantity: 2 }, { gear: 'thieves_tools' }],
      choices: [
        { id: 'weapon', label: 'Weapon', options: [
          { id: 'rapier', label: 'Rapier', items: [{ weapon: 'rapier' }] },
          { id: 'shortsword', label: 'Shortsword', items: [{ weapon: 'shortsword' }] },
        ] },
        { id: 'ranged', label: 'Second weapon', options: [
          { id: 'shortbow', label: 'Shortbow and 20 arrows', items: [{ weapon: 'shortbow' }, { gear: 'arrows', quantity: 20 }] },
          { id: 'shortsword', label: 'Shortsword', items: [{ weapon: 'shortsword' }] },
        ] },
        { id: 'pack', label: 'Pack', options: [
          { id: 'burglar', label: "Burglar's pack", items: [{ gear: 'burglars_pack' }] },
          { id: 'dungeoneer', label: "Dungeoneer's pack", items: [{ gear: 'dungeoneers_pack' }] },
          { id: 'explorer', label: "Explorer's pack", items: [{ gear: 'explorers_pack' }] },
        ] },
      ],
    },
    startingGold: 10,
    subclass: { id: 'thief', name: 'Thief', level: 3, description: 'Burglars, treasure hunters, and quick hands.' },
    asiLevels: [4, 8, 10, 12, 16, 19],
    attacksByLevel: ONE_ATTACK,
    expertiseLevels: [1, 6],
    resources: [],
    features: [
      f(1, 'Expertise', 'Double proficiency for two chosen proficient skills (or thieves\u2019 tools); two more at 6th.'),
      f(1, 'Sneak Attack', 'Once per turn, deal extra damage (1d6, +1d6 every odd level) with a finesse or ranged weapon when you have advantage or an ally is next to the target.'),
      f(1, "Thieves' Cant", 'A secret mix of jargon and signs known to rogues.'),
      f(2, 'Cunning Action', 'Bonus action: Dash, Disengage, or Hide.'),
      f(3, 'Fast Hands', 'Use Cunning Action for Sleight of Hand, thieves\u2019 tools, or Use an Object.', true),
      f(3, 'Second-Story Work', 'Climbing costs no extra movement; longer running jumps.', true),
      f(5, 'Uncanny Dodge', 'Reaction: halve the damage of an attack that hits you.'),
      f(7, 'Evasion', 'Dex saves for half damage deal none on success, half on failure.'),
      f(9, 'Supreme Sneak', 'Advantage on Stealth if you move no more than half speed.', true),
      f(11, 'Reliable Talent', 'Treat a d20 roll of 9 or lower as 10 on proficient ability checks.'),
      f(13, 'Use Magic Device', 'Ignore class, race, and level requirements on magic items.', true),
      f(14, 'Blindsense', 'Aware of hidden or invisible creatures within 10 ft if you can hear.'),
      f(15, 'Slippery Mind', 'Proficiency in Wisdom saving throws.'),
      f(17, "Thief's Reflexes", 'Take two turns in the first round of combat.', true),
      f(18, 'Elusive', 'No attack roll has advantage against you while you are not incapacitated.'),
      f(20, 'Stroke of Luck', 'Turn a miss into a hit or a failed check into a 20, once per short rest.'),
    ],
  },
  {
    id: 'sorcerer',
    name: 'Sorcerer',
    description: 'A spellcaster whose magic is an inborn gift.',
    hitDie: 6,
    primaryAbilities: ['cha'],
    savingThrows: ['con', 'cha'],
    armorProficiencies: [],
    weaponProficiencies: { categories: [], specific: ['dagger', 'dart', 'sling', 'quarterstaff', 'light_crossbow'] },
    toolProficiencies: [],
    skillChoices: { count: 2, from: ['arcana', 'deception', 'insight', 'intimidation', 'persuasion', 'religion'] },
    equipment: {
      fixed: [{ weapon: 'dagger', quantity: 2 }],
      choices: [
        { id: 'weapon', label: 'Weapon', options: [
          { id: 'crossbow', label: 'Light crossbow and 20 bolts', items: [{ weapon: 'light_crossbow' }, { gear: 'bolts', quantity: 20 }] },
          { id: 'quarterstaff', label: 'Quarterstaff', items: [{ weapon: 'quarterstaff' }] },
        ] },
        { id: 'focus', label: 'Focus', options: [
          { id: 'pouch', label: 'Component pouch', items: [{ gear: 'component_pouch' }] },
          { id: 'focus', label: 'Arcane focus', items: [{ gear: 'arcane_focus' }] },
        ] },
        { id: 'pack', label: 'Pack', options: [
          { id: 'dungeoneer', label: "Dungeoneer's pack", items: [{ gear: 'dungeoneers_pack' }] },
          { id: 'explorer', label: "Explorer's pack", items: [{ gear: 'explorers_pack' }] },
        ] },
      ],
    },
    startingGold: 10,
    subclass: { id: 'draconic', name: 'Draconic Bloodline', level: 1, description: 'Magic from a draconic ancestor.' },
    asiLevels: STD_ASI,
    attacksByLevel: ONE_ATTACK,
    spellcasting: {
      ability: 'cha', type: 'full', style: 'known', startsAt: 1,
      cantripsKnown: lv([[1, 4], [4, 5], [10, 6]]),
      spellsKnown: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 13, 13, 14, 14, 15, 15, 15, 15],
    },
    resources: [{ id: 'sorcery_points', name: 'Sorcery points', recharge: 'long', formula: 'level_from_2' }],
    features: [
      f(1, 'Spellcasting', 'Cast sorcerer spells using Charisma.'),
      f(1, 'Dragon Ancestor', 'Choose a dragon type; speak Draconic; double proficiency on Cha checks with dragons.', true),
      f(1, 'Draconic Resilience', 'HP maximum +1 per sorcerer level; without armor, AC = 13 + Dex mod.', true),
      f(2, 'Font of Magic', 'Sorcery points equal to your level; convert between points and spell slots.'),
      f(3, 'Metamagic', 'Learn two Metamagic options to twist your spells (more at 10th and 17th).'),
      f(6, 'Elemental Affinity', 'Add Cha mod to damage of spells matching your ancestry; spend 1 point for resistance.', true),
      f(14, 'Dragon Wings', 'Sprout wings for a flying speed equal to your speed.', true),
      f(18, 'Draconic Presence', 'Spend 5 points for an aura of awe or fear.', true),
      f(20, 'Sorcerous Restoration', 'Regain 4 sorcery points on a short rest.'),
    ],
  },
  {
    id: 'warlock',
    name: 'Warlock',
    description: 'A wielder of magic granted by a pact with an otherworldly patron.',
    hitDie: 8,
    primaryAbilities: ['cha'],
    savingThrows: ['wis', 'cha'],
    armorProficiencies: ['light'],
    weaponProficiencies: { categories: ['simple'], specific: [] },
    toolProficiencies: [],
    skillChoices: { count: 2, from: ['arcana', 'deception', 'history', 'intimidation', 'investigation', 'nature', 'religion'] },
    equipment: {
      fixed: [{ armor: 'leather' }, { weapon: 'dagger', quantity: 2 }],
      choices: [
        { id: 'weapon', label: 'Weapon', options: [
          { id: 'crossbow', label: 'Light crossbow and 20 bolts', items: [{ weapon: 'light_crossbow' }, { gear: 'bolts', quantity: 20 }] },
          { id: 'quarterstaff', label: 'Quarterstaff', items: [{ weapon: 'quarterstaff' }] },
        ] },
        { id: 'simple', label: 'Simple weapon', options: [
          { id: 'spear', label: 'Spear', items: [{ weapon: 'spear' }] },
          { id: 'mace', label: 'Mace', items: [{ weapon: 'mace' }] },
          { id: 'sickle', label: 'Sickle', items: [{ weapon: 'sickle' }] },
        ] },
        { id: 'focus', label: 'Focus', options: [
          { id: 'pouch', label: 'Component pouch', items: [{ gear: 'component_pouch' }] },
          { id: 'focus', label: 'Arcane focus', items: [{ gear: 'arcane_focus' }] },
        ] },
        { id: 'pack', label: 'Pack', options: [
          { id: 'scholar', label: "Scholar's pack", items: [{ gear: 'scholars_pack' }] },
          { id: 'dungeoneer', label: "Dungeoneer's pack", items: [{ gear: 'dungeoneers_pack' }] },
        ] },
      ],
    },
    startingGold: 10,
    subclass: { id: 'fiend', name: 'The Fiend', level: 1, description: 'A pact with a being from the lower planes.' },
    asiLevels: STD_ASI,
    attacksByLevel: ONE_ATTACK,
    spellcasting: {
      ability: 'cha', type: 'pact', style: 'known', startsAt: 1,
      cantripsKnown: lv([[1, 2], [4, 3], [10, 4]]),
      spellsKnown: [2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 12, 12, 13, 13, 14, 14, 15, 15],
      expandedList: [
        { level: 1, spells: ['burning_hands', 'command'] },
        { level: 3, spells: ['blindness_deafness', 'scorching_ray'] },
      ],
    },
    resources: [],
    features: [
      f(1, 'Pact Magic', 'Cast warlock spells using Charisma; all slots are the same level and recharge on a short rest.'),
      f(1, "Dark One's Blessing", 'Gain temporary HP (Cha mod + warlock level) when you reduce a hostile creature to 0 HP.', true),
      f(1, 'Expanded Spell List', 'Fiend spells added to your warlock list.', true),
      f(2, 'Eldritch Invocations', 'Learn two invocations (more as you level).'),
      f(3, 'Pact Boon', 'Choose Pact of the Chain, Blade, or Tome.'),
      f(6, "Dark One's Own Luck", 'Add a d10 to an ability check or save once per short rest.', true),
      f(10, 'Fiendish Resilience', 'Choose a damage type to resist after each rest.', true),
      f(11, 'Mystic Arcanum', 'Cast one 6th-level spell once per long rest (7th at 13th, 8th at 15th, 9th at 17th).'),
      f(14, 'Hurl Through Hell', 'Send a creature you hit through the lower planes for 10d10 psychic damage, once per long rest.', true),
      f(20, 'Eldritch Master', 'Regain all pact slots by entreating your patron for 1 minute, once per long rest.'),
    ],
  },
  {
    id: 'wizard',
    name: 'Wizard',
    description: 'A scholarly magic-user who studies the arcane.',
    hitDie: 6,
    primaryAbilities: ['int'],
    savingThrows: ['int', 'wis'],
    armorProficiencies: [],
    weaponProficiencies: { categories: [], specific: ['dagger', 'dart', 'sling', 'quarterstaff', 'light_crossbow'] },
    toolProficiencies: [],
    skillChoices: { count: 2, from: ['arcana', 'history', 'insight', 'investigation', 'medicine', 'religion'] },
    equipment: {
      fixed: [{ gear: 'spellbook' }],
      choices: [
        { id: 'weapon', label: 'Weapon', options: [
          { id: 'quarterstaff', label: 'Quarterstaff', items: [{ weapon: 'quarterstaff' }] },
          { id: 'dagger', label: 'Dagger', items: [{ weapon: 'dagger' }] },
        ] },
        { id: 'focus', label: 'Focus', options: [
          { id: 'pouch', label: 'Component pouch', items: [{ gear: 'component_pouch' }] },
          { id: 'focus', label: 'Arcane focus', items: [{ gear: 'arcane_focus' }] },
        ] },
        { id: 'pack', label: 'Pack', options: [
          { id: 'scholar', label: "Scholar's pack", items: [{ gear: 'scholars_pack' }] },
          { id: 'explorer', label: "Explorer's pack", items: [{ gear: 'explorers_pack' }] },
        ] },
      ],
    },
    startingGold: 10,
    subclass: { id: 'evocation', name: 'School of Evocation', level: 2, description: 'Specialists in raw elemental power.' },
    asiLevels: STD_ASI,
    attacksByLevel: ONE_ATTACK,
    spellcasting: {
      ability: 'int', type: 'full', style: 'prepared', startsAt: 1,
      cantripsKnown: lv([[1, 3], [4, 4], [10, 5]]),
    },
    resources: [{ id: 'arcane_recovery', name: 'Arcane Recovery', recharge: 'long', byLevel: lv([[1, 1]]) }],
    features: [
      f(1, 'Spellcasting', 'Prepare wizard spells from your spellbook (Int mod + level) and cast using Intelligence.'),
      f(1, 'Arcane Recovery', 'Once per day on a short rest, recover spell slots totaling up to half your wizard level (rounded up).'),
      f(2, 'Evocation Savant', 'Copying evocation spells costs half the time and gold.', true),
      f(2, 'Sculpt Spells', 'Protect chosen allies from your evocation spells.', true),
      f(6, 'Potent Cantrip', 'Creatures that succeed on a save against your cantrip still take half damage.', true),
      f(10, 'Empowered Evocation', 'Add Int mod to one damage roll of a wizard evocation spell.', true),
      f(14, 'Overchannel', 'Deal maximum damage with a spell of 5th level or lower (risking necrotic damage on repeats).', true),
      f(18, 'Spell Mastery', 'Cast a chosen 1st- and 2nd-level spell at will.'),
      f(20, 'Signature Spells', 'Two 3rd-level spells always prepared, each castable once per short rest for free.'),
    ],
  },
];

export function classById(id: string): ClassData | undefined {
  return CLASSES.find((c) => c.id === id);
}

/** Full-caster slot table (index 0 = caster level 1). */
export const FULL_CASTER_SLOTS: number[][] = [
  [2], [3], [4, 2], [4, 3], [4, 3, 2], [4, 3, 3], [4, 3, 3, 1], [4, 3, 3, 2], [4, 3, 3, 3, 1], [4, 3, 3, 3, 2],
  [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 2, 1, 1, 1], [4, 3, 3, 3, 2, 1, 1, 1, 1], [4, 3, 3, 3, 3, 1, 1, 1, 1], [4, 3, 3, 3, 3, 2, 1, 1, 1],
  [4, 3, 3, 3, 3, 2, 2, 1, 1],
];

/** Warlock pact magic: number of slots and slot level by warlock level. */
export const PACT_SLOTS: Array<{ slots: number; level: number }> = [
  { slots: 1, level: 1 }, { slots: 2, level: 1 }, { slots: 2, level: 2 }, { slots: 2, level: 2 }, { slots: 2, level: 3 },
  { slots: 2, level: 3 }, { slots: 2, level: 4 }, { slots: 2, level: 4 }, { slots: 2, level: 5 }, { slots: 2, level: 5 },
  { slots: 3, level: 5 }, { slots: 3, level: 5 }, { slots: 3, level: 5 }, { slots: 3, level: 5 }, { slots: 3, level: 5 },
  { slots: 3, level: 5 }, { slots: 4, level: 5 }, { slots: 4, level: 5 }, { slots: 4, level: 5 }, { slots: 4, level: 5 },
];

/** Spell slots by slot level (1-indexed keys) for a class at a level. */
export function spellSlotsFor(cls: ClassData, level: number): Record<number, number> {
  const sc = cls.spellcasting;
  const out: Record<number, number> = {};
  if (!sc || level < sc.startsAt) return out;
  let row: number[] = [];
  if (sc.type === 'full') row = FULL_CASTER_SLOTS[level - 1] ?? [];
  else if (sc.type === 'half') row = level >= 2 ? (FULL_CASTER_SLOTS[Math.ceil(level / 2) - 1] ?? []) : [];
  else if (sc.type === 'pact') {
    const p = PACT_SLOTS[level - 1]!;
    out[p.level] = p.slots;
    return out;
  }
  row.forEach((n, i) => {
    if (n > 0) out[i + 1] = n;
  });
  return out;
}

export function maxSpellLevelFor(cls: ClassData, level: number): number {
  const slots = spellSlotsFor(cls, level);
  const levels = Object.keys(slots).map(Number);
  return levels.length ? Math.max(...levels) : 0;
}

export function featuresUpTo(cls: ClassData, level: number): ClassFeature[] {
  return cls.features.filter((x) => x.level <= level);
}

export function martialArtsDie(level: number): string {
  if (level >= 17) return '1d10';
  if (level >= 11) return '1d8';
  if (level >= 5) return '1d6';
  return '1d4';
}

export function monkSpeedBonus(level: number): number {
  if (level >= 18) return 30;
  if (level >= 14) return 25;
  if (level >= 10) return 20;
  if (level >= 6) return 15;
  if (level >= 2) return 10;
  return 0;
}

export function sneakAttackDice(level: number): string {
  return `${Math.ceil(level / 2)}d6`;
}

export function rageDamage(level: number): number {
  if (level >= 16) return 4;
  if (level >= 9) return 3;
  return 2;
}
