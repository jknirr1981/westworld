/**
 * SRD 5.1 armor and weapons tables (mechanical values only).
 * Source: System Reference Document 5.1 (CC-BY-4.0). See ../attribution.ts.
 */
export type ArmorCategory = 'light' | 'medium' | 'heavy' | 'shield';

export interface ArmorData {
  id: string;
  name: string;
  category: ArmorCategory;
  /** Base AC (shield: bonus). */
  baseAc: number;
  /** Max Dex bonus; null = unlimited, 0 = none. */
  dexCap: number | null;
  strengthReq?: number;
  stealthDisadvantage?: boolean;
  cost: string;
  weight: number;
}

export const ARMOR: ArmorData[] = [
  { id: 'padded', name: 'Padded armor', category: 'light', baseAc: 11, dexCap: null, stealthDisadvantage: true, cost: '5 gp', weight: 8 },
  { id: 'leather', name: 'Leather armor', category: 'light', baseAc: 11, dexCap: null, cost: '10 gp', weight: 10 },
  { id: 'studded_leather', name: 'Studded leather armor', category: 'light', baseAc: 12, dexCap: null, cost: '45 gp', weight: 13 },
  { id: 'hide', name: 'Hide armor', category: 'medium', baseAc: 12, dexCap: 2, cost: '10 gp', weight: 12 },
  { id: 'chain_shirt', name: 'Chain shirt', category: 'medium', baseAc: 13, dexCap: 2, cost: '50 gp', weight: 20 },
  { id: 'scale_mail', name: 'Scale mail', category: 'medium', baseAc: 14, dexCap: 2, stealthDisadvantage: true, cost: '50 gp', weight: 45 },
  { id: 'breastplate', name: 'Breastplate', category: 'medium', baseAc: 14, dexCap: 2, cost: '400 gp', weight: 20 },
  { id: 'half_plate', name: 'Half plate', category: 'medium', baseAc: 15, dexCap: 2, stealthDisadvantage: true, cost: '750 gp', weight: 40 },
  { id: 'ring_mail', name: 'Ring mail', category: 'heavy', baseAc: 14, dexCap: 0, stealthDisadvantage: true, cost: '30 gp', weight: 40 },
  { id: 'chain_mail', name: 'Chain mail', category: 'heavy', baseAc: 16, dexCap: 0, strengthReq: 13, stealthDisadvantage: true, cost: '75 gp', weight: 55 },
  { id: 'splint', name: 'Splint armor', category: 'heavy', baseAc: 17, dexCap: 0, strengthReq: 15, stealthDisadvantage: true, cost: '200 gp', weight: 60 },
  { id: 'plate', name: 'Plate armor', category: 'heavy', baseAc: 18, dexCap: 0, strengthReq: 15, stealthDisadvantage: true, cost: '1,500 gp', weight: 65 },
  { id: 'shield', name: 'Shield', category: 'shield', baseAc: 2, dexCap: null, cost: '10 gp', weight: 6 },
];

export type WeaponProperty =
  | 'ammunition'
  | 'finesse'
  | 'heavy'
  | 'light'
  | 'loading'
  | 'reach'
  | 'thrown'
  | 'two_handed'
  | 'versatile'
  | 'special';

export interface WeaponData {
  id: string;
  name: string;
  category: 'simple' | 'martial';
  kind: 'melee' | 'ranged';
  damageDice: string;
  damageType: 'slashing' | 'piercing' | 'bludgeoning';
  properties: WeaponProperty[];
  versatileDice?: string;
  range?: string;
  cost: string;
  weight: number;
}

const w = (
  id: string,
  name: string,
  category: WeaponData['category'],
  kind: WeaponData['kind'],
  damageDice: string,
  damageType: WeaponData['damageType'],
  properties: WeaponProperty[],
  extra: Partial<WeaponData> & { cost: string; weight: number },
): WeaponData => ({ id, name, category, kind, damageDice, damageType, properties, ...extra });

