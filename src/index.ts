/**
 * Westworld Rules Engine — public API
 *
 * Authoritative D&D 5e SRD math + game state.
 * Narrators / Discord bots should READ state and call these mutators;
 * they must never invent HP, attack results, or death-save outcomes.
 */

// Dice
export {
  createSeededRng,
  createDefaultRng,
  rollDice,
  rollD20,
  rollNotation,
  parseDiceNotation,
  type Rng,
  type AdvantageMode,
  type DieRoll,
  type DiceRollResult,
  type D20RollResult,
} from './dice/index.js';

// Creatures
export {
  createCreature,
  cloneCreature,
  abilityModifier,
  createHitPoints,
  defaultAbilities,
  hasCondition,
  addCondition,
  removeCondition,
  isIncapacitated,
  applyDamage,
  applyDamageWhileDying,
  applyHealing,
  setTemporaryHp,
  markDead,
  stabilize,
  getAttackBonus,
  getDamageModifier,
  getAbilityModifier,
  createGuard,
  createGoblin,
  createFighterPc,
  createRoguePc,
  type Creature,
  type AbilityScores,
  type AbilityName,
  type HitPoints,
  type WeaponAttack,
  type ConditionName,
  type CreatureKind,
  type CreateCreatureOptions,
} from './creatures/index.js';

// Combat
export {
  createEncounter,
  startEncounter,
  nextTurn,
  endEncounter,
  attack,
  heal,
  dealDamage,
  deathSavingThrow,
  getCurrentCreature,
  getAliveCreatures,
  summarizeHp,
  type Encounter,
  type EncounterStatus,
  type CombatEvent,
  type AttackResult,
} from './combat/index.js';

// Checks
export {
  abilityCheck,
  savingThrow,
  type CheckResult,
} from './checks/index.js';

// Session state
export {
  createSession,
  serializeSession,
  deserializeSession,
  cloneSession,
  touchSession,
  upsertCreature,
  setEncounter,
  type SessionState,
} from './state/index.js';

export * as characters from './characters/index.js';
