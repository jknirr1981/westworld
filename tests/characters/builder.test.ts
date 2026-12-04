import { describe, expect, it } from 'vitest';
import * as C from '../../src/characters/index.js';
import { createSeededRng } from '../../src/dice/index.js';
import { GameError } from '../../src/backend/types.js';

const tpl = (id: string) => ({ id, stats: [], itemCategories: [], damageTypes: [], resources: [] }) as never;
const fantasy = C.genreProfileFor(tpl('fantasy'));
const spy = C.genreProfileFor(tpl('spy'));

type Raw = Record<string, unknown>;
function build(raw: Raw, profile = fantasy, rolledValues?: number[]) {
  const choices = C.characterChoicesSchema.parse({ backgroundId: 'acolyte', abilityMethod: 'standard_array', ...raw });
  const r = C.buildCharacter(choices, { profile, rolledValues });
  const inv = r.grants.map((g, i) => ({ id: `i${i}`, name: g.name, quantity: g.quantity, equipped: g.equip, properties: g.properties }));
  return { ...r, inv, sheet: C.computeSheet(r.state, inv, profile) };
}
const SA = { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 };

describe('ability score generation', () => {
  it('rolls 4d6 drop lowest deterministically from a seed', () => {
    const a = C.rollAbilitySet(createSeededRng(42));
    const b = C.rollAbilitySet(createSeededRng(42));
    expect(a).toEqual(b);
    expect(a.values).toHaveLength(6);
    for (const set of a.sets) {
      expect(set.dice).toHaveLength(4);
      const sorted = [...set.dice].sort((x, y) => x - y);
      expect(set.total).toBe(sorted[1]! + sorted[2]! + sorted[3]!);
      expect(set.total).toBeGreaterThanOrEqual(3);
      expect(set.total).toBeLessThanOrEqual(18);
    }
  });

  it('validates standard array and 27-point buy', () => {
    expect(C.pointBuyTotal({ str: 15, dex: 15, con: 15, int: 8, wis: 8, cha: 8 })).toBe(27);
    expect(() => C.validateBaseAbilities('point_buy', { str: 15, dex: 15, con: 15, int: 10, wis: 8, cha: 8 })).toThrow(GameError);
    expect(() => C.validateBaseAbilities('point_buy', { str: 16, dex: 8, con: 8, int: 8, wis: 8, cha: 8 })).toThrow(GameError);
    expect(() => C.validateBaseAbilities('standard_array', { str: 15, dex: 15, con: 14, int: 8, wis: 12, cha: 10 })).toThrow(GameError);
    expect(() => C.validateBaseAbilities('standard_array', SA)).not.toThrow();
  });

  it('only accepts rolled scores that match the stored roll set', () => {
    const rolled = [16, 14, 13, 12, 10, 9];
    expect(() =>
      build({ name: 'R', raceId: 'human', classId: 'fighter', abilityMethod: 'roll', baseAbilities: { str: 16, dex: 14, con: 13, int: 12, wis: 10, cha: 9 }, classSkills: ['athletics', 'perception'], fightingStyle: 'defense' }, fantasy, rolled),
    ).not.toThrow();
    expect(() =>
      build({ name: 'R', raceId: 'human', classId: 'fighter', abilityMethod: 'roll', baseAbilities: { str: 18, dex: 14, con: 13, int: 12, wis: 10, cha: 9 }, classSkills: ['athletics', 'perception'], fightingStyle: 'defense' }, fantasy, rolled),
    ).toThrow(GameError);
  });
});

