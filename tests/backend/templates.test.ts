import { afterEach, describe, expect, it } from 'vitest';
import {
  BUILTIN_TEMPLATES,
  FANTASY_TEMPLATE,
  SCIFI_TEMPLATE,
  SPY_TEMPLATE,
  WWII_TEMPLATE,
  clearCustomTemplates,
  createCustomTemplate,
  getTemplate,
  listTemplates,
  registerTemplate,
  unregisterTemplate,
  validateTemplateShape,
} from '../../src/backend/templates/index.js';
import { GameError } from '../../src/backend/types.js';

afterEach(() => {
  clearCustomTemplates();
});

describe('built-in genre templates', () => {
  const builtins = [
    FANTASY_TEMPLATE,
    SCIFI_TEMPLATE,
    SPY_TEMPLATE,
    WWII_TEMPLATE,
  ];

  it('ships fantasy, sci-fi, spy, and WWII templates', () => {
    expect(listTemplates().map((t) => t.id).sort()).toEqual(
      ['fantasy', 'scifi', 'spy', 'wwii'].sort(),
    );
    expect(BUILTIN_TEMPLATES).toHaveLength(4);
  });

  it.each(builtins)('$id has a valid shape and unique catalog ids', (template) => {
    expect(() => validateTemplateShape(template)).not.toThrow();
    expect(template.builtIn).toBe(true);
    expect(template.stats.length).toBeGreaterThan(0);
    expect(template.resources.length).toBeGreaterThan(0);
    expect(template.itemCategories.length).toBeGreaterThan(0);
    expect(template.damageTypes.length).toBeGreaterThan(0);
    expect(template.conditions.length).toBeGreaterThan(0);
    expect(template.stats.some((s) => s.id === template.initiativeStat)).toBe(true);
    expect(template.resources.some((r) => r.id === template.primaryHealthResource)).toBe(true);
    const statIds = template.stats.map((s) => s.id);
    expect(new Set(statIds).size).toBe(statIds.length);
    const resIds = template.resources.map((r) => r.id);
    expect(new Set(resIds).size).toBe(resIds.length);
  });

  it('wires the fantasy template to the existing SRD engine', () => {
    expect(FANTASY_TEMPLATE.engineBridge).toBe('srd');
    expect(FANTASY_TEMPLATE.stats.map((s) => s.id)).toEqual([
      'strength',
      'dexterity',
      'constitution',
      'intelligence',
      'wisdom',
      'charisma',
    ]);
    expect(FANTASY_TEMPLATE.conditions.map((c) => c.id)).toContain('unconscious');
  });

  it('gives sci-fi hacking/piloting and shields', () => {
    expect(SCIFI_TEMPLATE.stats.map((s) => s.id)).toEqual(
      expect.arrayContaining(['hacking', 'piloting', 'agility']),
    );
    expect(SCIFI_TEMPLATE.resources.map((r) => r.id)).toEqual(
      expect.arrayContaining(['hp', 'shields', 'credits', 'energy']),
    );
  });

  it('gives spy stealth/marksmanship plus heat and cover', () => {
    expect(SPY_TEMPLATE.stats.map((s) => s.id)).toEqual(
      expect.arrayContaining(['stealth', 'marksmanship', 'charm']),
    );
    expect(SPY_TEMPLATE.resources.map((r) => r.id)).toEqual(
      expect.arrayContaining(['hp', 'heat', 'cover', 'ammo', 'cash']),
    );
  });

  it('gives WWII morale, ammo, rations, and cover', () => {
    expect(WWII_TEMPLATE.stats.map((s) => s.id)).toEqual(
      expect.arrayContaining(['leadership', 'marksmanship', 'endurance']),
    );
    expect(WWII_TEMPLATE.resources.map((r) => r.id)).toEqual(
      expect.arrayContaining(['hp', 'morale', 'ammo', 'rations', 'cover']),
    );
  });

  it('returns a clone from getTemplate so callers cannot mutate the catalog', () => {
    const a = getTemplate('spy');
    a.name = 'mutated';
    expect(getTemplate('spy').name).toBe('Modern / Spy');
  });
});

describe('custom templates', () => {
  it('registers a valid custom template', () => {
    const custom = createCustomTemplate({
      id: 'noir',
      name: 'Noir',
      description: 'Rain-slick streets.',
      initiativeStat: 'wits',
      primaryHealthResource: 'hp',
      stats: [{ id: 'wits', name: 'Wits', min: 1, max: 10, default: 5 }],
      resources: [{ id: 'hp', name: 'HP', min: 0, default: 8, hasMax: true, defaultMax: 8 }],
      itemCategories: [{ id: 'gear', name: 'Gear' }],
      currencies: [{ id: 'cash', name: 'Cash' }],
      damageTypes: [{ id: 'blunt', name: 'Blunt' }],
      conditions: [{ id: 'dead', name: 'Dead' }],
    });
    registerTemplate(custom);
    expect(getTemplate('noir').name).toBe('Noir');
    expect(listTemplates().some((t) => t.id === 'noir')).toBe(true);
    unregisterTemplate('noir');
  });

  it('rejects a template with no stats, bad ranges, or a missing initiative stat', () => {
    expect(() =>
      createCustomTemplate({
        id: 'bad',
        name: 'Bad',
        description: '',
        initiativeStat: 'x',
        primaryHealthResource: 'hp',
        stats: [],
        resources: [{ id: 'hp', name: 'HP', min: 0, default: 1, hasMax: true, defaultMax: 1 }],
        itemCategories: [],
        currencies: [],
        damageTypes: [],
        conditions: [],
      }),
    ).toThrow(GameError);

    expect(() =>
      validateTemplateShape({
        ...SPY_TEMPLATE,
        id: 'bad2',
        builtIn: false,
        stats: [{ id: 'agility', name: 'A', min: 5, max: 3, default: 4 }],
      }),
    ).toThrow(/range/i);
  });
});
