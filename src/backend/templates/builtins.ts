import { GameError, type GenreTemplate, type NamedCatalogEntry } from '../types.js';
import {
  FANTASY_CREATION,
  FANTASY_ROLES,
  SCIFI_ROLES,
  SPY_ROLES,
  STANDARD_CREATION,
  WWII_ROLES,
} from './roles.js';

const srdConditions: NamedCatalogEntry[] = [
  { id: 'blinded', name: 'Blinded' },
  { id: 'charmed', name: 'Charmed' },
  { id: 'deafened', name: 'Deafened' },
  { id: 'frightened', name: 'Frightened' },
  { id: 'grappled', name: 'Grappled' },
  { id: 'incapacitated', name: 'Incapacitated' },
  { id: 'invisible', name: 'Invisible' },
  { id: 'paralyzed', name: 'Paralyzed' },
  { id: 'petrified', name: 'Petrified' },
  { id: 'poisoned', name: 'Poisoned' },
  { id: 'prone', name: 'Prone' },
  { id: 'restrained', name: 'Restrained' },
  { id: 'stunned', name: 'Stunned' },
  { id: 'unconscious', name: 'Unconscious' },
  { id: 'exhaustion', name: 'Exhaustion' },
  { id: 'dead', name: 'Dead' },
];

export const FANTASY_TEMPLATE: GenreTemplate = {
  id: 'fantasy',
  name: 'Fantasy (SRD)',
  description:
    'Classic fantasy adventure using D&D 5e SRD mechanical concepts (ability scores, HP, conditions, combat). Wired to the existing Westworld rules engine.',
  builtIn: true,
  engineBridge: 'srd',
  initiativeStat: 'dexterity',
  primaryHealthResource: 'hp',
  stats: [
    { id: 'strength', name: 'Strength', min: 1, max: 30, default: 10 },
    { id: 'dexterity', name: 'Dexterity', min: 1, max: 30, default: 10 },
    { id: 'constitution', name: 'Constitution', min: 1, max: 30, default: 10 },
    { id: 'intelligence', name: 'Intelligence', min: 1, max: 30, default: 10 },
    { id: 'wisdom', name: 'Wisdom', min: 1, max: 30, default: 10 },
    { id: 'charisma', name: 'Charisma', min: 1, max: 30, default: 10 },
  ],
  resources: [
    { id: 'hp', name: 'Hit Points', min: 0, default: 10, hasMax: true, defaultMax: 10 },
    { id: 'temporary_hp', name: 'Temporary HP', min: 0, default: 0, hasMax: false },
    { id: 'gp', name: 'Gold Pieces', min: 0, default: 0, hasMax: false },
    { id: 'sp', name: 'Silver Pieces', min: 0, default: 0, hasMax: false },
    { id: 'cp', name: 'Copper Pieces', min: 0, default: 0, hasMax: false },
  ],
  itemCategories: [
    { id: 'weapon', name: 'Weapon' },
    { id: 'armor', name: 'Armor' },
    { id: 'adventuring_gear', name: 'Adventuring Gear' },
    { id: 'potion', name: 'Potion' },
    { id: 'treasure', name: 'Treasure' },
    { id: 'container', name: 'Container' },
  ],
  currencies: [
    { id: 'gp', name: 'Gold Pieces' },
    { id: 'sp', name: 'Silver Pieces' },
    { id: 'cp', name: 'Copper Pieces' },
  ],
  damageTypes: [
    { id: 'slashing', name: 'Slashing' },
    { id: 'piercing', name: 'Piercing' },
    { id: 'bludgeoning', name: 'Bludgeoning' },
    { id: 'fire', name: 'Fire' },
    { id: 'cold', name: 'Cold' },
    { id: 'lightning', name: 'Lightning' },
    { id: 'acid', name: 'Acid' },
    { id: 'poison', name: 'Poison' },
    { id: 'psychic', name: 'Psychic' },
    { id: 'necrotic', name: 'Necrotic' },
    { id: 'radiant', name: 'Radiant' },
    { id: 'thunder', name: 'Thunder' },
    { id: 'force', name: 'Force' },
  ],
  conditions: srdConditions,
  roles: FANTASY_ROLES,
  creation: FANTASY_CREATION,

};