export const WEAPONS: WeaponData[] = [
  // Simple melee
  w('club', 'Club', 'simple', 'melee', '1d4', 'bludgeoning', ['light'], { cost: '1 sp', weight: 2 }),
  w('dagger', 'Dagger', 'simple', 'melee', '1d4', 'piercing', ['finesse', 'light', 'thrown'], { range: '20/60', cost: '2 gp', weight: 1 }),
  w('greatclub', 'Greatclub', 'simple', 'melee', '1d8', 'bludgeoning', ['two_handed'], { cost: '2 sp', weight: 10 }),
  w('handaxe', 'Handaxe', 'simple', 'melee', '1d6', 'slashing', ['light', 'thrown'], { range: '20/60', cost: '5 gp', weight: 2 }),
  w('javelin', 'Javelin', 'simple', 'melee', '1d6', 'piercing', ['thrown'], { range: '30/120', cost: '5 sp', weight: 2 }),
  w('light_hammer', 'Light hammer', 'simple', 'melee', '1d4', 'bludgeoning', ['light', 'thrown'], { range: '20/60', cost: '2 gp', weight: 2 }),
  w('mace', 'Mace', 'simple', 'melee', '1d6', 'bludgeoning', [], { cost: '5 gp', weight: 4 }),
  w('quarterstaff', 'Quarterstaff', 'simple', 'melee', '1d6', 'bludgeoning', ['versatile'], { versatileDice: '1d8', cost: '2 sp', weight: 4 }),
  w('sickle', 'Sickle', 'simple', 'melee', '1d4', 'slashing', ['light'], { cost: '1 gp', weight: 2 }),
  w('spear', 'Spear', 'simple', 'melee', '1d6', 'piercing', ['thrown', 'versatile'], { range: '20/60', versatileDice: '1d8', cost: '1 gp', weight: 3 }),
  // Simple ranged
  w('light_crossbow', 'Light crossbow', 'simple', 'ranged', '1d8', 'piercing', ['ammunition', 'loading', 'two_handed'], { range: '80/320', cost: '25 gp', weight: 5 }),
  w('dart', 'Dart', 'simple', 'ranged', '1d4', 'piercing', ['finesse', 'thrown'], { range: '20/60', cost: '5 cp', weight: 0.25 }),
  w('shortbow', 'Shortbow', 'simple', 'ranged', '1d6', 'piercing', ['ammunition', 'two_handed'], { range: '80/320', cost: '25 gp', weight: 2 }),
  w('sling', 'Sling', 'simple', 'ranged', '1d4', 'bludgeoning', ['ammunition'], { range: '30/120', cost: '1 sp', weight: 0 }),
  // Martial melee
  w('battleaxe', 'Battleaxe', 'martial', 'melee', '1d8', 'slashing', ['versatile'], { versatileDice: '1d10', cost: '10 gp', weight: 4 }),
  w('flail', 'Flail', 'martial', 'melee', '1d8', 'bludgeoning', [], { cost: '10 gp', weight: 2 }),
  w('glaive', 'Glaive', 'martial', 'melee', '1d10', 'slashing', ['heavy', 'reach', 'two_handed'], { cost: '20 gp', weight: 6 }),
  w('greataxe', 'Greataxe', 'martial', 'melee', '1d12', 'slashing', ['heavy', 'two_handed'], { cost: '30 gp', weight: 7 }),
  w('greatsword', 'Greatsword', 'martial', 'melee', '2d6', 'slashing', ['heavy', 'two_handed'], { cost: '50 gp', weight: 6 }),
  w('halberd', 'Halberd', 'martial', 'melee', '1d10', 'slashing', ['heavy', 'reach', 'two_handed'], { cost: '20 gp', weight: 6 }),
  w('lance', 'Lance', 'martial', 'melee', '1d12', 'piercing', ['reach', 'special'], { cost: '10 gp', weight: 6 }),
  w('longsword', 'Longsword', 'martial', 'melee', '1d8', 'slashing', ['versatile'], { versatileDice: '1d10', cost: '15 gp', weight: 3 }),
  w('maul', 'Maul', 'martial', 'melee', '2d6', 'bludgeoning', ['heavy', 'two_handed'], { cost: '10 gp', weight: 10 }),
  w('morningstar', 'Morningstar', 'martial', 'melee', '1d8', 'piercing', [], { cost: '15 gp', weight: 4 }),
  w('pike', 'Pike', 'martial', 'melee', '1d10', 'piercing', ['heavy', 'reach', 'two_handed'], { cost: '5 gp', weight: 18 }),
  w('rapier', 'Rapier', 'martial', 'melee', '1d8', 'piercing', ['finesse'], { cost: '25 gp', weight: 2 }),
  w('scimitar', 'Scimitar', 'martial', 'melee', '1d6', 'slashing', ['finesse', 'light'], { cost: '25 gp', weight: 3 }),
  w('shortsword', 'Shortsword', 'martial', 'melee', '1d6', 'piercing', ['finesse', 'light'], { cost: '10 gp', weight: 2 }),
  w('trident', 'Trident', 'martial', 'melee', '1d6', 'piercing', ['thrown', 'versatile'], { range: '20/60', versatileDice: '1d8', cost: '5 gp', weight: 4 }),
  w('war_pick', 'War pick', 'martial', 'melee', '1d8', 'piercing', [], { cost: '5 gp', weight: 2 }),
  w('warhammer', 'Warhammer', 'martial', 'melee', '1d8', 'bludgeoning', ['versatile'], { versatileDice: '1d10', cost: '15 gp', weight: 2 }),
  w('whip', 'Whip', 'martial', 'melee', '1d4', 'slashing', ['finesse', 'reach'], { cost: '2 gp', weight: 3 }),
  // Martial ranged
  w('blowgun', 'Blowgun', 'martial', 'ranged', '1d1', 'piercing', ['ammunition', 'loading'], { range: '25/100', cost: '10 gp', weight: 1 }),
  w('hand_crossbow', 'Hand crossbow', 'martial', 'ranged', '1d6', 'piercing', ['ammunition', 'light', 'loading'], { range: '30/120', cost: '75 gp', weight: 3 }),
  w('heavy_crossbow', 'Heavy crossbow', 'martial', 'ranged', '1d10', 'piercing', ['ammunition', 'heavy', 'loading', 'two_handed'], { range: '100/400', cost: '50 gp', weight: 18 }),
  w('longbow', 'Longbow', 'martial', 'ranged', '1d8', 'piercing', ['ammunition', 'heavy', 'two_handed'], { range: '150/600', cost: '50 gp', weight: 2 }),
];

