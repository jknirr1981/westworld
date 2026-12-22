import {
  abilityModifier,
} from '../../creatures/index.js';
import { createSeededRng, rollD20, rollNotation, type Rng } from '../../dice/index.js';
import type { Db } from '../db/client.js';
import { newId } from '../db/client.js';
import * as store from '../db/store.js';
import {
  actorToCreature,
  creatureWriteback,
  isSrdCondition,
  srdApplyDamage,
  srdApplyHealing,
  srdKill,
  srdStabilize,
} from '../srd-bridge.js';
import type {
  ActionProposal,
  ActorRecord,
  AppliedAction,
  GenreTemplate,
  ItemDefRecord,
  ItemProperties,
  ResourceDefinition,
  SessionRecord,
  WorldRecord,
} from '../types.js';
import { GameError } from '../types.js';
import { loadCharacterSheet, profileForTemplate } from '../characters/sheets.js';
import {
  doubleDice,
  parseWith,
  planRoll,
  rollRequestSchema,
  toAbility,
  toSkill,
  type CharacterSheet,
  type RollPlan,
  type RollRequest,
} from '../../characters/index.js';

export interface ApplyContext {
  db: Db;
  world: WorldRecord;
  session: SessionRecord;
  template: GenreTemplate;
  reason?: string;
  proposedBy?: string;
  rngConsumed: number;
}

function sessionRng(ctx: ApplyContext): Rng {
  const total = ctx.session.rngCallCount + ctx.rngConsumed;
  const rng = createSeededRng(ctx.session.seed, total);
  const wrapped: Rng = () => {
    ctx.rngConsumed += 1;
    return rng();
  };
  return wrapped;
}

function requireActorInWorld(ctx: ApplyContext, actorId: string): ActorRecord {
  const actor = store.requireActor(ctx.db, actorId);
  if (actor.worldId !== ctx.world.id) {
    throw new GameError(
      'ENTITY_NOT_FOUND',
      `Actor ${actorId} does not belong to this world`,
      { actorId },
      404,
    );
  }
  return actor;
}

function resourceDef(template: GenreTemplate, resourceId: string): ResourceDefinition {
  const def = template.resources.find((r) => r.id === resourceId);
  if (!def) {
    throw new GameError(
      'UNKNOWN_RESOURCE',
      `Resource '${resourceId}' is not defined in template '${template.id}'`,
      { resourceId },
    );
  }
  return def;
}

function clampResource(
  def: ResourceDefinition,
  current: number,
  max: number | null,
): { current: number; max: number | null } {
  let nextMax = max;
  if (def.hasMax) {
    nextMax = max ?? def.defaultMax ?? def.default;
  }
  if (def.absoluteMax !== undefined && nextMax !== null) {
    nextMax = Math.min(nextMax, def.absoluteMax);
  }
  let next = current;
  if (next < def.min) {
    throw new GameError(
      'RESOURCE_RANGE',
      `Resource '${def.id}' cannot go below ${def.min} (attempted ${current})`,
      { resourceId: def.id, attempted: current, min: def.min },
    );
  }
  const cap =
    def.hasMax && nextMax !== null
      ? def.absoluteMax !== undefined
        ? Math.min(nextMax, def.absoluteMax)
        : nextMax
      : def.absoluteMax;
  if (cap !== undefined && cap !== null && next > cap) {
    throw new GameError(
      'RESOURCE_RANGE',
      `Resource '${def.id}' cannot exceed ${cap} (attempted ${current})`,
      { resourceId: def.id, attempted: current, max: cap },
    );
  }
  return { current: next, max: def.hasMax ? nextMax : max };
}

function setClampedResource(
  ctx: ApplyContext,
  actorId: string,
  resourceId: string,
  current: number,
  max: number | null,
): void {
  const def = resourceDef(ctx.template, resourceId);
  const clamped = clampResource(def, current, max);
  store.setResource(ctx.db, actorId, resourceId, clamped.current, clamped.max);
}

function loadCreature(ctx: ApplyContext, actor: ActorRecord) {
  const resources = store.listResources(ctx.db, actor.id);
  const conditions = store.listConditions(ctx.db, actor.id);
  const inventory = store.listInventoryForActor(ctx.db, actor.id);
  const itemDefs = store.listItemDefs(ctx.db, ctx.world.id);
  return actorToCreature(actor, resources, conditions, inventory, itemDefs, ctx.template);
}

function writeCreature(ctx: ApplyContext, actor: ActorRecord, creature: ReturnType<typeof loadCreature>): void {
  const wb = creatureWriteback(creature);
  const hpId = ctx.template.primaryHealthResource;
  store.setResource(ctx.db, actor.id, hpId, wb.hpCurrent, wb.hpMax);
  if (ctx.template.resources.some((r) => r.id === 'temporary_hp')) {
    store.setResource(ctx.db, actor.id, 'temporary_hp', wb.temporaryHp, null);
  }
  // Preserve non-SRD conditions, replace SRD ones from the creature.
  const existing = store.listConditions(ctx.db, actor.id);
  const nonSrd = existing.filter((c) => !isSrdCondition(c.conditionId));
  store.replaceConditions(ctx.db, actor.id, [
    ...wb.conditions,
    ...nonSrd.map((c) => c.conditionId),
  ]);
  if (wb.extras.isDead && ctx.template.conditions.some((c) => c.id === 'dead')) {
    if (!store.hasCondition(ctx.db, actor.id, 'dead')) {
      store.insertCondition(ctx.db, { actorId: actor.id, conditionId: 'dead' });
    }
  }
  store.updateActor(ctx.db, actor.id, {
    extras: { ...actor.extras, ...wb.extras },
  });
}

