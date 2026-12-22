import {
  type AdvantageMode,
  type D20RollResult,
  type DiceRollResult,
  rollD20,
  rollNotation,
  type Rng,
  createDefaultRng,
} from '../dice/index.js';
import {
  applyDamage,
  applyDamageWhileDying,
  applyHealing,
  cloneCreature,
  getAttackBonus,
  getDamageModifier,
  hasCondition,
  isIncapacitated,
  stabilize,
  type Creature,
  type WeaponAttack,
} from '../creatures/index.js';

export type EncounterStatus = 'idle' | 'active' | 'ended';

export interface Encounter {
  id: string;
  status: EncounterStatus;
  round: number;
  /** Creature ids in initiative order (highest first). */
  turnOrder: string[];
  /** Index into turnOrder for whose turn it is. */
  currentTurnIndex: number;
  creatures: Record<string, Creature>;
  log: CombatEvent[];
}

export type CombatEvent =
  | { type: 'encounter_started'; encounterId: string; turnOrder: string[] }
  | { type: 'encounter_ended'; encounterId: string }
  | { type: 'round_started'; round: number }
  | { type: 'turn_started'; creatureId: string; round: number }
  | {
      type: 'initiative_rolled';
      creatureId: string;
      roll: D20RollResult;
      total: number;
    }
  | {
      type: 'attack';
      attackerId: string;
      targetId: string;
      weapon: string;
      attackRoll: D20RollResult;
      hit: boolean;
      damageRoll?: DiceRollResult;
      damageDealt?: number;
      critical?: boolean;
    }
  | {
      type: 'damage';
      targetId: string;
      amount: number;
      hpAfter: number;
    }
  | {
      type: 'healing';
      targetId: string;
      amount: number;
      hpAfter: number;
    }
  | {
      type: 'death_save';
      creatureId: string;
      roll: D20RollResult;
      successes: number;
      failures: number;
      outcome: 'success' | 'failure' | 'stable' | 'dead' | 'revived';
    }
  | { type: 'creature_dead'; creatureId: string }
  | { type: 'note'; message: string };

export interface AttackResult {
  encounter: Encounter;
  hit: boolean;
  attackRoll: D20RollResult;
  damageRoll?: DiceRollResult;
  damageDealt: number;
  critical: boolean;
}

function pushLog(enc: Encounter, event: CombatEvent): Encounter {
  return { ...enc, log: [...enc.log, event] };
}

function updateCreature(enc: Encounter, creature: Creature): Encounter {
  return {
    ...enc,
    creatures: { ...enc.creatures, [creature.id]: creature },
  };
}

export function createEncounter(
  id: string,
  creatures: Creature[],
): Encounter {
  const map: Record<string, Creature> = {};
  for (const c of creatures) {
    if (map[c.id]) throw new Error(`Duplicate creature id: ${c.id}`);
    map[c.id] = cloneCreature(c);
  }
  return {
    id,
    status: 'idle',
    round: 0,
    turnOrder: [],
    currentTurnIndex: 0,
    creatures: map,
    log: [],
  };
}

/**
 * Roll initiative (dex mod) for all creatures, sort descending.
 * Ties: higher dex score, then stable id order.
 */
export function startEncounter(
  enc: Encounter,
  rng: Rng = createDefaultRng(),
): Encounter {
  if (enc.status === 'active') {
    throw new Error('Encounter already active');
  }

  let next: Encounter = { ...enc, status: 'active', round: 1, log: [...enc.log] };
  const rolled: { id: string; total: number; dex: number; roll: D20RollResult }[] =
    [];

  for (const id of Object.keys(next.creatures)) {
    const c = next.creatures[id];
    const dexMod = Math.floor((c.abilities.dexterity - 10) / 2);
    const roll = rollD20(dexMod, 'normal', rng);
    rolled.push({
      id,
      total: roll.total,
      dex: c.abilities.dexterity,
      roll,
    });
    const updated = { ...c, initiative: roll.total };
    next = updateCreature(next, updated);
    next = pushLog(next, {
      type: 'initiative_rolled',
      creatureId: id,
      roll,
      total: roll.total,
    });
  }

  rolled.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    if (b.dex !== a.dex) return b.dex - a.dex;
    return a.id.localeCompare(b.id);
  });

  const turnOrder = rolled.map((r) => r.id);
  next = {
    ...next,
    turnOrder,
    currentTurnIndex: 0,
  };
  next = pushLog(next, {
    type: 'encounter_started',
    encounterId: next.id,
    turnOrder: [...turnOrder],
  });
  next = pushLog(next, { type: 'round_started', round: 1 });
  if (turnOrder.length > 0) {
    next = pushLog(next, {
      type: 'turn_started',
      creatureId: turnOrder[0],
      round: 1,
    });
  }
  return next;
}