export function armorById(id: string | undefined): ArmorData | undefined {
  if (!id) return undefined;
  return ARMOR.find((a) => a.id === id);
}

export function weaponById(id: string | undefined): WeaponData | undefined {
  if (!id) return undefined;
  return WEAPONS.find((x) => x.id === id);
}

function norm(s: string): string {
  return s.toLowerCase().replace(/[^a-z]/g, '');
}

export function weaponByName(name: string): WeaponData | undefined {
  const n = norm(name);
  return WEAPONS.find((x) => norm(x.name) === n || norm(x.id) === n);
}

export function armorByName(name: string): ArmorData | undefined {
  const n = norm(name);
  return ARMOR.find((x) => norm(x.name) === n || norm(x.id) === n || norm(x.name.replace(/ armor$/i, '')) === n);
}

/** Simple adventuring gear used by starting packs. Names only; mechanics handled by narration. */
export interface GearData {
  id: string;
  name: string;
  description: string;
  quantity?: number;
  /** Healing potion style use effect. */
  heal?: number;
}

export const GEAR: Record<string, GearData> = {
  explorers_pack: { id: 'explorers_pack', name: "Explorer's pack", description: 'Backpack, bedroll, mess kit, tinderbox, 10 torches, 10 days of rations, waterskin, 50 ft of hempen rope.' },
  dungeoneers_pack: { id: 'dungeoneers_pack', name: "Dungeoneer's pack", description: 'Backpack, crowbar, hammer, 10 pitons, 10 torches, tinderbox, 10 days of rations, waterskin, 50 ft of hempen rope.' },
  priests_pack: { id: 'priests_pack', name: "Priest's pack", description: 'Backpack, blanket, 10 candles, tinderbox, alms box, 2 blocks of incense, censer, vestments, 2 days of rations, waterskin.' },
  scholars_pack: { id: 'scholars_pack', name: "Scholar's pack", description: 'Backpack, book of lore, ink, ink pen, 10 sheets of parchment, little bag of sand, small knife.' },
  diplomats_pack: { id: 'diplomats_pack', name: "Diplomat's pack", description: 'Chest, 2 map/scroll cases, fine clothes, ink, ink pen, lamp, 2 flasks of oil, 5 sheets of paper, vial of perfume, sealing wax, soap.' },
  entertainers_pack: { id: 'entertainers_pack', name: "Entertainer's pack", description: 'Backpack, bedroll, 2 costumes, 5 candles, 5 days of rations, waterskin, disguise kit.' },
  burglars_pack: { id: 'burglars_pack', name: "Burglar's pack", description: 'Backpack, bag of 1,000 ball bearings, 10 ft of string, bell, 5 candles, crowbar, hammer, 10 pitons, hooded lantern, 2 flasks of oil, 5 days rations, tinderbox, waterskin, 50 ft of hempen rope.' },
  holy_symbol: { id: 'holy_symbol', name: 'Holy symbol', description: 'A divine spellcasting focus.' },
  component_pouch: { id: 'component_pouch', name: 'Component pouch', description: 'Holds the material components for spells.' },
  arcane_focus: { id: 'arcane_focus', name: 'Arcane focus', description: 'An orb, crystal, rod, staff, or wand used to channel arcane spells.' },
  druidic_focus: { id: 'druidic_focus', name: 'Druidic focus', description: 'A sprig of mistletoe, totem, or wooden staff used to channel druid spells.' },
  spellbook: { id: 'spellbook', name: 'Spellbook', description: "The wizard's book of spells." },
  lute: { id: 'lute', name: 'Lute', description: 'A musical instrument.' },
  thieves_tools: { id: 'thieves_tools', name: "Thieves' tools", description: 'Lockpicks, a small file, a mirror, and narrow scissors.' },
  arrows: { id: 'arrows', name: 'Arrows', description: 'Ammunition for bows.', quantity: 20 },
  bolts: { id: 'bolts', name: 'Crossbow bolts', description: 'Ammunition for crossbows.', quantity: 20 },
  prayer_book: { id: 'prayer_book', name: 'Prayer book', description: 'A book of prayers and devotions.' },
  incense: { id: 'incense', name: 'Stick of incense', description: 'Burned during rites.', quantity: 5 },
  vestments: { id: 'vestments', name: 'Vestments', description: 'Ceremonial religious garments.' },
  common_clothes: { id: 'common_clothes', name: 'Common clothes', description: 'Plain everyday clothes.' },
  herbalism_kit: { id: 'herbalism_kit', name: 'Herbalism kit', description: 'Tools for identifying and preparing herbs.' },
  potion_of_healing: { id: 'potion_of_healing', name: 'Potion of healing', description: 'Restores 2d4+2 hit points (the engine applies the average, 7).', heal: 7 },
};
