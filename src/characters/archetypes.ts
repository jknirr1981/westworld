/**
 * Genre archetypes: every genre re-skins the 12 SRD classes on the same
 * mechanical backbone (hit dice, proficiencies, features, spell math).
 * Only names, flavor text, ability labels, and item names change.
 */
import type { Ability, SkillId } from './data/abilities.js';
import type { WeaponData, ArmorData } from './data/equipment.js';

export type GenreId = 'fantasy' | 'scifi' | 'spy' | 'wwii' | 'custom';

export interface Archetype {
  classId: string;
  name: string;
  description: string;
}

export interface GenreProfile {
  id: GenreId;
  /** Labels for the six abilities. */
  abilityLabels: Record<Ability, string>;
  /** Relabelled skills (others keep SRD names). */
  skillLabels: Partial<Record<SkillId, string>>;
  /** What the class magic list is called in this genre. */
  powersLabel: string;
  archetypes: Record<string, Archetype>;
  /** Template stat id → SRD ability that drives it. */
  statProjection: Record<string, Ability>;
  weaponNames: Record<string, string>;
  armorNames: Record<string, string>;
  gearNames: Record<string, string>;
  /** Item category ids for the matching template. */
  categories: { meleeWeapon: string; rangedWeapon: string; armor: string; gear: string; healing: string };
  damageType: (w: WeaponData) => string | undefined;
  currencyResource?: string;
}

const SRD_LABELS: Record<Ability, string> = {
  str: 'Strength',
  dex: 'Dexterity',
  con: 'Constitution',
  int: 'Intelligence',
  wis: 'Wisdom',
  cha: 'Charisma',
};

const arch = (classId: string, name: string, description: string): [string, Archetype] => [
  classId,
  { classId, name, description },
];

const FANTASY: GenreProfile = {
  id: 'fantasy',
  abilityLabels: SRD_LABELS,
  skillLabels: {},
  powersLabel: 'Spells',
  archetypes: Object.fromEntries(
    [
      ['barbarian', 'Barbarian'],
      ['bard', 'Bard'],
      ['cleric', 'Cleric'],
      ['druid', 'Druid'],
      ['fighter', 'Fighter'],
      ['monk', 'Monk'],
      ['paladin', 'Paladin'],
      ['ranger', 'Ranger'],
      ['rogue', 'Rogue'],
      ['sorcerer', 'Sorcerer'],
      ['warlock', 'Warlock'],
      ['wizard', 'Wizard'],
    ].map(([id, name]) => arch(id!, name!, '')),
  ),
  statProjection: {
    strength: 'str',
    dexterity: 'dex',
    constitution: 'con',
    intelligence: 'int',
    wisdom: 'wis',
    charisma: 'cha',
  },
  weaponNames: {},
  armorNames: {},
  gearNames: {},
  categories: { meleeWeapon: 'weapon', rangedWeapon: 'weapon', armor: 'armor', gear: 'adventuring_gear', healing: 'potion' },
  damageType: (w) => w.damageType,
  currencyResource: 'gp',
};