describe('racial bonuses', () => {
  it('applies hill dwarf, human, and half-elf bonuses', () => {
    const d = build({ name: 'D', raceId: 'dwarf', subraceId: 'hill_dwarf', classId: 'fighter', baseAbilities: SA, classSkills: ['athletics', 'perception'], fightingStyle: 'defense' });
    expect(d.sheet.abilities.con.score).toBe(16);
    expect(d.sheet.abilities.wis.score).toBe(13);
    // hill dwarf toughness: 10 + 3 + 1
    expect(d.sheet.maxHp).toBe(14);
    expect(d.sheet.speed).toBe(25);

    const h = build({ name: 'H', raceId: 'human', classId: 'fighter', baseAbilities: SA, classSkills: ['athletics', 'perception'], fightingStyle: 'defense' });
    expect(Object.values(h.sheet.abilities).map((a) => a.racial)).toEqual([1, 1, 1, 1, 1, 1]);

    const he = build({ name: 'E', raceId: 'half_elf', classId: 'bard', baseAbilities: { str: 8, dex: 14, con: 13, int: 12, wis: 10, cha: 15 }, racialAbilityChoices: ['dex', 'con'], racialSkillChoices: ['stealth', 'perception'], classSkills: ['persuasion', 'deception', 'history'], cantrips: ['vicious_mockery', 'light'], spells: ['healing_word', 'charm_person', 'sleep', 'thunderwave'] });
    expect(he.sheet.abilities.cha.score).toBe(17);
    expect(he.sheet.abilities.dex.score).toBe(15);
    expect(he.sheet.abilities.con.score).toBe(14);
    expect(he.sheet.skills.find((s) => s.id === 'stealth')!.proficient).toBe(true);
  });

  it('rejects illegal half-elf picks', () => {
    expect(() => build({ name: 'E', raceId: 'half_elf', classId: 'fighter', baseAbilities: SA, racialAbilityChoices: ['cha', 'con'], racialSkillChoices: ['stealth', 'insight'], classSkills: ['athletics', 'perception'], fightingStyle: 'defense' })).toThrow(GameError);
    expect(() => build({ name: 'E', raceId: 'half_elf', classId: 'fighter', baseAbilities: SA, racialAbilityChoices: ['str'], racialSkillChoices: ['stealth', 'insight'], classSkills: ['athletics', 'perception'], fightingStyle: 'defense' })).toThrow(GameError);
  });
});

describe('derived stats per class', () => {
  it('builds a level 1 dwarf fighter correctly', () => {
    const { sheet } = build({ name: 'Brakka', raceId: 'dwarf', subraceId: 'hill_dwarf', classId: 'fighter', baseAbilities: SA, classSkills: ['athletics', 'perception'], fightingStyle: 'defense' });
    expect(sheet.proficiencyBonus).toBe(2);
    expect(sheet.abilities.str.save).toBe(4);
    expect(sheet.abilities.con.save).toBe(5);
    expect(sheet.abilities.dex.save).toBe(1);
    expect(sheet.initiative).toBe(1);
    expect(sheet.passivePerception).toBe(13);
    // chain mail 16 + defense 1 (+ shield if the default option includes one)
    expect(sheet.armorClass).toBeGreaterThanOrEqual(17);
    expect(sheet.attacks.length).toBeGreaterThan(0);
    expect(sheet.attacks[0]!.toHit).toBe(4);
  });

  it('builds a wizard with spell DC, attack bonus and slots', () => {
    const { sheet } = build({ name: 'Q', raceId: 'human', classId: 'wizard', baseAbilities: { str: 8, dex: 13, con: 14, int: 15, wis: 12, cha: 10 }, classSkills: ['arcana', 'investigation'], cantrips: ['fire_bolt', 'mage_hand', 'light'], spells: ['magic_missile', 'shield', 'sleep', 'mage_armor'] });
    expect(sheet.abilities.int.score).toBe(16);
    expect(sheet.maxHp).toBe(6 + 2);
    expect(sheet.spellcasting!.saveDc).toBe(13);
    expect(sheet.spellcasting!.attackBonus).toBe(5);
    expect(sheet.spellcasting!.slots).toEqual({ 1: 2 });
    expect(sheet.armorClass).toBe(12);
    const fb = sheet.spellcasting!.cantrips.find((s) => s.id === 'fire_bolt')!;
    expect(fb.damage).toBe('1d10');
  });

  it('builds a rogue with expertise and sneak attack', () => {
    const { sheet } = build({ name: 'S', raceId: 'halfling', subraceId: 'lightfoot', classId: 'rogue', baseAbilities: { str: 8, dex: 15, con: 14, int: 12, wis: 13, cha: 10 }, classSkills: ['stealth', 'acrobatics', 'perception', 'investigation'], expertise: ['stealth', 'thieves_tools'] });
    expect(sheet.abilities.dex.score).toBe(17);
    expect(sheet.skills.find((s) => s.id === 'stealth')!.modifier).toBe(3 + 4);
    expect(sheet.attacks.some((a) => a.notes.some((n) => /Sneak Attack \+1d6/.test(n)))).toBe(true);
  });

  it('maps archetypes onto genres with the same mechanics', () => {
    const f = build({ name: 'A', raceId: 'human', classId: 'fighter', baseAbilities: SA, classSkills: ['athletics', 'perception'], fightingStyle: 'defense' }, spy);
    expect(f.sheet.identity.archetype).toBe('Operative');
    expect(f.sheet.identity.className).toBe('Fighter');
    expect(() => build({ name: 'A', raceId: 'elf', classId: 'fighter', baseAbilities: SA, classSkills: ['athletics', 'perception'], fightingStyle: 'defense' }, spy)).toThrow(GameError);
    const wwii = C.genreProfileFor(tpl('wwii'));
    expect(wwii.archetypes.ranger.name).toBe('Sniper');
    expect(C.genreProfileFor(tpl('scifi')).archetypes.wizard.name).toBe('Hacker');
    const custom = C.genreProfileFor(tpl('custom'), { fighter: 'Gunslinger' });
    expect(custom.archetypes.fighter.name).toBe('Gunslinger');
  });
});

