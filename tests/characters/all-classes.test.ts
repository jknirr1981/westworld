import { describe, expect, it } from 'vitest';
import * as C from '../../src/characters/index.js';
import { createSeededRng } from '../../src/dice/index.js';

const profile = C.genreProfileFor({ id: 'fantasy', stats: [], itemCategories: [], damageTypes: [], resources: [] } as never);
const opts = C.characterOptions(profile);
const ORDER = ['str', 'dex', 'con', 'int', 'wis', 'cha'] as const;

function arrayFor(primary: string[]) {
  const vals = [15, 14, 13, 12, 10, 8];
  const order = [...new Set([...primary, 'con', 'dex', 'wis', 'str', 'cha', 'int'])].filter((a) => (ORDER as readonly string[]).includes(a));
  return Object.fromEntries(order.map((a, i) => [a, vals[i]])) as Record<(typeof ORDER)[number], number>;
}

const EXPECTED_HP1: Record<string, number> = { barbarian: 12, fighter: 10, paladin: 10, ranger: 10, bard: 8, cleric: 8, druid: 8, monk: 8, rogue: 8, warlock: 8, sorcerer: 6, wizard: 6 };

describe('every SRD class', () => {
  it('has 12 classes with an SRD subclass and level 1–20 features', () => {
    expect(C.CLASSES).toHaveLength(12);
    for (const c of C.CLASSES) {
      expect(c.subclass.name).toBeTruthy();
      expect(c.features.some((f) => f.level === 1)).toBe(true);
      expect(c.features.some((f) => f.level === 20)).toBe(true);
    }
  });

  for (const cls of opts.classes) {
    it(`builds a level 1 human ${cls.name} and levels it to 20`, () => {
      const scores = arrayFor(cls.primaryAbilities as string[]);
      const sc = cls.spellcasting;
      const choices = C.characterChoicesSchema.parse({
        name: cls.name,
        raceId: 'human',
        classId: cls.id,
        backgroundId: 'custom',
        backgroundSkills: ['history', 'medicine'].filter((s) => !cls.skillChoices.from.slice(0, cls.skillChoices.count).includes(s as never)).length === 2 ? ['history', 'medicine'] : ['animal_handling', 'sleight_of_hand'],
        abilityMethod: 'standard_array',
        baseAbilities: scores,
        classSkills: cls.skillChoices.from.filter((s) => s !== 'history' && s !== 'medicine').slice(0, cls.skillChoices.count),
        fightingStyle: cls.fightingStyles[0],
        expertise: cls.expertiseAtLevel1 ? ['thieves_tools', cls.skillChoices.from.filter((s) => s !== 'history' && s !== 'medicine')[0]] : undefined,
        cantrips: sc ? sc.cantrips.slice(0, sc.cantripsAtLevel1).map((s) => s.id) : undefined,
        spells: sc && sc.startsAt === 1 ? sc.level1.slice(0, sc.spellsAtLevel1 ?? 1).map((s) => s.id) : undefined,
        draconicAncestry: cls.id === 'sorcerer' ? 'gold' : undefined,
      });
      const built = C.buildCharacter(choices, { profile });
      const inv = built.grants.map((g, i) => ({ id: `i${i}`, name: g.name, quantity: g.quantity, equipped: g.equip, properties: g.properties }));
      let sheet = C.computeSheet(built.state, inv, profile);
      const con = Math.floor(((scores.con ?? 10) + 1 - 10) / 2);
      expect(sheet.maxHp).toBe(EXPECTED_HP1[cls.id]! + con + (cls.id === 'sorcerer' ? 1 : 0));
      expect(sheet.armorClass).toBeGreaterThanOrEqual(10);
      expect(sheet.proficiencies.savingThrows).toEqual(cls.savingThrows);
      for (const a of cls.savingThrows) expect(sheet.abilities[a as 'str'].saveProficient).toBe(true);
      if (sc && sc.startsAt === 1) expect(sheet.spellcasting).not.toBeNull();

      let state = built.state;
      const rng = createSeededRng(99);
      while (state.level < 20) {
        const p = C.levelUpPreview(state)!;
        const profs = new Set(sheet.skills.filter((s) => s.proficient).map((s) => s.id));
        const input: Record<string, unknown> = { hpMethod: state.level % 2 ? 'roll' : 'average' };
        if (p.asi) {
          const target = ORDER.find((a) => sheet.abilities[a].score <= 18)!;
          input.asi = { [target]: 2 };
        }
        if (p.fightingStyle) input.fightingStyle = p.fightingStyle[0];
        if (p.bonusSkills) input.bonusSkills = opts.skills.map((s) => s.id).filter((s) => !profs.has(s as never)).slice(0, p.bonusSkills);
        if (p.expertise) input.expertise = sheet.skills.filter((s) => s.proficient && !s.expertise).slice(0, 2).map((s) => s.id);
        state = C.levelUp(state, C.levelUpSchema.parse(input), rng).state;
        sheet = C.computeSheet(state, inv, profile);
      }
      expect(sheet.identity.level).toBe(20);
      expect(sheet.proficiencyBonus).toBe(6);
      expect(sheet.maxHp).toBeGreaterThan(20);
      expect(sheet.identity.subclass).toBeTruthy();
      expect(sheet.spellcasting?.slots ?? {}).toEqual(C.spellSlotsFor(C.classById(cls.id)!, 20));
      if (cls.id === 'barbarian') expect(sheet.abilities.str.score).toBeGreaterThan(20);
      if (cls.id === 'monk') expect(sheet.speed).toBe(30 + 30);
    });
  }
});