const SCIFI: GenreProfile = {
  id: 'scifi',
  abilityLabels: { str: 'Physique', dex: 'Agility', con: 'Endurance', int: 'Intellect', wis: 'Instinct', cha: 'Presence' },
  skillLabels: { arcana: 'Tech Lore', religion: 'Culture', nature: 'Xenobiology', animal_handling: 'Creature Handling', history: 'Galactic History' },
  powersLabel: 'Tech & psionic powers',
  archetypes: Object.fromEntries([
    arch('barbarian', 'Shock Trooper', 'Combat-stim berserker who wades into the breach.'),
    arch('bard', 'Envoy', 'Silver-tongued negotiator who rallies the crew.'),
    arch('cleric', 'Medic', 'Field surgeon with nanite healing and a steady hand.'),
    arch('druid', 'Xenobiologist', 'Bio-engineer who bends alien ecosystems to their will.'),
    arch('fighter', 'Soldier', 'Professional trooper trained on every weapon in the locker.'),
    arch('monk', 'Zero-G Brawler', 'Augmented martial artist built for close quarters.'),
    arch('paladin', 'Guardian', 'Sworn protector in powered armor.'),
    arch('ranger', 'Scout', 'Long-range recon specialist and tracker.'),
    arch('rogue', 'Pilot', 'Hotshot flyer, smuggler, and fixer with quick hands.'),
    arch('sorcerer', 'Psion', 'Born with raw psionic talent.'),
    arch('warlock', 'Augment', 'Runs on corporate-patron cybernetics with strings attached.'),
    arch('wizard', 'Hacker', 'Codes reality one exploit at a time.'),
  ]),
  statProjection: { physique: 'str', agility: 'dex', intellect: 'int', hacking: 'int', piloting: 'dex', presence: 'cha' },
  weaponNames: {
    club: 'Stun baton', dagger: 'Vibro-knife', greatclub: 'Heavy stun baton', handaxe: 'Throwing hatchet', javelin: 'Shock javelin',
    light_hammer: 'Pneumatic hammer', mace: 'Shock mace', quarterstaff: 'Telescoping staff', sickle: 'Mono-hook', spear: 'Arc spear',
    light_crossbow: 'Carbine', dart: 'Needle darts', shortbow: 'Needle rifle', sling: 'Mag-sling', battleaxe: 'Plasma axe',
    flail: 'Chain flail', glaive: 'Plasma glaive', greataxe: 'Power cleaver', greatsword: 'Plasma greatsword', halberd: 'Arc halberd',
    lance: 'Lance', longsword: 'Mono-sword', maul: 'Power maul', morningstar: 'Spiked baton', pike: 'Breach pike', rapier: 'Duelist foil',
    scimitar: 'Curved vibro-blade', shortsword: 'Vibro-blade', trident: 'Trident', war_pick: 'Breach pick', warhammer: 'Gravity hammer',
    whip: 'Arc whip', blowgun: 'Dart pistol', hand_crossbow: 'Holdout blaster', heavy_crossbow: 'Heavy rail rifle', longbow: 'Pulse rifle',
  },
  armorNames: {
    padded: 'Padded flight suit', leather: 'Flight jacket', studded_leather: 'Reinforced jumpsuit', hide: 'Scav plating',
    chain_shirt: 'Mesh vest', scale_mail: 'Composite armor', breastplate: 'Ceramic breastplate', half_plate: 'Tactical half-suit',
    ring_mail: 'Old ring armor', chain_mail: 'Combat hardsuit', splint: 'Assault exo-suit', plate: 'Powered armor', shield: 'Energy shield',
  },
  gearNames: {
    explorers_pack: 'Survey kit', dungeoneers_pack: 'Breach kit', priests_pack: 'Medic kit', scholars_pack: 'Data slate kit',
    diplomats_pack: 'Diplomatic kit', entertainers_pack: 'Performer kit', burglars_pack: 'Infiltration kit', holy_symbol: 'Med scanner',
    component_pouch: 'Tool belt', arcane_focus: 'Neural interface', druidic_focus: 'Bio-sampler', spellbook: 'Code deck', lute: 'Holo-lyre',
    thieves_tools: 'Bypass kit', arrows: 'Power cells', bolts: 'Power cells', prayer_book: 'Field manual', incense: 'Stim sticks',
    vestments: 'Uniform', common_clothes: 'Station fatigues', herbalism_kit: 'Chem kit', potion_of_healing: 'Med-gel pack',
  },
  categories: { meleeWeapon: 'weapon', rangedWeapon: 'weapon', armor: 'armor', gear: 'gadget', healing: 'consumable' },
  damageType: (w) => (w.kind === 'ranged' ? 'energy' : 'kinetic'),
  currencyResource: 'credits',
};

