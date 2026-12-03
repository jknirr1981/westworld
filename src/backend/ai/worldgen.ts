import type { GenreTemplate, GeneratedWorldDraft, LlmUsage } from '../types.js';
import { parseGeneratedWorld } from '../schema/worldgen.js';
import type { LlmPrompt, LlmProvider } from './provider.js';

export function buildWorldGenPrompt(
  concept: string,
  template: GenreTemplate,
  options: { partyMode?: boolean } = {},
): LlmPrompt {
  const stats = template.stats
    .map((s) => `- ${s.id} (${s.name}): integer ${s.min}–${s.max}, default ${s.default}`)
    .join('\n');
  const resources = template.resources
    .map((r) =>
      r.hasMax
        ? `- ${r.id} (${r.name}): current + max (default ${r.default}/${r.defaultMax})`
        : `- ${r.id} (${r.name}): current only (default ${r.default})`,
    )
    .join('\n');
  const categories = template.itemCategories.map((c) => c.id).join(', ');
  const damageTypes = template.damageTypes.map((d) => d.id).join(', ');
  const conditions = template.conditions.map((c) => c.id).join(', ');

  const partyRules = options.partyMode
    ? `- This is a multiplayer party game. Leave "characters" as an empty array — players will create their own PCs.
- Include 1–3 interesting NPCs in "npcs".
- Write a vivid but compact setting.summary (3–6 sentences) that a group can walk into.`
    : `- Include at least one player character in "characters".`;

  const system = `You are a campaign setup assistant for a multiplayer role-play game.
You invent setting, NPCs, and starting situation — but you do NOT run the game,
roll dice, or track numbers after this step. A separate rules engine owns all later state.

Return ONLY a JSON object (no markdown) with this shape:
{
  "name": string,
  "setting": { "title"?: string, "summary": string, "tone"?: string, "era"?: string },
  "characters": [ { "name", "concept"?, "description"?, "kind"?: "pc", "stats"?: {}, "resources"?: { "<id>": { "current": number, "max"?: number } }, "inventory"?: [ { "name", "categoryId", "description"?, "quantity"?, "equipped"?, "properties"? } ] } ],
  "npcs": [ same shape as characters, kind "npc" ],
  "items"?: [ optional extra item definitions ]
}

Rules:
${partyRules}
- Only use stat ids, resource ids, and categoryId values listed below.
- Stat values must be within the listed ranges.
- Inventory properties may include damageDice, damageType, weaponAbility, ranged, onUse: { consume, heal, restoreResource, spendResource, applyCondition, removeCondition }.
- Do not invent resources or stats that are not on the list.
- Keep descriptions short. No copyrighted book text.`;

  const user = `TEMPLATE_ID: ${template.id}
TEMPLATE_NAME: ${template.name}
CONCEPT: ${concept}
PARTY_MODE: ${options.partyMode ? 'true' : 'false'}

Stats:
${stats}

Resources:
${resources}

Item categories: ${categories}
Damage types: ${damageTypes}
Conditions: ${conditions}

Create a playable starting setup that honors the player's concept.`;

  return { system, user };
}

export async function generateWorldDraft(
  provider: LlmProvider,
  concept: string,
  template: GenreTemplate,
  options: { partyMode?: boolean } = {},
): Promise<{ draft: GeneratedWorldDraft; usage?: LlmUsage }> {
  const prompt = buildWorldGenPrompt(concept, template, options);
  if (typeof provider.complete === 'function') {
    const completion = await provider.complete(prompt, { expectJson: true });
    const draft = parseGeneratedWorld(template, completion.parsed, options);
    return { draft, usage: completion.usage };
  }
  const raw = await provider.completeJson(prompt);
  return { draft: parseGeneratedWorld(template, raw, options) };
}
