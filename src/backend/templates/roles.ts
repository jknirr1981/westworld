import type { CreationRules, RoleDefinition } from '../types.js';

export const FANTASY_CREATION: CreationRules = {
  standardArray: [15, 14, 13, 12, 10, 8],
  pointBuyBudget: 27,
  pointBuyStart: 8,
  pointBuyMin: 8,
  pointBuyMax: 15,
  pointBuyMethod: 'srd',
};

export const STANDARD_CREATION: CreationRules = {
  standardArray: [16, 14, 13, 12, 10, 8],
  pointBuyBudget: 20,
  pointBuyStart: 10,
  pointBuyMin: 8,
  pointBuyMax: 16,
  pointBuyMethod: 'flat',
};

export const FANTASY_ROLES: RoleDefinition[] = [
  {
    id: 'fighter',
    name: 'Fighter',
    description: 'A trained combatant who stands in the front rank.',
    recommendedStats: { strength: 15, dexterity: 12, constitution: 14, intelligence: 8, wisdom: 13, charisma: 10 },
    startingGear: [
      { name: 'Longsword', categoryId: 'weapon', quantity: 1, equipped: true, properties: { damageDice: '1d8', damageType: 'slashing', weaponAbility: 'strength', proficient: true, stackable: false } },
      { name: 'Chain shirt', categoryId: 'armor', quantity: 1, equipped: true, properties: { armorBonus: 3, stackable: false } },
      { name: 'Potion of Healing', categoryId: 'potion', quantity: 1, properties: { onUse: { consume: true, heal: 7 } } },
    ],
  },
  {
    id: 'rogue',
    name: 'Rogue',
    description: 'A scout and skirmisher who lives on timing and nerve.',
    recommendedStats: { strength: 8, dexterity: 15, constitution: 12, intelligence: 13, wisdom: 10, charisma: 14 },
    startingGear: [
      { name: 'Shortsword', categoryId: 'weapon', quantity: 1, equipped: true, properties: { damageDice: '1d6', damageType: 'piercing', weaponAbility: 'dexterity', proficient: true, stackable: false } },
      { name: "Thieves' tools", categoryId: 'adventuring_gear', quantity: 1 },
      { name: 'Potion of Healing', categoryId: 'potion', quantity: 1, properties: { onUse: { consume: true, heal: 7 } } },
    ],
  },
  {
    id: 'cleric',
    name: 'Cleric',
    description: 'A devotee who keeps the party on their feet.',
    recommendedStats: { strength: 13, dexterity: 10, constitution: 14, intelligence: 8, wisdom: 15, charisma: 12 },
    startingGear: [
      { name: 'Mace', categoryId: 'weapon', quantity: 1, equipped: true, properties: { damageDice: '1d6', damageType: 'bludgeoning', weaponAbility: 'strength', proficient: true, stackable: false } },
      { name: 'Shield', categoryId: 'armor', quantity: 1, equipped: true, properties: { armorBonus: 2, stackable: false } },
      { name: 'Potion of Healing', categoryId: 'potion', quantity: 2, properties: { onUse: { consume: true, heal: 7 } } },
    ],
  },
  {
    id: 'wizard',
    name: 'Wizard',
    description: 'A scholar of dangerous formal magic.',
    recommendedStats: { strength: 8, dexterity: 13, constitution: 12, intelligence: 15, wisdom: 14, charisma: 10 },
    startingGear: [
      { name: 'Quarterstaff', categoryId: 'weapon', quantity: 1, equipped: true, properties: { damageDice: '1d6', damageType: 'bludgeoning', weaponAbility: 'strength', proficient: true, stackable: false } },
      { name: 'Spellbook', categoryId: 'adventuring_gear', quantity: 1, properties: { unique: true, stackable: false } },
      { name: 'Potion of Healing', categoryId: 'potion', quantity: 1, properties: { onUse: { consume: true, heal: 7 } } },
    ],
  },
];