const SPY: GenreProfile = {
  id: 'spy',
  abilityLabels: { str: 'Fitness', dex: 'Agility', con: 'Toughness', int: 'Intellect', wis: 'Awareness', cha: 'Charm' },
  skillLabels: { arcana: 'Tradecraft', religion: 'Culture', nature: 'Science', animal_handling: 'Animal Handling', history: 'History' },
  powersLabel: 'Gadgets & tricks',
  archetypes: Object.fromEntries([
    arch('barbarian', 'Enforcer', 'Heavy hitter who shrugs off punishment.'),
    arch('bard', 'Face', 'Charmer who talks the team into (and out of) anywhere.'),
    arch('cleric', 'Handler', 'Keeps the team alive and on mission.'),
    arch('druid', 'Chemist', 'Toxins, compounds, and nature turned into tools.'),
    arch('fighter', 'Operative', 'Field agent trained in every weapon and vehicle.'),
    arch('monk', 'Martial Artist', 'Unarmed specialist who never needs a weapon.'),
    arch('paladin', 'Bodyguard', 'Sworn protector of the principal.'),
    arch('ranger', 'Marksman', 'Sniper and tracker with infinite patience.'),
    arch('rogue', 'Infiltrator', 'Ghost who gets in, gets it, and gets out.'),
    arch('sorcerer', 'Wildcard', 'Improviser with uncanny, unexplained luck.'),
    arch('warlock', 'Double Agent', 'Draws power from a dangerous secret patron.'),
    arch('wizard', 'Tech', 'Gadget-builder and code-breaker.'),
  ]),
  statProjection: { fitness: 'str', agility: 'dex', intellect: 'int', charm: 'cha', stealth: 'dex', marksmanship: 'dex' },
  weaponNames: {
    club: 'Collapsible baton', dagger: 'Combat knife', greatclub: 'Tire iron', handaxe: 'Tactical hatchet', javelin: 'Throwing spike',
    light_hammer: 'Hammer', mace: 'Sap', quarterstaff: 'Walking cane', sickle: 'Karambit', spear: 'Harpoon gun',
    light_crossbow: 'Submachine gun', dart: 'Tranquilizer darts', shortbow: 'Compact rifle', sling: 'Slingshot', battleaxe: 'Fire axe',
    flail: 'Chain', glaive: 'Machete', greataxe: 'Fire axe (two-handed)', greatsword: 'Katana', halberd: 'Boat hook', lance: 'Lance',
    longsword: 'Sword cane', maul: 'Sledgehammer', morningstar: 'Knuckle-duster', pike: 'Pike', rapier: 'Swordstick', scimitar: 'Kukri',
    shortsword: 'Tactical knife', trident: 'Speargun', war_pick: 'Ice axe', warhammer: 'Crowbar', whip: 'Garrote wire',
    blowgun: 'Blowgun pen', hand_crossbow: 'Pocket pistol', heavy_crossbow: 'Anti-materiel rifle', longbow: 'Sniper rifle',
  },
  armorNames: {
    padded: 'Padded coat', leather: 'Tailored jacket', studded_leather: 'Armored jacket', hide: 'Heavy coat', chain_shirt: 'Kevlar undershirt',
    scale_mail: 'Tactical vest', breastplate: 'Ceramic plate vest', half_plate: 'Plate carrier', ring_mail: 'Flak vest',
    chain_mail: 'Heavy body armor', splint: 'Bomb suit (partial)', plate: 'EOD suit', shield: 'Ballistic briefcase',
  },
  gearNames: {
    explorers_pack: 'Go-bag', dungeoneers_pack: 'Breach kit', priests_pack: 'Medical kit', scholars_pack: 'Analyst kit',
    diplomats_pack: 'Embassy kit', entertainers_pack: 'Cover-identity kit', burglars_pack: 'Burglary kit', holy_symbol: 'Field medkit',
    component_pouch: 'Gadget pouch', arcane_focus: 'Smartwatch rig', druidic_focus: 'Chem vials', spellbook: 'Encrypted laptop',
    lute: 'Guitar case', thieves_tools: 'Lockpick set', arrows: 'Ammo magazines', bolts: 'Ammo magazines', prayer_book: 'Codebook',
    incense: 'Smoke pellets', vestments: 'Formal wear', common_clothes: 'Street clothes', herbalism_kit: 'Chem kit', potion_of_healing: 'Medkit',
  },
  categories: { meleeWeapon: 'melee', rangedWeapon: 'firearm', armor: 'gadget', gear: 'gadget', healing: 'consumable' },
  damageType: (w) => (w.kind === 'ranged' ? 'ballistic' : w.damageType === 'bludgeoning' ? 'blunt' : 'edged'),
  currencyResource: 'cash',
};

