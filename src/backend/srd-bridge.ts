/**
 * Adapter between genre-agnostic actors and the existing SRD 5e Creature model.
 * Used only when a world's template has engineBridge: 'srd'.
 */
import {
  addCondition,
  applyDamage,
  applyHealing,
  createCreature,
  markDead,
  stabilize,
  type AbilityName,
  type ConditionName,
  type Creature,
  type WeaponAttack,
} from '../creatures/index.js';
import type {
  ActorRecord,
  ConditionInstance,
  GenreTemplate,
  InventoryInstance,
  ItemDefRecord,
  ResourceValue,
} from './types.js';

const SRD_ABILITIES: AbilityName[] = [
  'strength',
  'dexterity',
  'constitution',
  'intelligence',
  'wisdom',
  'charisma',
];

const SRD_CONDITIONS = new Set<string>([
  'blinded',
  'charmed',
  'deafened',
  'frightened',
  'grappled',
  'incapacitated',
  'invisible',
  'paralyzed',
  'petrified',
  'poisoned',
  'prone',
  'restrained',
  'stunned',
  'unconscious',
  'exhaustion',
]);

export function isSrdCondition(id: string): id is ConditionName {
  return SRD_CONDITIONS.has(id);
}

export function actorToCreature(
  actor: ActorRecord,
  resources: ResourceValue[],
  conditions: ConditionInstance[],
  inventory: InventoryInstance[],
  itemDefs: ItemDefRecord[],
  template: GenreTemplate,
): Creature {
  const hpId = template.primaryHealthResource;
  const hp = resources.find((r) => r.resourceId === hpId);
  const temp = resources.find((r) => r.resourceId === 'temporary_hp');
  const defById = new Map(itemDefs.map((d) => [d.id, d]));

  const weapons: WeaponAttack[] = [];
  for (const inst of inventory) {
    const def = defById.get(inst.itemDefId);
    if (!def?.properties.damageDice) continue;
    const abilityRaw = def.properties.weaponAbility ?? 'strength';
    const ability = (SRD_ABILITIES as string[]).includes(abilityRaw)
      ? (abilityRaw as AbilityName)
      : 'strength';
    weapons.push({
      name: def.name,
      ability,
      proficient: def.properties.proficient ?? true,
      damageDice: def.properties.damageDice,
      damageType: String(def.properties.damageType ?? 'bludgeoning'),
      damageBonus: def.properties.damageBonus,
      ranged: def.properties.ranged,
    });
  }

  const abilities = {
    strength: actor.stats.strength ?? 10,
    dexterity: actor.stats.dexterity ?? 10,
    constitution: actor.stats.constitution ?? 10,
    intelligence: actor.stats.intelligence ?? 10,
    wisdom: actor.stats.wisdom ?? 10,
    charisma: actor.stats.charisma ?? 10,
  };

  const creature = createCreature({
    id: actor.id,
    name: actor.name,
    kind: actor.kind,
    levelOrCr: actor.extras.levelOrCr,
    abilities,
    proficiencyBonus: actor.extras.proficiencyBonus ?? 2,
    armorClass: actor.extras.armorClass ?? 10,
    maxHp: hp?.max ?? hp?.current ?? 10,
    currentHp: hp?.current ?? 10,
    speed: actor.extras.speed ?? 30,
    conditions: conditions
      .map((c) => c.conditionId)
      .filter(isSrdCondition),
    weapons,
  });

  creature.hitPoints.temporary = temp?.current ?? 0;
  creature.deathSaveSuccesses = actor.extras.deathSaveSuccesses ?? 0;
  creature.deathSaveFailures = actor.extras.deathSaveFailures ?? 0;
  creature.isStable = actor.extras.isStable ?? false;
  creature.isDead = actor.extras.isDead ?? false;
  return creature;
}

export interface CreatureWriteback {
  hpCurrent: number;
  hpMax: number;
  temporaryHp: number;
  conditions: ConditionName[];
  extras: ActorRecord['extras'];
}

export function creatureWriteback(creature: Creature): CreatureWriteback {
  return {
    hpCurrent: creature.hitPoints.current,
    hpMax: creature.hitPoints.max,
    temporaryHp: creature.hitPoints.temporary,
    conditions: [...creature.conditions],
    extras: {
      isDead: creature.isDead,
      isStable: creature.isStable,
      deathSaveSuccesses: creature.deathSaveSuccesses,
      deathSaveFailures: creature.deathSaveFailures,
      armorClass: creature.armorClass,
      proficiencyBonus: creature.proficiencyBonus,
      speed: creature.speed,
      levelOrCr: creature.levelOrCr,
    },
  };
}

export function srdApplyDamage(creature: Creature, amount: number): Creature {
  return applyDamage(creature, amount);
}

export function srdApplyHealing(creature: Creature, amount: number): Creature {
  return applyHealing(creature, amount);
}

export function srdKill(creature: Creature): Creature {
  return markDead(creature);
}

export function srdStabilize(creature: Creature): Creature {
  return stabilize(creature);
}

export function srdAddCondition(creature: Creature, name: ConditionName): Creature {
  return addCondition(creature, name);
}