export const SCIFI_TEMPLATE: GenreTemplate = {
  id: 'scifi',
  name: 'Science Fiction',
  description:
    'Space opera and near-future sci-fi. Stats cover physique, hacking, and piloting; resources include shields, energy, and credits.',
  builtIn: true,
  initiativeStat: 'agility',
  primaryHealthResource: 'hp',
  stats: [
    { id: 'physique', name: 'Physique', min: 1, max: 20, default: 10 },
    { id: 'agility', name: 'Agility', min: 1, max: 20, default: 10 },
    { id: 'intellect', name: 'Intellect', min: 1, max: 20, default: 10 },
    { id: 'hacking', name: 'Hacking', min: 1, max: 20, default: 10 },
    { id: 'piloting', name: 'Piloting', min: 1, max: 20, default: 10 },
    { id: 'presence', name: 'Presence', min: 1, max: 20, default: 10 },
  ],
  resources: [
    { id: 'hp', name: 'Hit Points', min: 0, default: 12, hasMax: true, defaultMax: 12 },
    { id: 'shields', name: 'Shields', min: 0, default: 8, hasMax: true, defaultMax: 8 },
    { id: 'energy', name: 'Energy', min: 0, default: 10, hasMax: true, defaultMax: 10 },
    { id: 'oxygen', name: 'Oxygen', min: 0, default: 100, hasMax: true, defaultMax: 100 },
    { id: 'credits', name: 'Credits', min: 0, default: 100, hasMax: false },
  ],
  itemCategories: [
    { id: 'weapon', name: 'Weapon' },
    { id: 'armor', name: 'Armor' },
    { id: 'implant', name: 'Implant' },
    { id: 'gadget', name: 'Gadget' },
    { id: 'consumable', name: 'Consumable' },
    { id: 'data', name: 'Data' },
    { id: 'vehicle_part', name: 'Vehicle Part' },
    { id: 'container', name: 'Container' },
  ],
  currencies: [{ id: 'credits', name: 'Credits' }],
  damageTypes: [
    { id: 'kinetic', name: 'Kinetic' },
    { id: 'energy', name: 'Energy' },
    { id: 'plasma', name: 'Plasma' },
    { id: 'explosive', name: 'Explosive' },
    { id: 'emp', name: 'EMP' },
    { id: 'radiation', name: 'Radiation' },
    { id: 'toxin', name: 'Toxin' },
  ],
  conditions: [
    { id: 'stunned', name: 'Stunned' },
    { id: 'wounded', name: 'Wounded' },
    { id: 'irradiated', name: 'Irradiated' },
    { id: 'jammed', name: 'Jammed' },
    { id: 'hacked', name: 'Hacked' },
    { id: 'bleeding', name: 'Bleeding' },
    { id: 'system_shock', name: 'System Shock' },
    { id: 'unconscious', name: 'Unconscious' },
    { id: 'dead', name: 'Dead' },
  ],
  roles: SCIFI_ROLES,
  creation: STANDARD_CREATION,

};