function applyGenericDamage(
  ctx: ApplyContext,
  actor: ActorRecord,
  amount: number,
): { hpAfter: number; killed: boolean } {
  const hpId = ctx.template.primaryHealthResource;
  const hp = store.getResource(ctx.db, actor.id, hpId);
  if (!hp) {
    throw new GameError('UNKNOWN_RESOURCE', `Actor ${actor.id} has no ${hpId} resource`);
  }
  // Shields absorb first when present.
  let remaining = amount;
  const shields = store.getResource(ctx.db, actor.id, 'shields');
  if (shields && shields.current > 0 && remaining > 0) {
    const absorbed = Math.min(shields.current, remaining);
    store.setResource(ctx.db, actor.id, 'shields', shields.current - absorbed, shields.max);
    remaining -= absorbed;
  }
  const next = Math.max(hp.current - remaining, 0);
  const overflow = remaining - (hp.current - next);
  store.setResource(ctx.db, actor.id, hpId, next, hp.max);
  let killed = false;
  const extras = { ...actor.extras };
  if (next === 0) {
    if (overflow >= (hp.max ?? hp.current) || (hp.current === 0 && remaining > 0)) {
      extras.isDead = true;
      extras.isStable = false;
      killed = true;
      if (ctx.template.conditions.some((c) => c.id === 'dead') && !store.hasCondition(ctx.db, actor.id, 'dead')) {
        store.insertCondition(ctx.db, { actorId: actor.id, conditionId: 'dead' });
      }
    }
    if (ctx.template.conditions.some((c) => c.id === 'unconscious') && !store.hasCondition(ctx.db, actor.id, 'unconscious')) {
      store.insertCondition(ctx.db, { actorId: actor.id, conditionId: 'unconscious' });
    }
  }
  store.updateActor(ctx.db, actor.id, { extras });
  return { hpAfter: next, killed };
}

function applyGenericHeal(ctx: ApplyContext, actor: ActorRecord, amount: number): number {
  const hpId = ctx.template.primaryHealthResource;
  const hp = store.getResource(ctx.db, actor.id, hpId);
  if (!hp) {
    throw new GameError('UNKNOWN_RESOURCE', `Actor ${actor.id} has no ${hpId} resource`);
  }
  if (actor.extras.isDead) {
    return hp.current;
  }
  const cap = hp.max ?? hp.current + amount;
  const next = Math.min(hp.current + amount, cap);
  store.setResource(ctx.db, actor.id, hpId, next, hp.max);
  if (next > 0) {
    store.deleteConditions(ctx.db, actor.id, 'unconscious');
    store.updateActor(ctx.db, actor.id, {
      extras: { ...actor.extras, isStable: false },
    });
  }
  return next;
}

function assertDamageType(template: GenreTemplate, damageType?: string): void {
  if (!damageType) return;
  if (!template.damageTypes.some((d) => d.id === damageType)) {
    throw new GameError(
      'UNKNOWN_DAMAGE_TYPE',
      `Damage type '${damageType}' is not in template '${template.id}'`,
      { damageType },
    );
  }
}

function assertCondition(template: GenreTemplate, conditionId: string): void {
  if (!template.conditions.some((c) => c.id === conditionId)) {
    throw new GameError(
      'UNKNOWN_CONDITION',
      `Condition '${conditionId}' is not in template '${template.id}'`,
      { conditionId },
    );
  }
}

function assertCategory(template: GenreTemplate, categoryId: string): void {
  if (!template.itemCategories.some((c) => c.id === categoryId)) {
    throw new GameError(
      'UNKNOWN_CATEGORY',
      `Item category '${categoryId}' is not in template '${template.id}'`,
      { categoryId },
    );
  }
}

function resolveItemDef(
  ctx: ApplyContext,
  input: {
    itemDefId?: string;
    item?: {
      name: string;
      description?: string;
      categoryId: string;
      properties?: ItemProperties;
    };
  },
): ItemDefRecord {
  if (input.itemDefId) {
    const def = store.requireItemDef(ctx.db, input.itemDefId);
    if (def.worldId !== ctx.world.id) {
      throw new GameError('ENTITY_NOT_FOUND', 'Item definition is not in this world', {
        itemDefId: input.itemDefId,
      }, 404);
    }
    return def;
  }
  if (!input.item) {
    throw new GameError(
      'VALIDATION_FAILED',
      'add_item requires itemDefId or item',
    );
  }
  assertCategory(ctx.template, input.item.categoryId);
  const existing = store.findItemDefByName(ctx.db, ctx.world.id, input.item.name);
  if (existing) return existing;
  return store.insertItemDef(ctx.db, {
    worldId: ctx.world.id,
    name: input.item.name,
    description: input.item.description,
    categoryId: input.item.categoryId,
    properties: input.item.properties,
  });
}