export const SCIFI_ROLES: RoleDefinition[] = [
  {
    id: 'pilot',
    name: 'Pilot',
    description: 'The one you want at the stick when the hull starts complaining.',
    recommendedStats: { physique: 10, agility: 16, intellect: 12, hacking: 8, piloting: 14, presence: 13 },
    startingGear: [
      { name: 'Pulse pistol', categoryId: 'weapon', quantity: 1, equipped: true, properties: { damageDice: '2d6', damageType: 'energy', ranged: true, stackable: false } },
      { name: 'Med-gel pack', categoryId: 'consumable', quantity: 1, properties: { onUse: { consume: true, heal: 8 } } },
    ],
  },
  {
    id: 'hacker',
    name: 'Hacker',
    description: 'Opens doors, shuts down guns, and reads other people’s mail.',
    recommendedStats: { physique: 8, agility: 12, intellect: 14, hacking: 16, piloting: 10, presence: 13 },
    startingGear: [
      { name: 'Omni-tool', categoryId: 'gadget', quantity: 1, equipped: true },
      { name: 'Stun prod', categoryId: 'weapon', quantity: 1, properties: { damageDice: '1d6', damageType: 'emp', stackable: false } },
      { name: 'Med-gel pack', categoryId: 'consumable', quantity: 1, properties: { onUse: { consume: true, heal: 8 } } },
    ],
  },
  {
    id: 'medic',
    name: 'Medic',
    description: 'Keeps the crew breathing when the plan goes sideways.',
    recommendedStats: { physique: 10, agility: 12, intellect: 16, hacking: 13, piloting: 8, presence: 14 },
    startingGear: [
      { name: 'Med-gel pack', categoryId: 'consumable', quantity: 3, properties: { onUse: { consume: true, heal: 8 } } },
      { name: 'Compact sidearm', categoryId: 'weapon', quantity: 1, equipped: true, properties: { damageDice: '1d6', damageType: 'kinetic', ranged: true, stackable: false } },
    ],
  },
  {
    id: 'soldier',
    name: 'Soldier',
    description: 'The reason a boarding action is not automatically a disaster.',
    recommendedStats: { physique: 16, agility: 14, intellect: 10, hacking: 8, piloting: 12, presence: 13 },
    startingGear: [
      { name: 'Boarding rifle', categoryId: 'weapon', quantity: 1, equipped: true, properties: { damageDice: '2d8', damageType: 'kinetic', ranged: true, stackable: false } },
      { name: 'Med-gel pack', categoryId: 'consumable', quantity: 1, properties: { onUse: { consume: true, heal: 8 } } },
    ],
  },
];

export const SPY_ROLES: RoleDefinition[] = [
  {
    id: 'operative',
    name: 'Operative',
    description: 'A field agent who can shoot, sneak, and leave no mess.',
    recommendedStats: { fitness: 13, agility: 14, intellect: 12, charm: 10, stealth: 16, marksmanship: 8 },
    startingGear: [
      { name: 'Walther PPK', categoryId: 'firearm', quantity: 1, equipped: true, properties: { damageDice: '2d6', damageType: 'ballistic', weaponAbility: 'marksmanship', ranged: true, stackable: false } },
      { name: 'Lockpick set', categoryId: 'gadget', quantity: 1 },
      { name: 'Medkit', categoryId: 'consumable', quantity: 1, properties: { onUse: { consume: true, heal: 6 } } },
    ],
  },
  {
    id: 'face',
    name: 'Face',
    description: 'Gets in with a smile and a story that almost holds.',
    recommendedStats: { fitness: 10, agility: 12, intellect: 13, charm: 16, stealth: 8, marksmanship: 14 },
    startingGear: [
      { name: 'Concealed pistol', categoryId: 'firearm', quantity: 1, equipped: true, properties: { damageDice: '2d4', damageType: 'ballistic', ranged: true, stackable: false } },
      { name: 'False passport', categoryId: 'document', quantity: 1, properties: { unique: true, stackable: false } },
      { name: 'Medkit', categoryId: 'consumable', quantity: 1, properties: { onUse: { consume: true, heal: 6 } } },
    ],
  },
  {
    id: 'infiltrator',
    name: 'Infiltrator',
    description: 'The person who is already inside when the plan starts.',
    recommendedStats: { fitness: 12, agility: 16, intellect: 13, charm: 8, stealth: 14, marksmanship: 10 },
    startingGear: [
      { name: 'Suppressed pistol', categoryId: 'firearm', quantity: 1, equipped: true, properties: { damageDice: '2d6', damageType: 'ballistic', ranged: true, stackable: false } },
      { name: 'Disguise kit', categoryId: 'disguise', quantity: 1 },
      { name: 'Smoke grenade', categoryId: 'consumable', quantity: 2 },
    ],
  },
  {
    id: 'technician',
    name: 'Technician',
    description: 'Bugs, jammers, and the van with all the useful switches.',
    recommendedStats: { fitness: 8, agility: 12, intellect: 16, charm: 13, stealth: 14, marksmanship: 10 },
    startingGear: [
      { name: 'Listening kit', categoryId: 'gadget', quantity: 1 },
      { name: 'Holdout pistol', categoryId: 'firearm', quantity: 1, properties: { damageDice: '1d6', damageType: 'ballistic', ranged: true, stackable: false } },
      { name: 'Medkit', categoryId: 'consumable', quantity: 1, properties: { onUse: { consume: true, heal: 6 } } },
    ],
  },
];

