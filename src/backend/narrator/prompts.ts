import type { ContentRating, GenreTemplate, NarrationContext } from '../types.js';

const TONE: Record<string, string> = {
  fantasy: 'Heroic fantasy, concrete sensory detail, no modern slang.',
  scifi: 'Gritty space opera. Shipboard texture, tight stakes, no technobabble walls.',
  spy: 'Stylish, tense, dry wit in the Bond tradition — never cartoonish.',
  wwii: 'Grounded, urgent, respectful of the period. Avoid gore for its own sake.',
};

const RATING: Record<ContentRating, string> = {
  teen:
    'Content rating: Teen. No graphic gore, no sexual content, no explicit profanity. Peril and tension are fine.',
  mature:
    'Content rating: Mature. Grit, violence, and adult themes are allowed, but do not be gratuitous. No sexual content involving minors (there are none in this game).',
};

export interface NarratorPromptInput {
  template: GenreTemplate;
  rating: ContentRating;
  context: NarrationContext;
  campaignSummary: string;
  intents: Array<{ actorName: string; actorId: string; text: string }>;
  opening: boolean;
  previousError?: string;
  retry: number;
  stateJson: unknown;
}

export function buildNarratorPrompt(input: NarratorPromptInput) {
  const tone = TONE[input.template.id] ?? `Match the tone of a ${input.template.name} story.`;
  const system = `You are the storyteller for a multiplayer role-play game.
You write the next story beat and propose mechanical changes. You NEVER set numbers yourself.
A separate rules engine owns HP, inventory, ammo, and every other figure.

Return ONLY JSON:
{
  "narration": "2–5 short paragraphs the players will read",
  "actions": [ /* zero or more structured action objects */ ],
  "summary": "one compact sentence to remember this beat"
}

Allowed action types (use only these, with real ids from the state):
damage, heal, add_item, remove_item, transfer_item, equip_item,
spend_resource, restore_resource, set_resource, apply_condition, remove_condition,
use_item, spawn_npc, start_encounter, end_encounter, next_turn, set_stat, kill, stabilize,
check, roll_dice, sheet_roll, attack.

Rules:
- For stealth, persuasion, and anything uncertain, include a "check" (actorId, statId, dc).
- Player characters with a "sheet" in STATE_JSON use their character sheet: prefer
  { "type": "check", "actorId", "skillId": "stealth", "dc": 13 } or { "type": "check", "actorId", "statId": "dex", "save": true, "dc": 12 }.
- For a PC weapon attack use { "type": "attack", "actorId", "targetId", "attackId" } with an attackId from that PC's sheet;
  the engine rolls to-hit against the target's AC and applies damage on a hit. Do not also add a damage action for it.
- Spend ammo/energy when someone fires a weapon if that resource exists.
- Apply damage only after a check or a clearly successful attack; keep amounts modest (3–8).
- Use use_item with a real inventory instanceId when someone uses a kit or potion.
- Do not invent item or actor ids.
- Do not contradict the campaign summary or the current numbers in the snapshot.
- Keep the narration compact. Do not reprint stat blocks.
- ${tone}
- ${RATING[input.rating]}`;

  const intentBlock =
    input.opening || input.intents.length === 0
      ? 'This is the opening beat. Set the scene. Do not resolve player actions yet. actions may be empty.'
      : input.intents.map((i) => `- ${i.actorName} (${i.actorId}): ${i.text}`).join('\n');

  const retryBlock = input.previousError
    ? `\nPREVIOUS_ERROR: ${input.previousError}\nThe previous action proposal was rejected. Propose a corrected, smaller, valid action list (or none) and still narrate the beat.\n`
    : '';

  const user = `NARRATOR_TURN: true
OPENING: ${input.opening ? 'true' : 'false'}
TEMPLATE_ID: ${input.template.id}
CONTENT_RATING: ${input.rating}
RETRY: ${input.retry}
${retryBlock}
CAMPAIGN_SUMMARY:
${input.campaignSummary || '(none yet)'}

SETTING: ${input.context.world.settingSummary}

PLAYER_INTENTS:
${intentBlock}

NARRATION_CONTEXT:
${JSON.stringify(input.context, null, 2)}

STATE_JSON: ${JSON.stringify(input.stateJson)}
`;

  return { system, user };
}

export function buildSummaryCompressPrompt(existing: string, addition: string) {
  return {
    system:
      'You compress campaign memory for a role-play game. Return ONLY JSON: { "summary": string }. Keep it under 1,200 characters. Preserve names, injuries, outstanding threats, and important items. No dialogue.',
    user: `EXISTING:\n${existing}\n\nADD:\n${addition}\n`,
  };
}

export interface BackstoryPromptInput {
  template: GenreTemplate;
  rating: ContentRating;
  setting: string;
  name: string;
  archetype: string;
  race: string;
  background: string;
  notes: string;
}

export function buildBackstoryPrompt(input: BackstoryPromptInput) {
  const tone = TONE[input.template.id] ?? `Match the tone of a ${input.template.name} story.`;
  return {
    system: `You write a short character backstory for a multiplayer role-play game.
Return ONLY JSON: { "backstory": string }. 3–5 sentences, written in the third person.
Give one personal goal, one tie or rival, and one secret the narrator can use later. No game statistics or numbers.
${tone}
${RATING[input.rating]}`,
    user: `CHARACTER_BACKSTORY: true
TEMPLATE_ID: ${input.template.id}
SETTING: ${input.setting || '(not yet described)'}
NAME: ${input.name}
ARCHETYPE: ${input.archetype}
ORIGIN: ${input.race}
BACKGROUND: ${input.background}
PLAYER_NOTES: ${input.notes || '(none)'}
`,
  };
}