function addItemToActor(
  ctx: ApplyContext,
  actorId: string,
  def: ItemDefRecord,
  quantity: number,
  containerId?: string,
): { instanceId: string; quantity: number; merged: boolean } {
  if (quantity <= 0) {
    throw new GameError('INVALID_QUANTITY', 'Quantity must be positive');
  }
  let container: string | null = containerId ?? null;
  if (container) {
    const bag = store.requireInventory(ctx.db, container);
    if (bag.ownerActorId !== actorId) {
      throw new GameError(
        'INVALID_ACTION',
        'Cannot place an item in a container the actor does not own',
      );
    }
    const bagDef = store.requireItemDef(ctx.db, bag.itemDefId);
    const isContainer =
      Boolean(bagDef.properties.isContainer) ||
      bagDef.categoryId === 'container' ||
      store.listContainedItems(ctx.db, bag.id).length > 0;
    if (!isContainer) {
      throw new GameError(
        'INVALID_CONTAINER',
        `${bagDef.name} is not a container`,
        { containerId: container },
      );
    }
  }
  const stackable = def.properties.unique ? false : def.properties.stackable !== false;
  if (stackable) {
    const existing = store.findStackableInstance(ctx.db, actorId, def.id, container);
    if (existing) {
      const updated = store.updateInventory(ctx.db, existing.id, {
        quantity: existing.quantity + quantity,
      });
      return { instanceId: updated.id, quantity: updated.quantity, merged: true };
    }
  }
  const inst = store.insertInventory(ctx.db, {
    worldId: ctx.world.id,
    itemDefId: def.id,
    ownerActorId: actorId,
    containerId: container,
    quantity,
  });
  return { instanceId: inst.id, quantity: inst.quantity, merged: false };
}

function moveContainerContents(
  ctx: ApplyContext,
  containerId: string,
  toActorId: string,
): void {
  const children = store.listContainedItems(ctx.db, containerId);
  for (const child of children) {
    store.updateInventory(ctx.db, child.id, { ownerActorId: toActorId });
    moveContainerContents(ctx, child.id, toActorId);
  }
}

function requireSheetFor(ctx: ApplyContext, actor: ActorRecord) {
  const loaded = loadCharacterSheet(ctx.db, actor.id, ctx.template);
  if (!loaded) {
    throw new GameError('ENTITY_NOT_FOUND', `${actor.name} has no character sheet`, { actorId: actor.id }, 404);
  }
  return loaded;
}

function addMod(notation: string, n: number): string {
  if (!n) return notation;
  return `${notation}${n > 0 ? '+' : ''}${n}`;
}

function sheetCheck(
  ctx: ApplyContext,
  actor: ActorRecord,
  sheet: CharacterSheet,
  action: Extract<ActionProposal, { type: 'check' }>,
): AppliedAction | undefined {
  const mode = action.mode ?? 'normal';
  let req: RollRequest | undefined;
  const skill = action.skillId ? toSkill(action.skillId) : action.statId ? toSkill(action.statId) : undefined;
  const ability = action.statId ? toAbility(action.statId) : undefined;
  if (action.skillId && !skill) {
    throw new GameError('VALIDATION_FAILED', `Unknown skill '${action.skillId}'`);
  }
  if (skill && !action.save) req = { kind: 'skill', key: skill, mode, dc: action.dc };
  else if (ability) req = { kind: action.save ? 'save' : 'ability', key: ability, mode, dc: action.dc };
  else if (action.statId) {
    // Template stat (e.g. 'agility'): map back to the SRD ability that drives it.
    const projected = profileForTemplate(ctx.template).statProjection[action.statId];
    if (projected) req = { kind: action.save ? 'save' : 'ability', key: projected, mode, dc: action.dc };
  }
  if (!req) return undefined;
  const plan = planRoll(sheet, req);
  const result = executeRollPlan(ctx, actor, plan, req);
  return {
    type: 'check',
    summary: result.summary,
    payload: { ...(result.payload as object), statId: action.statId, skillId: skill },
  };
}

function executeRollPlan(ctx: ApplyContext, actor: ActorRecord, plan: RollPlan, req: RollRequest): AppliedAction {
  const rng = sessionRng(ctx);
  if (plan.d20) {
    const roll = rollD20(plan.d20.modifier, plan.d20.mode, rng);
    const mod = plan.d20.modifier;
    const modBit = mod >= 0 ? `+${mod}` : `${mod}`;
    const success = plan.dc !== undefined ? roll.total >= plan.dc : undefined;
    const critical = plan.d20.critRange <= 20 && roll.natural >= plan.d20.critRange;
    const modeBit = plan.d20.mode === 'normal' ? '' : ` (${plan.d20.mode}: ${roll.rolls.join(' / ')})`;
    const dcBit = plan.dc !== undefined ? ` vs ${req.kind === 'attack' || req.kind === 'spell_attack' ? 'AC' : 'DC'} ${plan.dc}` : '';
    const resultBit = critical ? ' — critical!' : roll.isCriticalMiss && (req.kind === 'attack' || req.kind === 'spell_attack') ? ' — natural 1' : success === undefined ? '' : success ? ' — success' : ' — failure';
    return {
      type: 'sheet_roll',
      summary: `${plan.label}: ${roll.natural}${modBit}=${roll.total}${modeBit}${dcBit}${resultBit}`,
      payload: {
        actorId: actor.id,
        kind: req.kind,
        key: req.key,
        label: plan.label,
        notation: `1d20${modBit}`,
        modifier: mod,
        mode: plan.d20.mode,
        rolls: roll.rolls,
        natural: roll.natural,
        total: roll.total,
        roll,
        dc: plan.dc,
        success,
        critical,
      },
    };
  }
  const dice = plan.dice!;
  const result = rollNotation(dice.notation, rng);
  const total = Math.max(0, result.total);
  const faces = result.rolls.map((r) => r.value).join(', ');
  return {
    type: 'sheet_roll',
    summary: `${plan.label}: ${dice.notation} → [${faces}] = ${total}${dice.heal ? ' HP' : dice.damageType ? ` ${dice.damageType}` : ''}`,
    payload: {
      actorId: actor.id,
      kind: req.kind,
      key: req.key,
      label: plan.label,
      notation: dice.notation,
      total,
      result: { ...result, total },
      damageType: dice.damageType,
      heal: dice.heal ?? false,
    },
  };
}