export const WWII_ROLES: RoleDefinition[] = [
  {
    id: 'rifleman',
    name: 'Rifleman',
    description: 'The backbone of a small unit: shoot, move, and stay alive.',
    recommendedStats: { strength: 13, agility: 14, endurance: 16, intellect: 10, leadership: 8, marksmanship: 12 },
    startingGear: [
      { name: 'Service rifle', categoryId: 'firearm', quantity: 1, equipped: true, properties: { damageDice: '2d8', damageType: 'ballistic', ranged: true, stackable: false } },
      { name: 'Field dressing', categoryId: 'medical', quantity: 2, properties: { onUse: { consume: true, heal: 5, removeCondition: 'bleeding' } } },
    ],
  },
  {
    id: 'officer',
    name: 'Officer',
    description: 'Keeps the squad pointed at the right problem.',
    recommendedStats: { strength: 10, agility: 12, endurance: 13, intellect: 14, leadership: 16, marksmanship: 8 },
    startingGear: [
      { name: 'Service pistol', categoryId: 'firearm', quantity: 1, equipped: true, properties: { damageDice: '2d6', damageType: 'ballistic', ranged: true, stackable: false } },
      { name: 'Map case', categoryId: 'document', quantity: 1 },
      { name: 'Field dressing', categoryId: 'medical', quantity: 1, properties: { onUse: { consume: true, heal: 5, removeCondition: 'bleeding' } } },
    ],
  },
  {
    id: 'medic',
    name: 'Medic',
    description: 'The most popular person in a firefight.',
    recommendedStats: { strength: 10, agility: 12, endurance: 14, intellect: 16, leadership: 13, marksmanship: 8 },
    startingGear: [
      { name: 'Field dressing', categoryId: 'medical', quantity: 4, properties: { onUse: { consume: true, heal: 5, removeCondition: 'bleeding' } } },
      { name: 'Sidearm', categoryId: 'firearm', quantity: 1, equipped: true, properties: { damageDice: '2d4', damageType: 'ballistic', ranged: true, stackable: false } },
    ],
  },
  {
    id: 'scout',
    name: 'Scout',
    description: 'Finds the enemy before the enemy finds you.',
    recommendedStats: { strength: 10, agility: 16, endurance: 13, intellect: 12, leadership: 8, marksmanship: 14 },
    startingGear: [
      { name: 'Carbine', categoryId: 'firearm', quantity: 1, equipped: true, properties: { damageDice: '2d6', damageType: 'ballistic', ranged: true, stackable: false } },
      { name: 'Field dressing', categoryId: 'medical', quantity: 1, properties: { onUse: { consume: true, heal: 5, removeCondition: 'bleeding' } } },
    ],
  },
];
