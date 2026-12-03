import { z } from 'zod';
import { actionSchema } from '../schema/actions.js';
import { GameError } from '../types.js';

export const narratorOutputSchema = z.object({
  narration: z.string().min(1),
  actions: z.array(actionSchema).optional().default([]),
  summary: z.string().optional().default(''),
});

export type NarratorOutput = z.infer<typeof narratorOutputSchema>;

export function parseNarratorOutput(raw: unknown): NarratorOutput {
  const parsed = narratorOutputSchema.safeParse(raw);
  if (!parsed.success) {
    throw new GameError(
      'VALIDATION_FAILED',
      'Narrator output failed validation',
      parsed.error.issues,
    );
  }
  return parsed.data;
}