/**
 * Keep life-state flags/conditions consistent after an authoritative HP override.
 * - HP set to 0 (from > 0): the actor falls unconscious (not stable), death saves reset.
 * - HP set above 0 while unconscious/dead: treat as a GM/engine revive — clear
 *   unconscious, dead, isDead, isStable and death saves so no "zombie" state remains.
 */
function syncHealthState(ctx: ApplyContext, actor: ActorRecord, before: number, after: number): void {
  const fresh = store.requireActor(ctx.db, actor.id);
  const has = (id: string) => ctx.template.conditions.some((c) => c.id === id);
  if (after <= 0) {
    if (fresh.extras.isDead) return;
    if (has('unconscious') && !store.hasCondition(ctx.db, fresh.id, 'unconscious')) {
      store.insertCondition(ctx.db, { actorId: fresh.id, conditionId: 'unconscious' });
    }
    if (before > 0) {
      store.updateActor(ctx.db, fresh.id, {
        extras: { ...fresh.extras, isStable: false, deathSaveSuccesses: 0, deathSaveFailures: 0 },
      });
    }
    return;
  }
  const unconscious = has('unconscious') && store.hasCondition(ctx.db, fresh.id, 'unconscious');
  if (fresh.extras.isDead || unconscious || (has('dead') && store.hasCondition(ctx.db, fresh.id, 'dead'))) {
    if (has('unconscious')) store.deleteConditions(ctx.db, fresh.id, 'unconscious');
    if (has('dead')) store.deleteConditions(ctx.db, fresh.id, 'dead');
    store.updateActor(ctx.db, fresh.id, {
      extras: { ...fresh.extras, isDead: false, isStable: false, deathSaveSuccesses: 0, deathSaveFailures: 0 },
    });
  }
}