export const SPY_TEMPLATE: GenreTemplate = {
  id: 'spy',
  name: 'Modern / Spy',
  description:
    'Contemporary espionage in the James Bond tradition. Tracks stealth, marksmanship, cover, heat/suspicion, and gadgets.',
  builtIn: true,
  initiativeStat: 'agility',
  primaryHealthResource: 'hp',
  stats: [
    { id: 'fitness', name: 'Fitness', min: 1, max: 20, default: 10 },
    { id: 'agility', name: 'Agility', min: 1, max: 20, default: 10 },
    { id: 'intellect', name: 'Intellect', min: 1, max: 20, default: 10 },
    { id: 'charm', name: 'Charm', min: 1, max: 20, default: 10 },
    { id: 'stealth', name: 'Stealth', min: 1, max: 20, default: 10 },
    { id: 'marksmanship', name: 'Marksmanship', min: 1, max: 20, default: 10 },
  ],
  resources: [
    { id: 'hp', name: 'Hit Points', min: 0, default: 12, hasMax: true, defaultMax: 12 },
    { id: 'cover', name: 'Cover', min: 0, default: 0, hasMax: true, defaultMax: 5 },
    { id: 'heat', name: 'Heat / Suspicion', min: 0, default: 0, hasMax: true, defaultMax: 10 },
    { id: 'nerve', name: 'Nerve', min: 0, default: 8, hasMax: true, defaultMax: 8 },
    { id: 'ammo', name: 'Ammo', min: 0, default: 12, hasMax: false },
    { id: 'cash', name: 'Cash', min: 0, default: 500, hasMax: false },
    { id: 'favors', name: 'Favors', min: 0, default: 1, hasMax: false },
  ],
  itemCategories: [
    { id: 'firearm', name: 'Firearm' },
    { id: 'melee', name: 'Melee' },
    { id: 'gadget', name: 'Gadget' },
    { id: 'document', name: 'Document' },
    { id: 'disguise', name: 'Disguise' },
    { id: 'vehicle', name: 'Vehicle' },
    { id: 'consumable', name: 'Consumable' },
    { id: 'evidence', name: 'Evidence' },
    { id: 'container', name: 'Container' },
  ],
  currencies: [
    { id: 'cash', name: 'Cash' },
    { id: 'favors', name: 'Favors' },
  ],
  damageTypes: [
    { id: 'ballistic', name: 'Ballistic' },
    { id: 'blunt', name: 'Blunt' },
    { id: 'edged', name: 'Edged' },
    { id: 'explosive', name: 'Explosive' },
    { id: 'poison', name: 'Poison' },
    { id: 'unarmed', name: 'Unarmed' },
  ],
  conditions: [
    { id: 'wounded', name: 'Wounded' },
    { id: 'bleeding', name: 'Bleeding' },
    { id: 'restrained', name: 'Restrained' },
    { id: 'shaken', name: 'Shaken' },
    { id: 'compromised', name: 'Compromised' },
    { id: 'hunted', name: 'Hunted' },
    { id: 'unconscious', name: 'Unconscious' },
    { id: 'dead', name: 'Dead' },
  ],
  roles: SPY_ROLES,
  creation: STANDARD_CREATION,

};

export const WWII_TEMPLATE: GenreTemplate = {
  id: 'wwii',
  name: 'World War II',
  description:
    'Historical or pulp WWII operations. Tracks marksmanship, morale, ammo, rations, and cover under fire.',
  builtIn: true,
  initiativeStat: 'agility',
  primaryHealthResource: 'hp',
  stats: [
    { id: 'strength', name: 'Strength', min: 1, max: 20, default: 10 },
    { id: 'agility', name: 'Agility', min: 1, max: 20, default: 10 },
    { id: 'endurance', name: 'Endurance', min: 1, max: 20, default: 10 },
    { id: 'intellect', name: 'Intellect', min: 1, max: 20, default: 10 },
    { id: 'leadership', name: 'Leadership', min: 1, max: 20, default: 10 },
    { id: 'marksmanship', name: 'Marksmanship', min: 1, max: 20, default: 10 },
  ],
  resources: [
    { id: 'hp', name: 'Hit Points', min: 0, default: 12, hasMax: true, defaultMax: 12 },
    { id: 'stamina', name: 'Stamina', min: 0, default: 10, hasMax: true, defaultMax: 10 },
    { id: 'morale', name: 'Morale', min: 0, default: 8, hasMax: true, defaultMax: 8 },
    { id: 'ammo', name: 'Ammo', min: 0, default: 20, hasMax: false },
    { id: 'rations', name: 'Rations', min: 0, default: 3, hasMax: false },
    { id: 'cover', name: 'Cover', min: 0, default: 0, hasMax: true, defaultMax: 5 },
    { id: 'requisition', name: 'Requisition', min: 0, default: 0, hasMax: false },
    { id: 'cash', name: 'Cash', min: 0, default: 0, hasMax: false },
  ],
  itemCategories: [
    { id: 'firearm', name: 'Firearm' },
    { id: 'melee', name: 'Melee' },
    { id: 'explosive', name: 'Explosive' },
    { id: 'uniform', name: 'Uniform' },
    { id: 'medical', name: 'Medical' },
    { id: 'ration', name: 'Ration' },
    { id: 'document', name: 'Document' },
    { id: 'vehicle', name: 'Vehicle' },
    { id: 'container', name: 'Container' },
  ],
  currencies: [
    { id: 'requisition', name: 'Requisition' },
    { id: 'cash', name: 'Cash' },
  ],
  damageTypes: [
    { id: 'ballistic', name: 'Ballistic' },
    { id: 'shrapnel', name: 'Shrapnel' },
    { id: 'explosive', name: 'Explosive' },
    { id: 'blunt', name: 'Blunt' },
    { id: 'bayonet', name: 'Bayonet' },
    { id: 'fire', name: 'Fire' },
  ],
  conditions: [
    { id: 'wounded', name: 'Wounded' },
    { id: 'bleeding', name: 'Bleeding' },
    { id: 'shocked', name: 'Shocked' },
    { id: 'pinned', name: 'Pinned' },
    { id: 'exhausted', name: 'Exhausted' },
    { id: 'frightened', name: 'Frightened' },
    { id: 'unconscious', name: 'Unconscious' },
    { id: 'dead', name: 'Dead' },
  ],
  roles: WWII_ROLES,
  creation: STANDARD_CREATION,

};