describe('armor class', () => {
  it('handles unarmored defense for barbarian and monk', () => {
    const b = build({ name: 'B', raceId: 'half_orc', classId: 'barbarian', baseAbilities: { str: 15, dex: 14, con: 13, int: 8, wis: 12, cha: 10 }, classSkills: ['athletics', 'survival'] });
    // 10 + dex 2 + con 2 (13+1) = 14
    expect(b.sheet.armorClass).toBe(14);
    const m = build({ name: 'M', raceId: 'human', classId: 'monk', baseAbilities: { str: 8, dex: 15, con: 13, int: 10, wis: 14, cha: 12 }, classSkills: ['acrobatics', 'stealth'] });
    // 10 + dex 3 (16) + wis 2 (15)
    expect(m.sheet.armorClass).toBe(15);
  });

  it('adds a shield and caps dex for medium armor', () => {
    const base = build({ name: 'C', raceId: 'human', classId: 'cleric', baseAbilities: { str: 14, dex: 12, con: 13, int: 8, wis: 15, cha: 10 }, classSkills: ['medicine', 'history'], cantrips: ['sacred_flame', 'guidance', 'light'], spells: ['cure_wounds', 'bless'] });
    const hasShield = base.inv.some((i) => i.equipped && (i.properties as Raw).srdArmorId === 'shield');
    const hasScale = base.inv.some((i) => i.equipped && (i.properties as Raw).srdArmorId === 'scale_mail');
    if (hasScale) expect(base.sheet.armorClass).toBe(14 + 1 + (hasShield ? 2 : 0));
    const noShield = base.inv.map((i) => ((i.properties as Raw).srdArmorId === 'shield' ? { ...i, equipped: false } : i));
    const s2 = C.computeSheet(base.state, noShield, fantasy);
    expect(base.sheet.armorClass - s2.armorClass).toBe(hasShield ? 2 : 0);
  });
});

describe('spell slots', () => {
  it('follows the full, half, and pact caster tables', () => {
    expect(C.spellSlotsFor(C.classById('wizard')!, 1)).toEqual({ 1: 2 });
    expect(C.spellSlotsFor(C.classById('wizard')!, 5)).toEqual({ 1: 4, 2: 3, 3: 2 });
    expect(C.spellSlotsFor(C.classById('wizard')!, 20)).toEqual({ 1: 4, 2: 3, 3: 3, 4: 3, 5: 3, 6: 2, 7: 2, 8: 1, 9: 1 });
    expect(C.spellSlotsFor(C.classById('paladin')!, 1)).toEqual({});
    expect(C.spellSlotsFor(C.classById('paladin')!, 2)).toEqual({ 1: 2 });
    expect(C.spellSlotsFor(C.classById('ranger')!, 5)).toEqual({ 1: 4, 2: 2 });
    expect(C.spellSlotsFor(C.classById('warlock')!, 1)).toEqual({ 1: 1 });
    expect(C.spellSlotsFor(C.classById('warlock')!, 5)).toEqual({ 3: 2 });
    expect(C.spellSlotsFor(C.classById('warlock')!, 11)).toEqual({ 5: 3 });
    expect(C.spellSlotsFor(C.classById('fighter')!, 10)).toEqual({});
  });
});

