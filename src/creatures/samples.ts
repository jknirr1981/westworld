/**
 * Sample SRD-inspired creatures for demos/tests.
 * Mechanical numbers only — not copied proprietary text.
 */
import { createCreature } from './creature.js';
import type { Creature } from './types.js';

export function createGuard(id = 'guard-1', name = 'Guard'): Creature {
  return createCreature({
    id,
    name,
    kind: 'npc',
    levelOrCr: 'CR 1/8',
    abilities: {
      strength: 13,
      dexterity: 12,
      constitution: 12,
      intelligence: 10,
      wisdom: 11,
      charisma: 10,
    },
    proficiencyBonus: 2,
    armorClass: 16,
    maxHp: 11,
    speed: 30,
    weapons: [
      {
        name: 'Spear',
        ability: 'strength',
        proficient: true,
        damageDice: '1d6',
        damageType: 'piercing',
      },
    ],
  });
}

export function createGoblin(id = 'goblin-1', name = 'Goblin'): Creature {
  return createCreature({
    id,
    name,
    kind: 'npc',
    levelOrCr: 'CR 1/4',
    abilities: {
      strength: 8,
      dexterity: 14,
      constitution: 10,
      intelligence: 10,
      wisdom: 8,
      charisma: 8,
    },
    proficiencyBonus: 2,
    armorClass: 15,
    maxHp: 7,
    speed: 30,
    weapons: [
      {
        name: 'Scimitar',
        ability: 'dexterity',
        proficient: true,
        damageDice: '1d6',
        damageType: 'slashing',
      },
      {
        name: 'Shortbow',
        ability: 'dexterity',
        proficient: true,
        damageDice: '1d6',
        damageType: 'piercing',
        ranged: true,
      },
    ],
  });
}

export function createFighterPc(id = 'pc-fighter', name = 'Fighter'): Creature {
  return createCreature({
    id,
    name,
    kind: 'pc',
    levelOrCr: 'Level 1',
    abilities: {
      strength: 16,
      dexterity: 12,
      constitution: 14,
      intelligence: 10,
      wisdom: 10,
      charisma: 8,
    },
    proficiencyBonus: 2,
    armorClass: 16,
    maxHp: 12,
    speed: 30,
    weapons: [
      {
        name: 'Longsword',
        ability: 'strength',
        proficient: true,
        damageDice: '1d8',
        damageType: 'slashing',
      },
    ],
  });
}

export function createRoguePc(id = 'pc-rogue', name = 'Rogue'): Creature {
  return createCreature({
    id,
    name,
    kind: 'pc',
    levelOrCr: 'Level 1',
    abilities: {
      strength: 8,
      dexterity: 16,
      constitution: 12,
      intelligence: 13,
      wisdom: 10,
      charisma: 14,
    },
    proficiencyBonus: 2,
    armorClass: 14,
    maxHp: 9,
    speed: 30,
    weapons: [
      {
        name: 'Shortsword',
        ability: 'dexterity',
        proficient: true,
        damageDice: '1d6',
        damageType: 'piercing',
      },
      {
        name: 'Shortbow',
        ability: 'dexterity',
        proficient: true,
        damageDice: '1d6',
        damageType: 'piercing',
        ranged: true,
      },
    ],
  });
}