export function createCustomTemplate(
  partial: Omit<GenreTemplate, 'builtIn'> & { builtIn?: boolean },
): GenreTemplate {
  validateTemplateShape({ ...partial, builtIn: false });
  return { ...partial, builtIn: false, engineBridge: partial.engineBridge };
}

export function validateTemplateShape(template: GenreTemplate): void {
  if (!template.id || !template.name) {
    throw new GameError('VALIDATION_FAILED', 'Template requires id and name');
  }
  if (template.stats.length === 0) {
    throw new GameError('VALIDATION_FAILED', 'Template must define at least one stat');
  }
  if (template.resources.length === 0) {
    throw new GameError('VALIDATION_FAILED', 'Template must define at least one resource');
  }
  const ids = new Set<string>();
  for (const stat of template.stats) {
    if (ids.has(`stat:${stat.id}`)) {
      throw new GameError('VALIDATION_FAILED', `Duplicate stat id: ${stat.id}`);
    }
    ids.add(`stat:${stat.id}`);
    if (stat.min > stat.max || stat.default < stat.min || stat.default > stat.max) {
      throw new GameError(
        'VALIDATION_FAILED',
        `Stat ${stat.id} has invalid min/max/default range`,
      );
    }
  }
  for (const res of template.resources) {
    if (ids.has(`res:${res.id}`)) {
      throw new GameError('VALIDATION_FAILED', `Duplicate resource id: ${res.id}`);
    }
    ids.add(`res:${res.id}`);
    if (res.hasMax && res.defaultMax === undefined) {
      throw new GameError(
        'VALIDATION_FAILED',
        `Resource ${res.id} hasMax but is missing defaultMax`,
      );
    }
  }
  if (!template.stats.some((s) => s.id === template.initiativeStat)) {
    throw new GameError(
      'VALIDATION_FAILED',
      `initiativeStat '${template.initiativeStat}' is not in stats`,
    );
  }
  if (!template.resources.some((r) => r.id === template.primaryHealthResource)) {
    throw new GameError(
      'VALIDATION_FAILED',
      `primaryHealthResource '${template.primaryHealthResource}' is not in resources`,
    );
  }
}

export const BUILTIN_TEMPLATES: GenreTemplate[] = [
  FANTASY_TEMPLATE,
  SCIFI_TEMPLATE,
  SPY_TEMPLATE,
  WWII_TEMPLATE,
];