export function getCurrentCreature(enc: Encounter): Creature | undefined {
  if (enc.status !== 'active' || enc.turnOrder.length === 0) return undefined;
  const id = enc.turnOrder[enc.currentTurnIndex];
  return enc.creatures[id];
}

/**
 * Advance to next living (or dying) creature that can take turns.
 * Dead creatures are skipped. Round increments when wrapping.
 */
export function nextTurn(enc: Encounter): Encounter {
  if (enc.status !== 'active') throw new Error('Encounter not active');
  if (enc.turnOrder.length === 0) return enc;

  let idx = enc.currentTurnIndex;
  let round = enc.round;
  let next = enc;
  const n = enc.turnOrder.length;

  for (let i = 0; i < n; i++) {
    idx = (idx + 1) % n;
    if (idx === 0) {
      round += 1;
      next = pushLog(next, { type: 'round_started', round });
    }
    const id = enc.turnOrder[idx];
    const c = next.creatures[id];
    if (!c.isDead) {
      next = {
        ...next,
        currentTurnIndex: idx,
        round,
      };
      next = pushLog(next, {
        type: 'turn_started',
        creatureId: id,
        round,
      });
      return next;
    }
  }

  // Everyone dead — end encounter
  return endEncounter(next);
}

export function endEncounter(enc: Encounter): Encounter {
  if (enc.status === 'ended') return enc;
  let next: Encounter = { ...enc, status: 'ended' };
  next = pushLog(next, { type: 'encounter_ended', encounterId: enc.id });
  return next;
}

function resolveAttackAdvantage(
  attacker: Creature,
  target: Creature,
  weapon: WeaponAttack,
): AdvantageMode {
  // SRD 5.1: prone target → melee advantage, ranged disadvantage; invisible attacker → advantage;
  // blinded/poisoned/frightened/prone/restrained attacker → disadvantage.
  let adv = 0;
  let dis = 0;
  if (hasCondition(attacker, 'invisible')) adv++;
  if (hasCondition(target, 'prone')) {
    if (weapon.ranged) dis++;
    else adv++;
  }
  if (hasCondition(target, 'paralyzed') || hasCondition(target, 'unconscious') || hasCondition(target, 'restrained') || hasCondition(target, 'stunned')) {
    adv++;
  }
  if (hasCondition(attacker, 'blinded') || hasCondition(attacker, 'poisoned') || hasCondition(attacker, 'frightened') || hasCondition(attacker, 'prone') || hasCondition(attacker, 'restrained')) {
    dis++;
  }
  if (adv > 0 && dis === 0) return 'advantage';
  if (dis > 0 && adv === 0) return 'disadvantage';
  return 'normal';
}

/**
 * Perform a weapon attack: to-hit vs AC, then damage (double dice on crit).
 */
