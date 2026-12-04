import type { GeneratedWorldDraft, GenreTemplate } from '../types.js';
import { getTemplate } from '../templates/index.js';
import {
  usageFromText,
  type LlmCompletion,
  type LlmPrompt,
  type LlmProvider,
} from './provider.js';
import { mockNarratorResponse } from './mock-narrator.js';

function extractMarker(user: string, name: string): string | undefined {
  const re = new RegExp(`${name}:\\s*(.+)`, 'i');
  const match = user.match(re);
  return match?.[1]?.trim();
}

function titleFromConcept(concept: string, fallback: string): string {
  const trimmed = concept.trim();
  if (trimmed.length > 0 && trimmed.length <= 60) return trimmed;
  const first = trimmed.split(/[.!?]/)[0]?.trim() ?? '';
  if (first.length > 0 && first.length <= 80) return first;
  return fallback;
}

function pickName(concept: string, fallback: string): string {
  const named = concept.match(/(?:named|called|is)\s+([A-Z][A-Za-z0-9' -]{1,40})/);
  if (named?.[1]) return named[1].trim();
  return fallback;
}

function draftFor(template: GenreTemplate, concept: string): GeneratedWorldDraft {
  const title = titleFromConcept(concept, `${template.name} Campaign`);

  if (template.id === 'spy') {
    const hero = pickName(concept, 'Agent Vale');
    return {
      name: title,
      setting: {
        title,
        summary: `${concept.trim()} A Cold-War-tinged espionage sandbox: casinos, safehouses, and quiet professional violence. The backend tracks heat, cover, ammo, and gadgets; the narrator only tells the story.`,
        tone: 'stylish, tense, dry wit',
        era: 'contemporary / Bond-inspired',
      },
      characters: [
        {
          name: hero,
          kind: 'pc',
          concept: 'A field operative equally at home in a tuxedo or a ventilation shaft.',
          description: `${hero} works off-book for a Western intelligence service.`,
          stats: { fitness: 13, agility: 16, intellect: 14, charm: 15, stealth: 16, marksmanship: 15 },
          resources: {
            hp: { current: 14, max: 14 },
            cover: { current: 2, max: 5 },
            heat: { current: 1, max: 10 },
            nerve: { current: 8, max: 8 },
            ammo: { current: 14 },
            cash: { current: 2500 },
            favors: { current: 2 },
          },
          inventory: [
            {
              name: 'Walther PPK',
              categoryId: 'firearm',
              quantity: 1,
              equipped: true,
              description: 'A compact, suppressed-capable pistol.',
              properties: {
                damageDice: '2d6',
                damageType: 'ballistic',
                weaponAbility: 'marksmanship',
                ranged: true,
                stackable: false,
              },
            },
            {
              name: 'Lockpick set',
              categoryId: 'gadget',
              quantity: 1,
              description: 'Slim professional picks in a cigarette case.',
            },
            {
              name: 'Smoke grenade',
              categoryId: 'consumable',
              quantity: 2,
              description: 'Produces a dense grey screen.',
              properties: {
                onUse: { consume: true, applyCondition: 'compromised' },
              },
            },
            {
              name: 'Medkit',
              categoryId: 'consumable',
              quantity: 1,
              description: 'A compact field kit.',
              properties: { onUse: { consume: true, heal: 6 } },
            },
            {
              name: 'False passport',
              categoryId: 'document',
              quantity: 1,
              properties: { unique: true, stackable: false },
            },
          ],
        },
      ],
      npcs: [
        {
          name: 'Q-Section Handler',
          kind: 'npc',
          concept: 'Dry, brilliant quartermaster who never leaves the van.',
          description: 'Provides gadgets and mission briefs over a scratchy earpiece.',
          stats: { fitness: 8, agility: 10, intellect: 18, charm: 12, stealth: 11, marksmanship: 9 },
        },
        {
          name: 'Viktor Kade',
          kind: 'npc',
          concept: 'Arms broker and the operation’s primary target.',
          description: 'Charming, well-dressed, always two bodyguards away from honesty.',
          stats: { fitness: 12, agility: 13, intellect: 15, charm: 16, stealth: 12, marksmanship: 13 },
          resources: { hp: { current: 16, max: 16 }, heat: { current: 0, max: 10 }, ammo: { current: 12 } },
          inventory: [
            {
              name: 'Silver-plated pistol',
              categoryId: 'firearm',
              quantity: 1,
              equipped: true,
              properties: {
                damageDice: '2d6',
                damageType: 'ballistic',
                ranged: true,
                stackable: false,
              },
            },
          ],
        },
      ],
    };
  }

  if (template.id === 'scifi') {
    const hero = pickName(concept, 'Captain Ryn Kasra');
    return {
      name: title,
      setting: {
        title,
        summary: `${concept.trim()} A fringe-space campaign of salvage runs, shipboard firefights, and fragile alliances. Shields, energy, oxygen, and credits are tracked by the engine.`,
        tone: 'gritty space opera',
        era: 'far future',
      },
      characters: [
        {
          name: hero,
          kind: 'pc',
          concept: 'A freelance freighter captain who can fly anything with a pulse drive.',
          description: `${hero} owes the wrong people and is trying to stay ahead of them.`,
          stats: { physique: 12, agility: 15, intellect: 13, hacking: 11, piloting: 17, presence: 14 },
          resources: {
            hp: { current: 14, max: 14 },
            shields: { current: 10, max: 10 },
            energy: { current: 10, max: 10 },
            oxygen: { current: 100, max: 100 },
            credits: { current: 350 },
          },
          inventory: [
            {
              name: 'Pulse pistol',
              categoryId: 'weapon',
              quantity: 1,
              equipped: true,
              properties: {
                damageDice: '2d6',
                damageType: 'energy',
                ranged: true,
                stackable: false,
              },
            },
            {
              name: 'Med-gel pack',
              categoryId: 'consumable',
              quantity: 2,
              description: 'Seals wounds and restores vitals.',
              properties: { onUse: { consume: true, heal: 8 } },
            },
            {
              name: 'Omni-tool',
              categoryId: 'gadget',
              quantity: 1,
            },
          ],
        },
      ],
      npcs: [
        {
          name: 'Unit 9',
          kind: 'npc',
          concept: 'A patched-together shipboard android with a dry sense of duty.',
          stats: { physique: 14, agility: 12, intellect: 16, hacking: 17, piloting: 10, presence: 8 },
          resources: { hp: { current: 16, max: 16 }, shields: { current: 6, max: 6 }, energy: { current: 14, max: 14 }, credits: { current: 0 } },
        },
        {
          name: 'Corsair Vesh',
          kind: 'npc',
          concept: 'A pirate cutter captain who wants the same salvage you do.',
          stats: { physique: 14, agility: 13, intellect: 12, hacking: 10, piloting: 15, presence: 13 },
          resources: { hp: { current: 16, max: 16 }, shields: { current: 8, max: 8 }, energy: { current: 8, max: 8 } },
          inventory: [
            {
              name: 'Plasma cutter',
              categoryId: 'weapon',
              quantity: 1,
              equipped: true,
              properties: { damageDice: '2d8', damageType: 'plasma', stackable: false },
            },
          ],
        },
      ],
    };
  }

  if (template.id === 'wwii') {
    const hero = pickName(concept, 'Sgt. Ana Kowalska');
    return {
      name: title,
      setting: {
        title,
        summary: `${concept.trim()} A small-unit WWII operation behind shifting lines: patrols, raids, and the quiet math of ammo, morale, and rations.`,
        tone: 'gritty, grounded, occasional pulp',
        era: '1939–1945',
      },
      characters: [
        {
          name: hero,
          kind: 'pc',
          concept: 'A squad leader who keeps people alive first and looks heroic second.',
          stats: { strength: 13, agility: 14, endurance: 15, intellect: 12, leadership: 16, marksmanship: 14 },
          resources: {
            hp: { current: 14, max: 14 },
            stamina: { current: 10, max: 10 },
            morale: { current: 8, max: 8 },
            ammo: { current: 24 },
            rations: { current: 3 },
            cover: { current: 1, max: 5 },
          },
          inventory: [
            {
              name: 'Service rifle',
              categoryId: 'firearm',
              quantity: 1,
              equipped: true,
              properties: { damageDice: '2d8', damageType: 'ballistic', ranged: true, stackable: false },
            },
            {
              name: 'Field dressing',
              categoryId: 'medical',
              quantity: 2,
              properties: { onUse: { consume: true, heal: 5, removeCondition: 'bleeding' } },
            },
          ],
        },
      ],
      npcs: [
        {
          name: 'Cpl. Ellis Ward',
          kind: 'npc',
          concept: 'A radio operator with a knack for finding cover.',
          stats: { strength: 11, agility: 13, endurance: 12, intellect: 14, leadership: 10, marksmanship: 12 },
        },
        {
          name: 'Lt. Helmut Kraus',
          kind: 'npc',
          concept: 'An opposing officer coordinating the local garrison.',
          stats: { strength: 12, agility: 12, endurance: 13, intellect: 14, leadership: 15, marksmanship: 13 },
          resources: { hp: { current: 14, max: 14 }, ammo: { current: 16 }, morale: { current: 7, max: 8 } },
        },
      ],
    };
  }

  // fantasy default (and unknown custom templates get a fantasy-flavored but template-aligned fill)
  const hero = pickName(concept, 'Aric Thorn');
  const stats: Record<string, number> = {};
  for (const s of template.stats) {
    stats[s.id] = Math.min(s.max, Math.max(s.min, s.default + 2));
  }
  if (template.id === 'fantasy') {
    return {
      name: title,
      setting: {
        title,
        summary: `${concept.trim()} A sword-and-sorcery frontier where the SRD engine owns HP, attacks, and death saves.`,
        tone: 'heroic fantasy',
        era: 'medieval / mythic',
      },
      characters: [
        {
          name: hero,
          kind: 'pc',
          concept: 'A seasoned fighter looking for one last honest job.',
          stats: { strength: 16, dexterity: 12, constitution: 14, intelligence: 10, wisdom: 11, charisma: 13 },
          resources: { hp: { current: 22, max: 22 }, gp: { current: 15 } },
          inventory: [
            {
              name: 'Longsword',
              categoryId: 'weapon',
              quantity: 1,
              equipped: true,
              properties: {
                damageDice: '1d8',
                damageType: 'slashing',
                weaponAbility: 'strength',
                proficient: true,
                stackable: false,
              },
            },
            {
              name: 'Potion of Healing',
              categoryId: 'potion',
              quantity: 1,
              properties: { onUse: { consume: true, heal: 7 } },
            },
          ],
        },
      ],
      npcs: [
        {
          name: 'Goblin Scout',
          kind: 'npc',
          concept: 'A skirmisher watching the road.',
          stats: { strength: 8, dexterity: 14, constitution: 10, intelligence: 10, wisdom: 8, charisma: 8 },
          resources: { hp: { current: 7, max: 7 } },
          inventory: [
            {
              name: 'Scimitar',
              categoryId: 'weapon',
              quantity: 1,
              equipped: true,
              properties: { damageDice: '1d6', damageType: 'slashing', weaponAbility: 'dexterity', stackable: false },
            },
          ],
        },
      ],
    };
  }

  const firstCategory = template.itemCategories[0]?.id ?? 'gear';
  return {
    name: title,
    setting: {
      title,
      summary: concept.trim() || `A ${template.name} campaign.`,
      tone: 'player-defined',
    },
    characters: [
      {
        name: hero,
        kind: 'pc',
        concept: 'The protagonist described in the concept.',
        stats,
        inventory: [
          { name: 'Signature gear', categoryId: firstCategory, quantity: 1 },
        ],
      },
    ],
    npcs: [
      {
        name: 'Rival',
        kind: 'npc',
        concept: 'An opposing force generated from the concept.',
        stats,
      },
    ],
  };
}

/**
 * Deterministic, offline provider. Parses TEMPLATE_ID and CONCEPT markers
 * from the world-gen prompt and returns valid JSON for that template.
 * Also produces playable canned narration for the storyteller loop.
 */
export class MockLlmProvider implements LlmProvider {
  readonly name = 'mock';
  readonly model = 'mock';

  async complete(prompt: LlmPrompt, _options: { expectJson?: boolean } = {}): Promise<LlmCompletion> {
    const parsed = this.buildResponse(prompt);
    const text = JSON.stringify(parsed);
    return {
      text,
      parsed,
      usage: usageFromText(this.model, prompt.system, prompt.user, text),
      model: this.model,
    };
  }

  async completeJson(prompt: LlmPrompt): Promise<unknown> {
    const result = await this.complete(prompt, { expectJson: true });
    return result.parsed;
  }

  private buildResponse(prompt: LlmPrompt): unknown {
    if (prompt.system.includes('compress campaign memory')) {
      const existing = (prompt.user.split('EXISTING:')[1] ?? '').split('ADD:')[0]?.trim() ?? '';
      const addition = (prompt.user.split('ADD:')[1] ?? '').trim();
      const combined = [existing, addition].filter(Boolean).join(' ');
      const summary = combined.length <= 1200 ? combined : `${combined.slice(0, 500)} … ${combined.slice(-600)}`;
      return { summary };
    }
    if (prompt.user.includes('CHARACTER_BACKSTORY:')) {
      const name = extractMarker(prompt.user, 'NAME') ?? 'The character';
      const archetype = extractMarker(prompt.user, 'ARCHETYPE') ?? 'adventurer';
      const origin = extractMarker(prompt.user, 'ORIGIN') ?? 'unknown';
      return {
        backstory: `${name} is a ${origin} ${archetype.toLowerCase()} who left home after a job went wrong and someone they trusted took the blame. They want to clear that name and earn enough to never answer to anyone again. An old rival still owes them a debt, and would rather see them buried than pay it. ${name} has never told anyone what really happened that night.`,
      };
    }
    if (
      prompt.user.includes('NARRATOR_TURN:') ||
      prompt.user.includes('PLAYER_INTENTS:') ||
      prompt.system.includes('You are the storyteller')
    ) {
      return mockNarratorResponse(prompt);
    }
    const templateId = extractMarker(prompt.user, 'TEMPLATE_ID') ?? 'fantasy';
    const concept = extractMarker(prompt.user, 'CONCEPT') ?? 'An unnamed adventure.';
    const template = getTemplate(templateId);
    const draft = draftFor(template, concept);
    if (/PARTY_MODE:\s*true/i.test(prompt.user)) {
      return { ...draft, characters: [] };
    }
    return draft;
  }
}