export function applyOne(ctx: ApplyContext, action: ActionProposal): AppliedAction {
  switch (action.type) {
    case 'damage': {
      assertDamageType(ctx.template, action.damageType);
      const actor = requireActorInWorld(ctx, action.actorId);
      let hpAfter: number;
      let killed = false;
      if (ctx.template.engineBridge === 'srd') {
        const creature = srdApplyDamage(loadCreature(ctx, actor), action.amount);
        writeCreature(ctx, actor, creature);
        hpAfter = creature.hitPoints.current;
        killed = creature.isDead;
      } else {
        const result = applyGenericDamage(ctx, actor, action.amount);
        hpAfter = result.hpAfter;
        killed = result.killed;
      }
      const summary = `${actor.name} takes ${action.amount} damage${action.damageType ? ` (${action.damageType})` : ''} → HP ${hpAfter}${killed ? ' and is dead' : ''}`;
      return { type: action.type, summary, payload: { actorId: actor.id, hpAfter, killed } };
    }
    case 'heal': {
      const actor = requireActorInWorld(ctx, action.actorId);
      let hpAfter: number;
      if (ctx.template.engineBridge === 'srd') {
        const creature = srdApplyHealing(loadCreature(ctx, actor), action.amount);
        writeCreature(ctx, actor, creature);
        hpAfter = creature.hitPoints.current;
      } else {
        hpAfter = applyGenericHeal(ctx, actor, action.amount);
      }
      const summary = `${actor.name} heals ${action.amount} → HP ${hpAfter}`;
      return { type: action.type, summary, payload: { actorId: actor.id, hpAfter } };
    }
    case 'add_item': {
      const actor = requireActorInWorld(ctx, action.actorId);
      const def = resolveItemDef(ctx, action);
      const result = addItemToActor(ctx, actor.id, def, action.quantity, action.containerId);
      const summary = `Added ${action.quantity}× ${def.name} to ${actor.name}`;
      return { type: action.type, summary, payload: { ...result, itemDefId: def.id } };
    }
    case 'remove_item': {
      const inst = store.requireInventory(ctx.db, action.instanceId);
      const actor = requireActorInWorld(ctx, inst.ownerActorId);
      if (action.quantity > inst.quantity) {
        throw new GameError(
          'NEGATIVE_INVENTORY',
          `Cannot remove ${action.quantity} from a stack of ${inst.quantity}`,
          { instanceId: inst.id, have: inst.quantity, requested: action.quantity },
        );
      }
      const def = store.requireItemDef(ctx.db, inst.itemDefId);
      store.updateInventory(ctx.db, inst.id, { quantity: inst.quantity - action.quantity });
      const summary = `Removed ${action.quantity}× ${def.name} from ${actor.name}`;
      return { type: action.type, summary, payload: { instanceId: inst.id } };
    }
    case 'transfer_item': {
      const inst = store.requireInventory(ctx.db, action.instanceId);
      const from = requireActorInWorld(ctx, inst.ownerActorId);
      const to = requireActorInWorld(ctx, action.toActorId);
      if (action.quantity > inst.quantity) {
        throw new GameError(
          'NEGATIVE_INVENTORY',
          `Cannot transfer ${action.quantity} from a stack of ${inst.quantity}`,
          { instanceId: inst.id, have: inst.quantity, requested: action.quantity },
        );
      }
      const def = store.requireItemDef(ctx.db, inst.itemDefId);
      const isContainer =
        Boolean(def.properties.isContainer) ||
        store.listContainedItems(ctx.db, inst.id).length > 0;
      if (action.quantity === inst.quantity && isContainer) {
        store.updateInventory(ctx.db, inst.id, {
          ownerActorId: to.id,
          containerId: null,
          equipped: false,
        });
        moveContainerContents(ctx, inst.id, to.id);
      } else {
        store.updateInventory(ctx.db, inst.id, { quantity: inst.quantity - action.quantity });
        addItemToActor(ctx, to.id, def, action.quantity);
      }
      const summary = `Transferred ${action.quantity}× ${def.name} from ${from.name} to ${to.name}`;
      return { type: action.type, summary };
    }
    case 'equip_item': {
      const inst = store.requireInventory(ctx.db, action.instanceId);
      requireActorInWorld(ctx, inst.ownerActorId);
      const def = store.requireItemDef(ctx.db, inst.itemDefId);
      store.updateInventory(ctx.db, inst.id, {
        equipped: action.equipped,
        slot: action.slot,
      });
      const summary = `${action.equipped ? 'Equipped' : 'Unequipped'} ${def.name}`;
      return { type: action.type, summary };
    }
    case 'spend_resource': {
      const actor = requireActorInWorld(ctx, action.actorId);
      const def = resourceDef(ctx.template, action.resourceId);
      const current = store.getResource(ctx.db, actor.id, action.resourceId);
      if (!current) {
        throw new GameError(
          'UNKNOWN_RESOURCE',
          `${actor.name} has no resource '${action.resourceId}'`,
        );
      }
      setClampedResource(
        ctx,
        actor.id,
        action.resourceId,
        current.current - action.amount,
        current.max,
      );
      const after = store.getResource(ctx.db, actor.id, action.resourceId)!;
      const summary = `${actor.name} spends ${action.amount} ${def.name} → ${after.current}`;
      return { type: action.type, summary, payload: { after } };
    }
    case 'restore_resource': {
      const actor = requireActorInWorld(ctx, action.actorId);
      const def = resourceDef(ctx.template, action.resourceId);
      const current = store.getResource(ctx.db, actor.id, action.resourceId);
      if (!current) {
        throw new GameError(
          'UNKNOWN_RESOURCE',
          `${actor.name} has no resource '${action.resourceId}'`,
        );
      }
      setClampedResource(
        ctx,
        actor.id,
        action.resourceId,
        current.current + action.amount,
        current.max,
      );
      const after = store.getResource(ctx.db, actor.id, action.resourceId)!;
      const summary = `${actor.name} restores ${action.amount} ${def.name} → ${after.current}`;
      return { type: action.type, summary, payload: { after } };
    }
    case 'set_resource': {
      const actor = requireActorInWorld(ctx, action.actorId);
      const def = resourceDef(ctx.template, action.resourceId);
      const current = store.getResource(ctx.db, actor.id, action.resourceId);
      const max = action.max !== undefined ? action.max : (current?.max ?? def.defaultMax ?? null);
      setClampedResource(ctx, actor.id, action.resourceId, action.current, max);
      if (action.resourceId === ctx.template.primaryHealthResource) {
        const after = store.getResource(ctx.db, actor.id, action.resourceId)!;
        syncHealthState(ctx, actor, current?.current ?? after.current, after.current);
      }
      const summary = `${actor.name} ${def.name} set to ${action.current}`;
      return { type: action.type, summary };
    }
    case 'apply_condition': {
      const actor = requireActorInWorld(ctx, action.actorId);
      assertCondition(ctx.template, action.conditionId);
      if (!store.hasCondition(ctx.db, actor.id, action.conditionId)) {
        store.insertCondition(ctx.db, {
          actorId: actor.id,
          conditionId: action.conditionId,
          remainingRounds: action.remainingRounds,
          notes: action.notes,
        });
      }
      if (action.conditionId === 'dead') {
        store.updateActor(ctx.db, actor.id, {
          extras: { ...actor.extras, isDead: true, isStable: false },
        });
      }
      const summary = `${actor.name} gains condition ${action.conditionId}`;
      return { type: action.type, summary };
    }
    case 'remove_condition': {
      const actor = requireActorInWorld(ctx, action.actorId);
      assertCondition(ctx.template, action.conditionId);
      const removed = store.deleteConditions(ctx.db, actor.id, action.conditionId);
      if (action.conditionId === 'dead') {
        store.updateActor(ctx.db, actor.id, {
          extras: { ...actor.extras, isDead: false },
        });
      }
      const summary = removed
        ? `${actor.name} loses condition ${action.conditionId}`
        : `${actor.name} did not have condition ${action.conditionId}`;
      return { type: action.type, summary };
    }
    case 'use_item': {
      const inst = store.requireInventory(ctx.db, action.instanceId);
      const actor = requireActorInWorld(ctx, inst.ownerActorId);
      const def = store.requireItemDef(ctx.db, inst.itemDefId);
      const effect = def.properties.onUse;
      if (!effect) {
        throw new GameError(
          'INVALID_ACTION',
          `${def.name} has no onUse effect defined`,
          { instanceId: inst.id },
        );
      }
      const parts: string[] = [`${actor.name} uses ${def.name}`];
      if (effect.heal) {
        applyOne(ctx, { type: 'heal', actorId: actor.id, amount: effect.heal, source: def.name });
        parts.push(`heals ${effect.heal}`);
      }
      if (effect.restoreResource) {
        applyOne(ctx, {
          type: 'restore_resource',
          actorId: actor.id,
          resourceId: effect.restoreResource.resourceId,
          amount: effect.restoreResource.amount,
        });
        parts.push(`restores ${effect.restoreResource.amount} ${effect.restoreResource.resourceId}`);
      }
      if (effect.spendResource) {
        applyOne(ctx, {
          type: 'spend_resource',
          actorId: actor.id,
          resourceId: effect.spendResource.resourceId,
          amount: effect.spendResource.amount,
        });
        parts.push(`spends ${effect.spendResource.amount} ${effect.spendResource.resourceId}`);
      }
      if (effect.applyCondition) {
        applyOne(ctx, {
          type: 'apply_condition',
          actorId: actor.id,
          conditionId: effect.applyCondition,
        });
      }
      if (effect.removeCondition) {
        applyOne(ctx, {
          type: 'remove_condition',
          actorId: actor.id,
          conditionId: effect.removeCondition,
        });
      }
      if (effect.consume !== false) {
        if (inst.quantity < 1) {
          throw new GameError('NEGATIVE_INVENTORY', `${def.name} stack is empty`);
        }
        store.updateInventory(ctx.db, inst.id, { quantity: inst.quantity - 1 });
      }
      return { type: action.type, summary: parts.join('; ') };
    }
    case 'spawn_npc': {
      const stats = fillStats(ctx.template, action.npc.stats ?? {});
      const npc = store.insertActor(ctx.db, {
        worldId: ctx.world.id,
        kind: 'npc',
        name: action.npc.name,
        concept: action.npc.concept,
        description: action.npc.description,
        stats,
        extras: defaultExtras(ctx.template),
      });
      seedResources(ctx, npc.id, action.npc.resources);
      if (action.npc.inventory) {
        for (const entry of action.npc.inventory) {
          const def = resolveItemDef(ctx, entry);
          addItemToActor(ctx, npc.id, def, entry.quantity);
        }
      }
      const summary = `Spawned NPC ${npc.name}`;
      return { type: action.type, summary, payload: { actorId: npc.id } };
    }
    case 'start_encounter': {
      const existing = store.getActiveEncounter(ctx.db, ctx.session.id);
      if (existing) {
        throw new GameError(
          'ENCOUNTER_STATE',
          'An encounter is already active in this session',
          { encounterId: existing.id },
        );
      }
      const uniqueIds = [...new Set(action.actorIds)];
      const actors = uniqueIds.map((id) => requireActorInWorld(ctx, id));
      const rng = sessionRng(ctx);
      const initiatives: { id: string; total: number }[] = [];
      if (ctx.template.engineBridge === 'srd') {
        for (const actor of actors) {
          const creature = loadCreature(ctx, actor);
          const roll = rollD20(abilityModifier(creature.abilities.dexterity), 'normal', rng);
          initiatives.push({ id: actor.id, total: roll.total });
        }
      } else {
        const statId = ctx.template.initiativeStat;
        for (const actor of actors) {
          const score = actor.stats[statId] ?? 10;
          const roll = rollD20(abilityModifier(score), 'normal', rng);
          initiatives.push({ id: actor.id, total: roll.total });
        }
      }
      initiatives.sort((a, b) => b.total - a.total || a.id.localeCompare(b.id));
      const enc = store.insertEncounter(ctx.db, {
        sessionId: ctx.session.id,
        name: action.name ?? 'Encounter',
        status: 'active',
        round: 1,
        turnOrder: initiatives.map((i) => i.id),
        currentTurnIndex: 0,
      });
      const summary = `Encounter '${enc.name}' started; initiative ${initiatives
        .map((i) => {
          const n = actors.find((a) => a.id === i.id)?.name ?? i.id;
          return `${n} (${i.total})`;
        })
        .join(', ')}`;
      return {
        type: action.type,
        summary,
        payload: { encounterId: enc.id, turnOrder: enc.turnOrder, initiatives },
      };
    }
    case 'end_encounter': {
      const enc = store.getActiveEncounter(ctx.db, ctx.session.id);
      if (!enc) {
        throw new GameError('ENCOUNTER_STATE', 'No active encounter to end');
      }
      store.updateEncounter(ctx.db, enc.id, { status: 'ended' });
      return { type: action.type, summary: `Encounter '${enc.name}' ended` };
    }
    case 'next_turn': {
      const enc = store.getActiveEncounter(ctx.db, ctx.session.id);
      if (!enc) {
        throw new GameError('ENCOUNTER_STATE', 'No active encounter');
      }
      if (enc.turnOrder.length === 0) {
        throw new GameError('ENCOUNTER_STATE', 'Encounter has no participants');
      }
      let index = enc.currentTurnIndex + 1;
      let round = enc.round;
      if (index >= enc.turnOrder.length) {
        index = 0;
        round += 1;
      }
      store.updateEncounter(ctx.db, enc.id, { currentTurnIndex: index, round });
      const currentId = enc.turnOrder[index]!;
      const current = store.getActor(ctx.db, currentId);
      const summary = `Turn passes to ${current?.name ?? currentId} (round ${round})`;
      return { type: action.type, summary, payload: { currentActorId: currentId, round } };
    }
    case 'set_stat': {
      const actor = requireActorInWorld(ctx, action.actorId);
      const def = ctx.template.stats.find((s) => s.id === action.statId);
      if (!def) {
        throw new GameError(
          'UNKNOWN_STAT',
          `Stat '${action.statId}' is not in template '${ctx.template.id}'`,
        );
      }
      if (action.value < def.min || action.value > def.max) {
        throw new GameError(
          'VALIDATION_FAILED',
          `Stat '${def.id}' must be between ${def.min} and ${def.max}`,
        );
      }
      store.updateActor(ctx.db, actor.id, {
        stats: { ...actor.stats, [action.statId]: action.value },
      });
      const summary = `${actor.name} ${def.name} set to ${action.value}`;
      return { type: action.type, summary };
    }
    case 'kill': {
      const actor = requireActorInWorld(ctx, action.actorId);
      if (ctx.template.engineBridge === 'srd') {
        const creature = srdKill(loadCreature(ctx, actor));
        writeCreature(ctx, actor, creature);
      } else {
        const hpId = ctx.template.primaryHealthResource;
        const hp = store.getResource(ctx.db, actor.id, hpId);
        if (hp) store.setResource(ctx.db, actor.id, hpId, 0, hp.max);
        if (ctx.template.conditions.some((c) => c.id === 'dead') && !store.hasCondition(ctx.db, actor.id, 'dead')) {
          store.insertCondition(ctx.db, { actorId: actor.id, conditionId: 'dead' });
        }
        if (ctx.template.conditions.some((c) => c.id === 'unconscious') && !store.hasCondition(ctx.db, actor.id, 'unconscious')) {
          store.insertCondition(ctx.db, { actorId: actor.id, conditionId: 'unconscious' });
        }
        store.updateActor(ctx.db, actor.id, {
          extras: { ...actor.extras, isDead: true, isStable: false },
        });
      }
      const summary = `${actor.name} is killed`;
      return { type: action.type, summary };
    }
    case 'stabilize': {
      const actor = requireActorInWorld(ctx, action.actorId);
      if (ctx.template.engineBridge === 'srd') {
        const creature = srdStabilize(loadCreature(ctx, actor));
        writeCreature(ctx, actor, creature);
      } else {
        store.updateActor(ctx.db, actor.id, {
          extras: { ...actor.extras, isStable: true },
        });
      }
      const summary = `${actor.name} is stabilized`;
      return { type: action.type, summary };
    }
    case 'check': {
      const actor = requireActorInWorld(ctx, action.actorId);
      const loaded = loadCharacterSheet(ctx.db, actor.id, ctx.template);
      if (loaded) {
        const viaSheet = sheetCheck(ctx, actor, loaded.sheet, action);
        if (viaSheet) return viaSheet;
      }
      if (!action.statId) {
        throw new GameError('VALIDATION_FAILED', 'check needs statId (or skillId for characters with a sheet)');
      }
      const def = ctx.template.stats.find((s) => s.id === action.statId);
      if (!def) {
        throw new GameError(
          'UNKNOWN_STAT',
          `Stat '${action.statId}' is not in template '${ctx.template.id}'`,
        );
      }
      const score = actor.stats[action.statId] ?? def.default;
      const proficientBonus =
        action.proficient && (ctx.template.engineBridge === 'srd' || loaded)
          ? (actor.extras.proficiencyBonus ?? 2)
          : 0;
      const modifier = abilityModifier(score) + proficientBonus;
      const rng = sessionRng(ctx);
      const roll = rollD20(modifier, action.mode ?? 'normal', rng);
      const success = action.dc !== undefined ? roll.total >= action.dc : undefined;
      const dcBit = action.dc !== undefined ? ` vs DC ${action.dc}` : '';
      const resultBit =
        success === undefined ? '' : success ? ' — success' : ' — failure';
      const modBit = modifier >= 0 ? `+${modifier}` : `${modifier}`;
      const summary = `${actor.name} ${def.name} check: ${roll.natural}${modBit}=${roll.total}${dcBit}${resultBit}`;
      return {
        type: action.type,
        summary,
        payload: {
          actorId: actor.id,
          statId: action.statId,
          notation: '1d20',
          roll,
          dc: action.dc,
          success,
        },
      };
    }
    case 'sheet_roll': {
      const actor = requireActorInWorld(ctx, action.actorId);
      const loaded = requireSheetFor(ctx, actor);
      const req = parseWith(rollRequestSchema, action, 'roll');
      const plan = planRoll(loaded.sheet, req);
      return executeRollPlan(ctx, actor, plan, req);
    }
    case 'attack': {
      const actor = requireActorInWorld(ctx, action.actorId);
      const target = requireActorInWorld(ctx, action.targetId);
      if (actor.extras.isDead) {
        throw new GameError('INVALID_ACTION', `${actor.name} is dead and cannot attack`);
      }
      if (target.extras.isDead) {
        throw new GameError('INVALID_ACTION', `${target.name} is already dead`);
      }
      const loaded = requireSheetFor(ctx, actor);
      const atk =
        loaded.sheet.attacks.find((a) => a.id === action.attackId || (action.attackId && a.name.toLowerCase() === action.attackId.toLowerCase())) ??
        (action.attackId ? undefined : loaded.sheet.attacks[0]);
      if (!atk) {
        throw new GameError('ENTITY_NOT_FOUND', `${actor.name} has no attack '${action.attackId}'`, { attackId: action.attackId }, 404);
      }
      const targetSheet = loadCharacterSheet(ctx.db, target.id, ctx.template);
      const targetAc = targetSheet?.sheet.armorClass ?? target.extras.armorClass ?? 10;
      const rng = sessionRng(ctx);
      const roll = rollD20(atk.toHit, action.mode ?? 'normal', rng);
      const crit = roll.natural >= atk.critRange;
      const hit = !roll.isCriticalMiss && (crit || roll.total >= targetAc);
      const modBit = atk.toHit >= 0 ? `+${atk.toHit}` : `${atk.toHit}`;
      let summary = `${actor.name} attacks ${target.name} with ${atk.name}: ${roll.natural}${modBit}=${roll.total} vs AC ${targetAc} — ${crit ? 'critical hit' : hit ? 'hit' : 'miss'}`;
      const payload: Record<string, unknown> = {
        actorId: actor.id,
        targetId: target.id,
        attackId: atk.id,
        toHit: atk.toHit,
        notation: `1d20${modBit}`,
        roll,
        targetAc,
        hit,
        critical: crit,
      };
      if (hit) {
        const base = atk.damageDice === '1d1' ? `1d1${atk.damageBonus ? (atk.damageBonus > 0 ? '+' : '') + atk.damageBonus : ''}` : addMod(atk.damageDice, atk.damageBonus);
        const notation = crit ? doubleDice(base) : base;
        const dmg = rollNotation(notation, rng);
        const amount = Math.max(0, dmg.total);
        const damageType =
          atk.damageType && ctx.template.damageTypes.some((d) => d.id === atk.damageType) ? atk.damageType : undefined;
        const applied = applyOne(ctx, { type: 'damage', actorId: target.id, amount, damageType, source: atk.name });
        const hpAfter = (applied.payload as { hpAfter?: number } | undefined)?.hpAfter;
        summary += `; ${notation} = ${amount} damage${damageType ? ` (${damageType})` : ''}${hpAfter !== undefined ? ` → ${target.name} HP ${hpAfter}` : ''}`;
        payload.damage = { notation, result: dmg, amount, damageType };
        payload.damageApplied = applied.payload;
      }
      return { type: action.type, summary, payload };
    }
    case 'roll_dice': {
      const rng = sessionRng(ctx);
      let result;
      try {
        result = rollNotation(action.notation, rng);
      } catch (err) {
        throw new GameError('VALIDATION_FAILED', (err as Error).message || 'Invalid dice notation');
      }
      const who = action.actorId
        ? requireActorInWorld(ctx, action.actorId).name
        : 'Someone';
      const why = action.reason ? ` (${action.reason})` : '';
      const summary = `${who} rolls ${result.notation}${why}: ${result.total}`;
      return {
        type: action.type,
        summary,
        payload: { actorId: action.actorId, notation: action.notation, result },
      };
    }
    default: {
      const never: never = action;
      throw new GameError('VALIDATION_FAILED', `Unsupported action type: ${(never as { type: string }).type}`);
    }
  }
}