export function attack(
  enc: Encounter,
  attackerId: string,
  targetId: string,
  weaponIndex = 0,
  rng: Rng = createDefaultRng(),
): AttackResult {
  if (enc.status !== 'active') throw new Error('Encounter not active');
  const attacker = enc.creatures[attackerId];
  const target = enc.creatures[targetId];
  if (!attacker) throw new Error(`Unknown attacker: ${attackerId}`);
  if (!target) throw new Error(`Unknown target: ${targetId}`);
  if (attacker.isDead || isIncapacitated(attacker)) {
    throw new Error(`${attacker.name} cannot attack (incapacitated or dead)`);
  }
  if (target.isDead) {
    throw new Error(`${target.name} is already dead`);
  }
  const weapon: WeaponAttack | undefined = attacker.weapons[weaponIndex];
  if (!weapon) throw new Error(`No weapon at index ${weaponIndex}`);

  const bonus = getAttackBonus(attacker, weapon);
  const mode = resolveAttackAdvantage(attacker, target, weapon);
  const attackRoll = rollD20(bonus, mode, rng);

  let hit =
    !attackRoll.isCriticalMiss &&
    (attackRoll.isCriticalHit || attackRoll.total >= target.armorClass);
  // Auto-hit on natural 20, auto-miss on natural 1 (SRD)
  if (attackRoll.isCriticalHit) hit = true;
  if (attackRoll.isCriticalMiss) hit = false;

  let next = enc;
  let damageRoll: DiceRollResult | undefined;
  let damageDealt = 0;
  // SRD 5.1: any melee hit against an unconscious or paralyzed target is an automatic critical hit.
  const autoCrit = !weapon.ranged && (hasCondition(target, 'unconscious') || hasCondition(target, 'paralyzed'));
  const critical = hit && (attackRoll.isCriticalHit || autoCrit);

  if (hit) {
    const dmgMod = getDamageModifier(attacker, weapon);
    // Critical: roll damage dice twice, then add modifier once (SRD)
    const modSuffix =
      dmgMod === 0 ? '' : dmgMod > 0 ? `+${dmgMod}` : `${dmgMod}`;
    if (critical) {
      const parsed = weapon.damageDice.match(/^(\d+)d(\d+)$/i);
      if (!parsed) throw new Error(`Bad damage dice: ${weapon.damageDice}`);
      const count = parseInt(parsed[1], 10) * 2;
      const sides = parseInt(parsed[2], 10);
      damageRoll = rollNotation(`${count}d${sides}${modSuffix}`, rng);
      damageRoll = {
        ...damageRoll,
        notation: `${parsed[1]}d${sides}(crit×2)${modSuffix}`,
      };
    } else {
      damageRoll = rollNotation(`${weapon.damageDice}${modSuffix}`, rng);
    }

    damageDealt = Math.max(0, damageRoll.total);
    const wasAtZero = target.hitPoints.current === 0;
    let updatedTarget: Creature;
    if (wasAtZero) {
      // SRD 5.1: temp HP absorbs damage first. applyDamage handles absorption,
      // massive damage (leftover >= max HP → instant death) and 1 death-save failure
      // when damage gets through. A critical hit adds one extra failure.
      const tempBefore = target.hitPoints.temporary;
      const through = Math.max(0, damageDealt - tempBefore);
      updatedTarget = applyDamage(target, damageDealt);
      if (
        critical &&
        through > 0 &&
        !updatedTarget.isDead &&
        updatedTarget.hitPoints.current === 0
      ) {
        updatedTarget = applyDamageWhileDying(updatedTarget, 1);
      }
    } else {
      updatedTarget = applyDamage(target, damageDealt);
    }
    next = updateCreature(next, updatedTarget);
    next = pushLog(next, {
      type: 'damage',
      targetId,
      amount: damageDealt,
      hpAfter: updatedTarget.hitPoints.current,
    });
    if (updatedTarget.isDead && !target.isDead) {
      next = pushLog(next, { type: 'creature_dead', creatureId: targetId });
    }
  }

  next = pushLog(next, {
    type: 'attack',
    attackerId,
    targetId,
    weapon: weapon.name,
    attackRoll,
    hit,
    damageRoll,
    damageDealt: hit ? damageDealt : undefined,
    critical,
  });

  return {
    encounter: next,
    hit,
    attackRoll,
    damageRoll,
    damageDealt,
    critical,
  };
}