const WWII: GenreProfile = {
  id: 'wwii',
  abilityLabels: { str: 'Strength', dex: 'Agility', con: 'Endurance', int: 'Intellect', wis: 'Awareness', cha: 'Leadership' },
  skillLabels: { arcana: 'Codes & Ciphers', religion: 'Culture', nature: 'Fieldcraft', animal_handling: 'Animal Handling' },
  powersLabel: 'Field techniques',
  archetypes: Object.fromEntries([
    arch('barbarian', 'Assault Trooper', 'Storms positions and refuses to go down.'),
    arch('bard', 'Radio Operator', 'Keeps morale up and the lines open.'),
    arch('cleric', 'Medic', 'Combat medic who drags the squad home.'),
    arch('druid', 'Partisan', 'Resistance fighter who knows every trail and trick of the land.'),
    arch('fighter', 'Infantry', 'Rifleman trained on every weapon in the platoon.'),
    arch('monk', 'Commando', 'Close-quarters specialist trained in unarmed combat.'),
    arch('paladin', 'Officer', 'Leads from the front; the squad fights harder around them.'),
    arch('ranger', 'Sniper', 'Patient marksman and scout.'),
    arch('rogue', 'Saboteur', 'Demolitions, lockpicks, and behind-the-lines work.'),
    arch('sorcerer', 'Demolitions Expert', 'An instinct for explosives that borders on uncanny.'),
    arch('warlock', 'Intelligence Agent', 'Works for a shadowy service that grants strange resources.'),
    arch('wizard', 'Codebreaker', 'Ciphers, maps, and improvised science.'),
  ]),
  statProjection: { strength: 'str', agility: 'dex', endurance: 'con', intellect: 'int', leadership: 'cha', marksmanship: 'dex' },
  weaponNames: {
    club: 'Entrenching tool', dagger: 'Trench knife', greatclub: 'Rifle butt', handaxe: 'Hatchet', javelin: 'Stick grenade',
    light_hammer: 'Hammer', mace: 'Trench club', quarterstaff: 'Walking stick', sickle: 'Sickle', spear: 'Bayonet on rifle',
    light_crossbow: 'Submachine gun', dart: 'Throwing knives', shortbow: 'Carbine', sling: 'Sling', battleaxe: 'Fire axe',
    flail: 'Trench flail', glaive: 'Machete', greataxe: 'Felling axe', greatsword: 'Two-handed blade', halberd: 'Pike', lance: 'Lance',
    longsword: 'Officer\u2019s sabre', maul: 'Sledgehammer', morningstar: 'Spiked club', pike: 'Pike', rapier: 'Dress sword',
    scimitar: 'Machete', shortsword: 'Fighting knife', trident: 'Trident', war_pick: 'Pickaxe', warhammer: 'Sledge', whip: 'Garrote',
    blowgun: 'Silenced pistol', hand_crossbow: 'Service pistol', heavy_crossbow: 'Light machine gun', longbow: 'Scoped rifle',
  },
  armorNames: {
    padded: 'Greatcoat', leather: 'Field jacket', studded_leather: 'Reinforced jacket', hide: 'Sheepskin coat', chain_shirt: 'Flak vest',
    scale_mail: 'Steel-plate vest', breastplate: 'Body armor plate', half_plate: 'Assault armor', ring_mail: 'Old trench armor',
    chain_mail: 'Heavy flak suit', splint: 'Sapper armor', plate: 'Breaching armor', shield: 'Gun shield',
  },
  gearNames: {
    explorers_pack: 'Field pack', dungeoneers_pack: 'Sapper kit', priests_pack: 'Aid station kit', scholars_pack: 'Map case',
    diplomats_pack: 'Officer\u2019s valise', entertainers_pack: 'USO kit', burglars_pack: 'Saboteur kit', holy_symbol: 'Medic bag',
    component_pouch: 'Demolition pouch', arcane_focus: 'Field radio', druidic_focus: 'Survival kit', spellbook: 'Codebook',
    lute: 'Harmonica', thieves_tools: 'Lockpicks', arrows: 'Ammunition clips', bolts: 'Ammunition clips', prayer_book: 'Pocket bible',
    incense: 'Cigarettes', vestments: 'Dress uniform', common_clothes: 'Civilian clothes', herbalism_kit: 'Field medicine kit',
    potion_of_healing: 'Field dressing',
  },
  categories: { meleeWeapon: 'melee', rangedWeapon: 'firearm', armor: 'uniform', gear: 'container', healing: 'medical' },
  damageType: (w) => (w.kind === 'ranged' ? 'ballistic' : w.damageType === 'bludgeoning' ? 'blunt' : 'bayonet'),
  currencyResource: 'cash',
};

