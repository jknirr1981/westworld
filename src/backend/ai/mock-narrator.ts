import type { LlmPrompt } from './provider.js';

interface MockItem {
  id: string;
  name: string;
  quantity: number;
  onUseHeal?: number;
}

interface MockActor {
  id: string;
  name: string;
  kind: 'pc' | 'npc';
  hp?: number;
  hpMax?: number;
  resources?: Record<string, number>;
  inventory?: MockItem[];
  stats?: Record<string, number>;
}

interface MockIntent {
  actorId: string;
  actorName: string;
  memberName?: string;
  text: string;
}

interface MockState {
  templateId?: string;
  opening?: boolean;
  retry?: number;
  previousError?: string;
  setting?: string;
  intents?: MockIntent[];
  party?: MockActor[];
  npcs?: MockActor[];
}

export interface MockNarratorOutput {
  narration: string;
  actions: unknown[];
  summary: string;
}

function extractState(prompt: LlmPrompt): MockState {
  const match = prompt.user.match(/STATE_JSON:\s*(\{[\s\S]*\})/);
  if (!match?.[1]) return {};
  try {
    return JSON.parse(match[1]) as MockState;
  } catch {
    // Try a more conservative slice
    const start = prompt.user.indexOf('STATE_JSON:');
    const raw = prompt.user.slice(start + 'STATE_JSON:'.length).trim();
    const end = raw.lastIndexOf('}');
    if (end > 0) {
      try {
        return JSON.parse(raw.slice(0, end + 1)) as MockState;
      } catch {
        return {};
      }
    }
    return {};
  }
}

function firstLivingNpc(state: MockState): MockActor | undefined {
  return (state.npcs ?? []).find((n) => (n.hp === undefined || n.hp > 0) && n.kind !== 'pc');
}

function findHealItem(actor: MockActor): MockItem | undefined {
  return (actor.inventory ?? []).find((i) => (i.onUseHeal ?? 0) > 0 && i.quantity > 0);
}

function attackStat(templateId: string | undefined): string {
  if (templateId === 'spy' || templateId === 'wwii') return 'marksmanship';
  if (templateId === 'scifi') return 'agility';
  return 'strength';
}

function sneakStat(templateId: string | undefined): string {
  if (templateId === 'spy') return 'stealth';
  if (templateId === 'scifi') return 'agility';
  if (templateId === 'wwii') return 'agility';
  return 'dexterity';
}

function talkStat(templateId: string | undefined): string {
  if (templateId === 'spy') return 'charm';
  if (templateId === 'scifi') return 'presence';
  if (templateId === 'wwii') return 'leadership';
  return 'charisma';
}

function spendResource(actor: MockActor, templateId?: string): { resourceId: string; amount: number } | null {
  const res = actor.resources ?? {};
  if (templateId === 'spy' && (res.ammo ?? 0) > 0) return { resourceId: 'ammo', amount: 1 };
  if (templateId === 'wwii' && (res.ammo ?? 0) > 0) return { resourceId: 'ammo', amount: 1 };
  if (templateId === 'scifi' && (res.energy ?? 0) > 0) return { resourceId: 'energy', amount: 1 };
  return null;
}

function damageType(templateId?: string): string {
  if (templateId === 'spy' || templateId === 'wwii') return 'ballistic';
  if (templateId === 'scifi') return 'energy';
  return 'slashing';
}

function toneOpening(templateId: string | undefined, setting: string | undefined, npcs: MockActor[]): string {
  const names = npcs.map((n) => n.name).join(' and ');
  const backdrop = setting ? setting.split('.')[0] + '.' : 'The scene is already in motion.';
  if (templateId === 'spy') {
    return `${backdrop} Neon signage paints the wet pavement. ${names || 'A rival'} is already here, watching the room over the rim of a glass. The job is simple on paper. It never is.`;
  }
  if (templateId === 'scifi') {
    return `${backdrop} Recycled air hums through the bulkheads. ${names || 'Someone'} is on the other side of the hatch, and the ship's lights flicker like a warning.`;
  }
  if (templateId === 'wwii') {
    return `${backdrop} The last of the daylight dies in the hedgerow. ${names || 'The enemy'} is close enough that you can hear metal on metal. Keep low. Keep moving.`;
  }
  return `${backdrop} Torchlight crawls along damp stone. ${names || 'Trouble'} waits ahead, and the party's footsteps sound too loud in the dark.`;
}

