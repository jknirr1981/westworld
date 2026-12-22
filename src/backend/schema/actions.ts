import { z } from 'zod';
import type { ActionProposal, ProposeActionsInput } from '../types.js';
import { GameError } from '../types.js';
import { itemPropertiesSchema } from './worldgen.js';

const newItemSchema = z.object({
  name: z.string().min(1),
  description: z.string().optional(),
  categoryId: z.string().min(1),
  properties: itemPropertiesSchema.optional(),
});

const actionSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('damage'),
    actorId: z.string().min(1),
    amount: z.number().int().nonnegative(),
    damageType: z.string().optional(),
    source: z.string().optional(),
  }),
  z.object({
    type: z.literal('heal'),
    actorId: z.string().min(1),
    amount: z.number().int().nonnegative(),
    source: z.string().optional(),
  }),
  z.object({
    type: z.literal('add_item'),
    actorId: z.string().min(1),
    itemDefId: z.string().optional(),
    item: newItemSchema.optional(),
    quantity: z.number().int().positive(),
    containerId: z.string().optional(),
  }),
  z.object({
    type: z.literal('remove_item'),
    instanceId: z.string().min(1),
    quantity: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('transfer_item'),
    instanceId: z.string().min(1),
    toActorId: z.string().min(1),
    quantity: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('equip_item'),
    instanceId: z.string().min(1),
    equipped: z.boolean(),
    slot: z.string().optional(),
  }),
  z.object({
    type: z.literal('spend_resource'),
    actorId: z.string().min(1),
    resourceId: z.string().min(1),
    amount: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('restore_resource'),
    actorId: z.string().min(1),
    resourceId: z.string().min(1),
    amount: z.number().int().positive(),
  }),
  z.object({
    type: z.literal('set_resource'),
    actorId: z.string().min(1),
    resourceId: z.string().min(1),
    current: z.number().int(),
    max: z.number().int().optional(),
  }),
  z.object({
    type: z.literal('apply_condition'),
    actorId: z.string().min(1),
    conditionId: z.string().min(1),
    remainingRounds: z.number().int().nonnegative().optional(),
    notes: z.string().optional(),
  }),
  z.object({
    type: z.literal('remove_condition'),
    actorId: z.string().min(1),
    conditionId: z.string().min(1),
  }),
  z.object({
    type: z.literal('use_item'),
    instanceId: z.string().min(1),
  }),
  z.object({
    type: z.literal('spawn_npc'),
    npc: z.object({
      name: z.string().min(1),
      concept: z.string().optional(),
      description: z.string().optional(),
      stats: z.record(z.string(), z.number().int()).optional(),
      resources: z
        .record(
          z.string(),
          z.object({
            current: z.number().int(),
            max: z.number().int().nullable().optional(),
          }),
        )
        .optional(),
      inventory: z
        .array(
          z.object({
            itemDefId: z.string().optional(),
            item: newItemSchema.optional(),
            quantity: z.number().int().positive(),
          }),
        )
        .optional(),
    }),
  }),
  z.object({
    type: z.literal('start_encounter'),
    actorIds: z.array(z.string().min(1)).min(1),
    name: z.string().optional(),
  }),
  z.object({ type: z.literal('end_encounter') }),
  z.object({ type: z.literal('next_turn') }),
  z.object({
    type: z.literal('set_stat'),
    actorId: z.string().min(1),
    statId: z.string().min(1),
    value: z.number().int(),
  }),
  z.object({ type: z.literal('kill'), actorId: z.string().min(1) }),
  z.object({ type: z.literal('stabilize'), actorId: z.string().min(1) }),
  z.object({
    type: z.literal('check'),
    actorId: z.string().min(1),
    statId: z.string().min(1).optional(),
    skillId: z.string().min(1).optional(),
    save: z.boolean().optional(),
    dc: z.number().int().positive().optional(),
    proficient: z.boolean().optional(),
    mode: z.enum(['normal', 'advantage', 'disadvantage']).optional(),
  }),
  z.object({
    type: z.literal('sheet_roll'),
    actorId: z.string().min(1),
    kind: z.enum(['ability', 'save', 'skill', 'initiative', 'attack', 'damage', 'spell_attack', 'spell_damage', 'spell_heal']),
    key: z.string().optional(),
    mode: z.enum(['normal', 'advantage', 'disadvantage']).optional(),
    crit: z.boolean().optional(),
    dc: z.number().int().positive().optional(),
  }),
  z.object({
    type: z.literal('attack'),
    actorId: z.string().min(1),
    targetId: z.string().min(1),
    attackId: z.string().optional(),
    mode: z.enum(['normal', 'advantage', 'disadvantage']).optional(),
  }),
  z.object({
    type: z.literal('roll_dice'),
    notation: z.string().min(1),
    actorId: z.string().optional(),
    reason: z.string().optional(),
  }),
]);

export const proposeActionsSchema = z.object({
  expectedVersion: z.number().int().nonnegative(),
  actions: z.array(actionSchema).min(1),
  reason: z.string().optional(),
  proposedBy: z.string().optional(),
});

export function parseProposeActions(raw: unknown): ProposeActionsInput {
  const parsed = proposeActionsSchema.safeParse(raw);
  if (!parsed.success) {
    throw new GameError(
      'VALIDATION_FAILED',
      'Invalid action proposal',
      parsed.error.issues,
    );
  }
  return parsed.data as ProposeActionsInput;
}

export function parseAction(raw: unknown): ActionProposal {
  const parsed = actionSchema.safeParse(raw);
  if (!parsed.success) {
    throw new GameError(
      'VALIDATION_FAILED',
      'Invalid action',
      parsed.error.issues,
    );
  }
  return parsed.data as ActionProposal;
}

export { actionSchema };
