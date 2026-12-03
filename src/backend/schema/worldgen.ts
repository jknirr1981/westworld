import { z } from 'zod';
import type { GeneratedWorldDraft, GenreTemplate } from '../types.js';
import { GameError } from '../types.js';

const itemPropertiesSchema = z
  .object({
    stackable: z.boolean().optional(),
    unique: z.boolean().optional(),
    weight: z.number().optional(),
    damageDice: z.string().optional(),
    damageType: z.string().optional(),
    damageBonus: z.number().optional(),
    weaponAbility: z.string().optional(),
    proficient: z.boolean().optional(),
    ranged: z.boolean().optional(),
    armorBonus: z.number().optional(),
    isContainer: z.boolean().optional(),
    onUse: z
      .object({
        consume: z.boolean().optional(),
        heal: z.number().optional(),
        restoreResource: z
          .object({
            resourceId: z.string(),
            amount: z.number(),
          })
          .optional(),
        spendResource: z
          .object({
            resourceId: z.string(),
            amount: z.number(),
          })
          .optional(),
        applyCondition: z.string().optional(),
        removeCondition: z.string().optional(),
      })
      .optional(),
  })
  .passthrough();

function resourceValueSchema(template: GenreTemplate) {
  const ids = new Set(template.resources.map((r) => r.id));
  return z
    .record(
      z.string(),
      z.object({
        current: z.number(),
        max: z.number().nullable().optional(),
      }),
    )
    .superRefine((val, ctx) => {
      for (const key of Object.keys(val)) {
        if (!ids.has(key)) {
          ctx.addIssue({
            code: 'custom',
            message: `Unknown resource '${key}' for template '${template.id}'`,
            path: [key],
          });
        }
      }
    });
}

function statsSchema(template: GenreTemplate) {
  const byId = new Map(template.stats.map((s) => [s.id, s]));
  return z.record(z.string(), z.number()).superRefine((val, ctx) => {
    for (const [key, value] of Object.entries(val)) {
      const def = byId.get(key);
      if (!def) {
        ctx.addIssue({
          code: 'custom',
          message: `Unknown stat '${key}' for template '${template.id}'`,
          path: [key],
        });
        continue;
      }
      if (value < def.min || value > def.max) {
        ctx.addIssue({
          code: 'custom',
          message: `Stat '${key}' must be between ${def.min} and ${def.max}`,
          path: [key],
        });
      }
    }
  });
}

function inventoryDraftSchema(template: GenreTemplate) {
  const categories = new Set(template.itemCategories.map((c) => c.id));
  return z.array(
    z.object({
      name: z.string().min(1),
      categoryId: z.string().refine((id) => categories.has(id), {
        message: `categoryId is not valid for template '${template.id}'`,
      }),
      description: z.string().optional(),
      quantity: z.number().int().positive().optional(),
      equipped: z.boolean().optional(),
      properties: itemPropertiesSchema.optional(),
    }),
  );
}

function characterDraftSchema(template: GenreTemplate) {
  return z.object({
    name: z.string().min(1),
    concept: z.string().optional(),
    description: z.string().optional(),
    kind: z.enum(['pc', 'npc']).optional(),
    stats: statsSchema(template).optional(),
    resources: resourceValueSchema(template).optional(),
    inventory: inventoryDraftSchema(template).optional(),
  });
}

export function generatedWorldSchema(template: GenreTemplate, partyMode = false) {
  const categories = new Set(template.itemCategories.map((c) => c.id));
  return z.object({
    name: z.string().min(1),
    setting: z.object({
      title: z.string().optional(),
      summary: z.string().min(1),
      tone: z.string().optional(),
      era: z.string().optional(),
    }),
    characters: z.array(characterDraftSchema(template)).min(partyMode ? 0 : 1),
    npcs: z.array(characterDraftSchema(template)),
    items: z
      .array(
        z.object({
          name: z.string().min(1),
          categoryId: z.string().refine((id) => categories.has(id), {
            message: `categoryId is not valid for template '${template.id}'`,
          }),
          description: z.string().optional(),
          properties: itemPropertiesSchema.optional(),
        }),
      )
      .optional(),
  });
}

export function parseGeneratedWorld(
  template: GenreTemplate,
  raw: unknown,
  options: { partyMode?: boolean } = {},
): GeneratedWorldDraft {
  const parsed = generatedWorldSchema(template, options.partyMode === true).safeParse(raw);
  if (!parsed.success) {
    throw new GameError(
      'VALIDATION_FAILED',
      'Generated world failed template validation',
      parsed.error.issues,
    );
  }
  return parsed.data as GeneratedWorldDraft;
}

export { itemPropertiesSchema };