export function heal(
  enc: Encounter,
  targetId: string,
  amount: number,
): Encounter {
  const target = enc.creatures[targetId];
  if (!target) throw new Error(`Unknown creature: ${targetId}`);
  const updated = applyHealing(target, amount);
  let next = updateCreature(enc, updated);
  next = pushLog(next, {
    type: 'healing',
    targetId,
    amount,
    hpAfter: updated.hitPoints.current,
  });
  return next;
}

export function dealDamage(
  enc: Encounter,
  targetId: string,
  amount: number,
): Encounter {
  const target = enc.creatures[targetId];
  if (!target) throw new Error(`Unknown creature: ${targetId}`);
  const wasDead = target.isDead;
  const updated = applyDamage(target, amount);
  let next = updateCreature(enc, updated);
  next = pushLog(next, {
    type: 'damage',
    targetId,
    amount,
    hpAfter: updated.hitPoints.current,
  });
  if (updated.isDead && !wasDead) {
    next = pushLog(next, { type: 'creature_dead', creatureId: targetId });
  }
  return next;
}

/**
 * Death saving throw at start of turn while at 0 HP and not stable/dead.
 * Nat 20 → 1 HP; nat 1 → 2 failures; otherwise 10+ success.
 */
export function deathSavingThrow(
  enc: Encounter,
  creatureId: string,
  rng: Rng = createDefaultRng(),
): Encounter {
  let c = enc.creatures[creatureId];
  if (!c) throw new Error(`Unknown creature: ${creatureId}`);
  if (c.isDead) throw new Error(`${c.name} is dead`);
  if (c.hitPoints.current > 0) throw new Error(`${c.name} is not dying`);
  if (c.isStable) return enc;

  const roll = rollD20(0, 'normal', rng);
  let successes = c.deathSaveSuccesses;
  let failures = c.deathSaveFailures;
  let outcome: 'success' | 'failure' | 'stable' | 'dead' | 'revived' = 'success';

  if (roll.natural === 20) {
    c = applyHealing(c, 1);
    successes = 0;
    failures = 0;
    outcome = 'revived';
  } else if (roll.natural === 1) {
    failures = Math.min(3, failures + 2);
    outcome = failures >= 3 ? 'dead' : 'failure';
  } else if (roll.total >= 10) {
    successes = Math.min(3, successes + 1);
    outcome = successes >= 3 ? 'stable' : 'success';
  } else {
    failures = Math.min(3, failures + 1);
    outcome = failures >= 3 ? 'dead' : 'failure';
  }

  if (outcome === 'dead') {
    c = {
      ...c,
      deathSaveSuccesses: successes,
      deathSaveFailures: 3,
      isDead: true,
    };
  } else if (outcome === 'stable') {
    c = stabilize({
      ...c,
      deathSaveSuccesses: successes,
      deathSaveFailures: failures,
    });
  } else if (outcome !== 'revived') {
    c = {
      ...c,
      deathSaveSuccesses: successes,
      deathSaveFailures: failures,
    };
  }

  let next = updateCreature(enc, c);
  next = pushLog(next, {
    type: 'death_save',
    creatureId,
    roll,
    successes: c.deathSaveSuccesses,
    failures: c.deathSaveFailures,
    outcome,
  });
  if (c.isDead) {
    next = pushLog(next, { type: 'creature_dead', creatureId });
  }
  return next;
}

export function getAliveCreatures(enc: Encounter): Creature[] {
  return Object.values(enc.creatures).filter((c) => !c.isDead);
}

export function summarizeHp(enc: Encounter): string {
  return Object.values(enc.creatures)
    .map((c) => {
      const flags = [
        c.isDead ? 'DEAD' : null,
        c.isStable ? 'stable' : null,
        c.hitPoints.current === 0 && !c.isDead && !c.isStable ? 'dying' : null,
      ]
        .filter(Boolean)
        .join(',');
      const temp =
        c.hitPoints.temporary > 0 ? ` (+${c.hitPoints.temporary} temp)` : '';
      return `${c.name}: ${c.hitPoints.current}/${c.hitPoints.max} HP${temp}${flags ? ` [${flags}]` : ''}`;
    })
    .join(' | ');
}