export function fillStats(
  template: GenreTemplate,
  provided: Record<string, number>,
): Record<string, number> {
  const stats: Record<string, number> = {};
  for (const def of template.stats) {
    const value = provided[def.id] ?? def.default;
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      throw new GameError('VALIDATION_FAILED', `Stat '${def.id}' must be a whole number`);
    }
    if (value < def.min || value > def.max) {
      throw new GameError(
        'VALIDATION_FAILED',
        `Stat '${def.id}' must be between ${def.min} and ${def.max}`,
      );
    }
    stats[def.id] = value;
  }
  for (const key of Object.keys(provided)) {
    if (!template.stats.some((s) => s.id === key)) {
      throw new GameError(
        'UNKNOWN_STAT',
        `Unknown stat '${key}' for template '${template.id}'`,
      );
    }
  }
  return stats;
}

export function defaultExtras(template: GenreTemplate): ActorRecord['extras'] {
  const extras: ActorRecord['extras'] = { isDead: false, isStable: false };
  if (template.engineBridge === 'srd') {
    extras.armorClass = 10;
    extras.proficiencyBonus = 2;
    extras.speed = 30;
    extras.deathSaveSuccesses = 0;
    extras.deathSaveFailures = 0;
  }
  return extras;
}

export function seedResources(
  ctx: { db: Db; template: GenreTemplate },
  actorId: string,
  provided?: Record<string, { current: number; max?: number | null }>,
): void {
  if (provided) {
    for (const key of Object.keys(provided)) {
      resourceDef(ctx.template, key);
    }
  }
  for (const def of ctx.template.resources) {
    const given = provided?.[def.id];
    const max = def.hasMax ? (given?.max ?? def.defaultMax ?? def.default) : (given?.max ?? null);
    const current = given?.current ?? def.default;
    if (typeof current !== 'number' || !Number.isInteger(current)) {
      throw new GameError('VALIDATION_FAILED', `Resource '${def.id}' current value must be a whole number`);
    }
    if (max !== null && (typeof max !== 'number' || !Number.isInteger(max))) {
      throw new GameError('VALIDATION_FAILED', `Resource '${def.id}' max value must be a whole number`);
    }
    const clamped = clampResource(def, current, max);
    store.setResource(ctx.db, actorId, def.id, clamped.current, clamped.max);
  }
}

export { newId };