describe('level up', () => {
  const fighter = () => build({ name: 'F', raceId: 'human', classId: 'fighter', baseAbilities: SA, classSkills: ['athletics', 'perception'], fightingStyle: 'defense' });

  it('adds average or rolled HP and enforces ASI levels', () => {
    let { state } = fighter();
    const avg = C.levelUp(state, C.levelUpSchema.parse({ hpMethod: 'average' }), createSeededRng(1));
    // d10 average 6 + con mod 2 (15)
    expect(avg.hp.value).toBe(6);
    expect(avg.hp.gained).toBe(8);
    expect(avg.state.level).toBe(2);
    const rolled = C.levelUp(state, C.levelUpSchema.parse({ hpMethod: 'roll' }), createSeededRng(7));
    expect(rolled.hp.gained).toBeGreaterThanOrEqual(1 + 2);
    expect(rolled.hp.gained).toBeLessThanOrEqual(10 + 2);
    expect(rolled.hp.roll).toBe(rolled.hp.value);
    expect(() => C.levelUp(state, C.levelUpSchema.parse({ asi: { str: 2 } }), createSeededRng(1))).toThrow(GameError);

    state = avg.state;
    state = C.levelUp(state, C.levelUpSchema.parse({}), createSeededRng(1)).state;
    expect(state.level).toBe(3);
    expect(() => C.levelUp(state, C.levelUpSchema.parse({}), createSeededRng(1))).toThrow(GameError); // level 4 needs ASI
    expect(() => C.levelUp(state, C.levelUpSchema.parse({ asi: { str: 1 } }), createSeededRng(1))).toThrow(GameError);
    const l4 = C.levelUp(state, C.levelUpSchema.parse({ asi: { str: 2 } }), createSeededRng(1));
    const sheet = C.computeSheet(l4.state, fighter().inv, fantasy);
    expect(sheet.abilities.str.score).toBe(18);
    expect(sheet.identity.subclass).toMatch(/champion/i);
  });

  it('raises proficiency at level 5 and grants extra attack', () => {
    let { state } = fighter();
    for (let lvl = 2; lvl <= 5; lvl++) {
      state = C.levelUp(state, C.levelUpSchema.parse(lvl === 4 ? { asi: { con: 2 } } : {}), createSeededRng(lvl)).state;
    }
    const sheet = C.computeSheet(state, fighter().inv, fantasy);
    expect(sheet.proficiencyBonus).toBe(3);
    expect(sheet.attacksPerAction).toBe(2);
  });
});

describe('validation rejections', () => {
  it('rejects bad class skills, spells, equipment, and unknown classes', () => {
    const base = { name: 'X', raceId: 'human', classId: 'fighter', baseAbilities: SA, fightingStyle: 'defense' };
    expect(() => build({ ...base, classSkills: ['athletics'] })).toThrow(GameError);
    expect(() => build({ ...base, classSkills: ['athletics', 'arcana'] })).toThrow(GameError);
    expect(() => build({ ...base, classSkills: ['athletics', 'perception'], fightingStyle: undefined })).toThrow(GameError);
    expect(() => build({ ...base, classSkills: ['athletics', 'perception'], equipment: { nope: 'x' } })).toThrow(GameError);
    expect(() => build({ ...base, classId: 'necromancer', classSkills: [] })).toThrow();
    expect(() =>
      build({ name: 'W', raceId: 'human', classId: 'wizard', baseAbilities: SA, classSkills: ['arcana', 'history'], cantrips: ['fire_bolt', 'light', 'mage_hand'], spells: ['magic_missile', 'shield', 'sleep', 'misty_step'] }),
    ).toThrow(GameError);
    expect(() =>
      build({ name: 'W', raceId: 'human', classId: 'wizard', baseAbilities: SA, classSkills: ['arcana', 'history'], cantrips: ['fire_bolt', 'light', 'sacred_flame'], spells: ['magic_missile', 'shield', 'sleep', 'mage_armor'] }),
    ).toThrow(GameError);
  });

  it('ships the SRD attribution', () => {
    expect(C.SRD_ATTRIBUTION).toMatch(/Creative Commons Attribution 4\.0/);
    expect(C.SRD_ATTRIBUTION).toMatch(/System Reference Document 5\.1/);
  });
});

describe('roll planning', () => {
  it('plans skill, save, attack and damage rolls from sheet values', () => {
    const { sheet } = build({ name: 'F', raceId: 'human', classId: 'fighter', baseAbilities: SA, classSkills: ['athletics', 'perception'], fightingStyle: 'defense' });
    const skill = C.planRoll(sheet, C.rollRequestSchema.parse({ kind: 'skill', key: 'athletics', mode: 'advantage' }));
    expect(skill.d20!.modifier).toBe(sheet.skills.find((s) => s.id === 'athletics')!.modifier);
    expect(skill.d20!.mode).toBe('advantage');
    const save = C.planRoll(sheet, C.rollRequestSchema.parse({ kind: 'save', key: 'con' }));
    expect(save.d20!.modifier).toBe(sheet.abilities.con.save);
    const atk = sheet.attacks[0]!;
    expect(C.planRoll(sheet, C.rollRequestSchema.parse({ kind: 'attack', key: atk.id })).d20!.modifier).toBe(atk.toHit);
    const dmg = C.planRoll(sheet, C.rollRequestSchema.parse({ kind: 'damage', key: atk.id, crit: true }));
    expect(dmg.dice!.notation).toMatch(/^2d/);
  });
});