export function mockNarratorResponse(prompt: LlmPrompt): MockNarratorOutput {
  const state = extractState(prompt);
  const retry = state.retry ?? 0;
  const previousError = state.previousError ?? (prompt.user.includes('PREVIOUS_ERROR:') ? 'invalid' : '');

  // On retry after a rejected proposal, drop risky mutations and narrate a clean beat.
  if (retry > 0 && previousError) {
    const actor = state.intents?.[0];
    const actions =
      actor?.actorId
        ? [{ type: 'check', actorId: actor.actorId, statId: sneakStat(state.templateId), dc: 12 }]
        : [];
    return {
      narration:
        'The moment hangs, then the plan is adjusted. No one overreaches; they watch, wait, and take the safer line.',
      actions,
      summary: 'The party steadies and takes a more careful approach.',
    };
  }

  if (state.opening || (state.intents ?? []).length === 0) {
    const npcs = state.npcs ?? [];
    return {
      narration: toneOpening(state.templateId, state.setting, npcs),
      actions: [],
      summary: 'The party arrives and takes in the scene.',
    };
  }

  const actions: unknown[] = [];
  const lines: string[] = [];
  const npc = firstLivingNpc(state);
  const templateId = state.templateId;

  for (const intent of state.intents ?? []) {
    const actor = (state.party ?? []).find((p) => p.id === intent.actorId);
    const text = intent.text.toLowerCase();
    const name = intent.actorName || actor?.name || 'Someone';

    if (/heal|medkit|bandage|med-gel|potion|first aid|patch/.test(text)) {
      const item = actor ? findHealItem(actor) : undefined;
      if (item) {
        actions.push({ type: 'use_item', instanceId: item.id });
        lines.push(`${name} uses the ${item.name}, and color returns to a taut face.`);
      } else {
        lines.push(`${name} looks for a kit, but there is nothing left to bind the wound with.`);
      }
      continue;
    }

    if (/attack|shoot|fire|strike|hit|fight|stab|charge|kill|blast|ambush/.test(text)) {
      if (actor) {
        actions.push({
          type: 'check',
          actorId: actor.id,
          statId: attackStat(templateId),
          dc: 12,
        });
        const spend = spendResource(actor, templateId);
        if (spend) actions.push({ type: 'spend_resource', actorId: actor.id, ...spend });
      }
      if (npc) {
        actions.push({
          type: 'damage',
          actorId: npc.id,
          amount: 5,
          damageType: damageType(templateId),
          source: name,
        });
        lines.push(`${name} commits to the attack. ${npc.name} staggers under the blow.`);
      } else {
        lines.push(`${name} moves to strike, but the opposition has already gone to ground.`);
      }
      continue;
    }

    if (/sneak|stealth|hide|infiltrat|slip|creep|shadow/.test(text)) {
      if (actor) {
        actions.push({ type: 'check', actorId: actor.id, statId: sneakStat(templateId), dc: 13 });
      }
      lines.push(`${name} shrinks into cover, counting breaths, waiting for the gap in the watch.`);
      continue;
    }

    if (/talk|persuade|charm|convince|negotiate|bluff|question|interrogate/.test(text)) {
      if (actor) {
        actions.push({ type: 'check', actorId: actor.id, statId: talkStat(templateId), dc: 13 });
      }
      const other = npc?.name ?? 'the other party';
      lines.push(`${name} tries a different kind of pressure, words aimed carefully at ${other}.`);
      continue;
    }

    if (/cover|hide behind|get down|duck/.test(text) && actor && (actor.resources?.cover !== undefined)) {
      actions.push({ type: 'restore_resource', actorId: actor.id, resourceId: 'cover', amount: 1 });
      lines.push(`${name} drops into cover and makes a smaller target of themselves.`);
      continue;
    }

    lines.push(`${name} follows through: ${intent.text.trim()}`);
  }

  if (lines.length === 0) {
    lines.push('A tense pause stretches, then the next move presents itself.');
  }

  const summary = (state.intents ?? [])
    .map((i) => `${i.actorName} ${i.text}`.trim())
    .join('; ')
    .slice(0, 240) || 'The scene advances.';

  return {
    narration: lines.join(' '),
    actions,
    summary: summary.length > 180 ? `${summary.slice(0, 177)}...` : summary,
  };
}