const PROFILES: Record<Exclude<GenreId, 'custom'>, GenreProfile> = {
  fantasy: FANTASY,
  scifi: SCIFI,
  spy: SPY,
  wwii: WWII,
};

export function genreIdFor(templateId: string): GenreId {
  return (['fantasy', 'scifi', 'spy', 'wwii'] as const).includes(templateId as never)
    ? (templateId as GenreId)
    : 'custom';
}

export interface TemplateLike {
  id: string;
  stats: Array<{ id: string; name: string; min: number; max: number }>;
  itemCategories: Array<{ id: string }>;
  damageTypes: Array<{ id: string }>;
  resources: Array<{ id: string }>;
}

const ABILITY_HINTS: Array<[RegExp, Ability]> = [
  [/^(str|strength|physique|might|brawn|power|fitness|body)/i, 'str'],
  [/^(dex|dexterity|agility|reflex|finesse|speed|stealth|marksman)/i, 'dex'],
  [/^(con|constitution|endurance|toughness|vigor|stamina|grit)/i, 'con'],
  [/^(int|intelligence|intellect|reason|logic|knowledge|tech|hack)/i, 'int'],
  [/^(wis|wisdom|awareness|perception|instinct|insight|spirit|will)/i, 'wis'],
  [/^(cha|charisma|presence|charm|leadership|social|cool)/i, 'cha'],
];

/**
 * Genre profile for a template. Custom templates get SRD-named archetypes the AI may rename,
 * a stat projection guessed from stat names, and item categories guessed from category ids.
 */
export function genreProfileFor(template: TemplateLike, renames?: Record<string, string>): GenreProfile {
  const id = genreIdFor(template.id);
  if (id !== 'custom') return PROFILES[id];
  const order: Ability[] = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
  const projection: Record<string, Ability> = {};
  template.stats.forEach((stat, i) => {
    const hint = ABILITY_HINTS.find(([re]) => re.test(stat.id) || re.test(stat.name));
    projection[stat.id] = hint ? hint[1] : order[i % 6]!;
  });
  const catIds = template.itemCategories.map((c) => c.id);
  const pick = (re: RegExp, fallback: string) => catIds.find((c) => re.test(c)) ?? fallback;
  const first = catIds[0] ?? 'gear';
  const melee = pick(/melee|weapon|blade/, first);
  const ranged = pick(/firearm|ranged|gun|weapon/, melee);
  const damageIds = template.damageTypes.map((d) => d.id);
  const physical = damageIds.find((d) => /kinetic|ballistic|physical|blunt|slash|pierc|bludg/.test(d));
  const archetypes = { ...FANTASY.archetypes };
  for (const [classId, name] of Object.entries(renames ?? {})) {
    if (archetypes[classId]) archetypes[classId] = { classId, name, description: archetypes[classId]!.description };
  }
  return {
    ...FANTASY,
    id: 'custom',
    archetypes,
    statProjection: projection,
    categories: {
      meleeWeapon: melee,
      rangedWeapon: ranged,
      armor: pick(/armor|armour|uniform|outfit|clothing|gear/, first),
      gear: pick(/gear|gadget|item|equipment|tool|container|misc/, first),
      healing: pick(/potion|consumable|medical|med|heal/, first),
    },
    damageType: (w) => (damageIds.includes(w.damageType) ? w.damageType : physical),
    currencyResource: template.resources.find((r) => /gold|gp|credit|cash|money|coin/.test(r.id))?.id,
  };
}

export function weaponDisplayName(profile: GenreProfile, w: WeaponData): string {
  return profile.weaponNames[w.id] ?? w.name;
}

export function armorDisplayName(profile: GenreProfile, a: ArmorData): string {
  return profile.armorNames[a.id] ?? a.name;
}

/** Project SRD ability scores onto a template's own stats (clamped to each stat's range). */
export function projectStats(
  profile: GenreProfile,
  template: TemplateLike,
  scores: Record<Ability, number>,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const stat of template.stats) {
    const ability = profile.statProjection[stat.id];
    const raw = ability ? scores[ability] : 10;
    out[stat.id] = Math.max(stat.min, Math.min(stat.max, raw));
  }
  return out;
}
