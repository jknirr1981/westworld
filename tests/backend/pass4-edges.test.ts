import fs from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/backend/api/app.js';
import { GameService } from '../../src/backend/service.js';
import { clearCustomTemplates, FANTASY_TEMPLATE } from '../../src/backend/templates/index.js';
import {
  applyDamage,
  applyHealing,
  createCreature,
  hasCondition,
  markDead,
  setTemporaryHp,
} from '../../src/creatures/creature.js';
import { attack as combatAttack, createEncounter, startEncounter } from '../../src/combat/combat.js';
import * as C from '../../src/characters/index.js';

afterEach(() => {
  clearCustomTemplates();
});

describe('Pass-4 edge cases', () => {
  it('temp HP at 0 HP: absorbs first, no failure if fully absorbed, never revives, rejects bad values', () => {
    const dying = () => ({
      ...createCreature({ id: 'd', name: 'Dying', maxHp: 10, currentHp: 0, conditions: ['unconscious'] }),
    });

    // Fully absorbed by temp HP -> no death-save failure
    let c = setTemporaryHp(dying(), 5);
    expect(c.hitPoints.temporary).toBe(5);
    c = applyDamage(c, 3);
    expect(c.hitPoints.temporary).toBe(2);
    expect(c.hitPoints.current).toBe(0);
    expect(c.deathSaveFailures).toBe(0);
    expect(hasCondition(c, 'unconscious')).toBe(true);

    // Partially absorbed -> remaining damage causes 1 failure
    c = applyDamage(c, 4);
    expect(c.hitPoints.temporary).toBe(0);
    expect(c.deathSaveFailures).toBe(1);

    // Massive damage judged on leftover after temp HP
    let m = setTemporaryHp(dying(), 5);
    m = applyDamage(m, 12); // leftover 7 < max 10 -> failure, not dead
    expect(m.isDead).toBe(false);
    expect(m.deathSaveFailures).toBe(1);
    let m2 = setTemporaryHp(dying(), 2);
    m2 = applyDamage(m2, 12); // leftover 10 >= max 10 -> dead
    expect(m2.isDead).toBe(true);

    // Temp HP never restores consciousness / heals
    const t = setTemporaryHp(dying(), 4);
    expect(t.hitPoints.current).toBe(0);
    expect(hasCondition(t, 'unconscious')).toBe(true);

    // Dead creatures cannot gain temp HP; invalid values rejected; higher value kept
    const dead = setTemporaryHp(markDead(createCreature({ id: 'x', name: 'X', maxHp: 5 })), 6);
    expect(dead.hitPoints.temporary).toBe(0);
    expect(() => setTemporaryHp(dying(), -1)).toThrow();
    expect(() => setTemporaryHp(dying(), 1.5)).toThrow();
    expect(() => setTemporaryHp(dying(), Number.NaN)).toThrow();
    expect(setTemporaryHp(setTemporaryHp(dying(), 7), 3).hitPoints.temporary).toBe(7);
    expect(applyHealing(dying(), 0).hitPoints.current).toBe(0);
  });

  it('combat attack on a target at 0 HP respects temp HP and crit double failure', () => {
    const brute = createCreature({
      id: 'brute',
      name: 'Brute',
      maxHp: 30,
      abilities: { strength: 20, dexterity: 10, constitution: 14, intelligence: 8, wisdom: 10, charisma: 8 },
      weapons: [{ name: 'Club', ability: 'strength', proficient: true, damageDice: '1d4', damageType: 'bludgeoning' }],
    });
    const dying = createCreature({
      id: 'dying',
      name: 'Dying',
      maxHp: 10,
      currentHp: 0,
      armorClass: 5,
      conditions: ['unconscious', 'incapacitated', 'prone'],
    });
    dying.hitPoints.temporary = 50;
    const enc = startEncounter(createEncounter('e', [brute, dying]), () => 0.5);
    // fixed rng 0.5 -> d20 = 11 (hit, not nat 20) but melee vs unconscious = auto crit; damage 1d4*2 + 5
    const res = combatAttack(enc, 'brute', 'dying', 0, () => 0.5);
    expect(res.hit).toBe(true);
    const after = res.encounter.creatures['dying']!;
    expect(after.deathSaveFailures).toBe(0);
    expect(after.isDead).toBe(false);
    expect(after.hitPoints.temporary).toBeLessThan(50);
  });

  it('rejects add_item into a non-container and keeps HP/life-state consistent after set_resource', async () => {
    const service = new GameService();
    const w = service.createWorld({ name: 'Edge', concept: 'Edge', templateId: 'fantasy', seed: 3 });
    const hero = service.createActor({ worldId: w.world.id, kind: 'pc', name: 'Hero' });
    const sid = w.session.id;
    let v = w.session.version;
    const act = (actions: unknown[]) => {
      const r = service.proposeActions(sid, { expectedVersion: v, actions: actions as never });
      if (r.ok) v = r.version;
      return r;
    };

    const sword = act([{ type: 'add_item', actorId: hero.id, item: { name: 'Plain sword', categoryId: 'weapon' }, quantity: 1 }]);
    expect(sword.ok).toBe(true);
    const swordId = (sword as { applied: Array<{ payload?: { instanceId?: string } }> }).applied[0]!.payload!.instanceId!;
    const bad = act([{ type: 'add_item', actorId: hero.id, item: { name: 'Gem', categoryId: 'adventuring_gear' }, quantity: 1, containerId: swordId }]);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe('INVALID_CONTAINER');

    const bag = act([{ type: 'add_item', actorId: hero.id, item: { name: 'Backpack', categoryId: 'container', properties: { isContainer: true } }, quantity: 1 }]);
    expect(bag.ok).toBe(true);
    const bagId = (bag as { applied: Array<{ payload?: { instanceId?: string } }> }).applied[0]!.payload!.instanceId!;
    const good = act([{ type: 'add_item', actorId: hero.id, item: { name: 'Gem', categoryId: 'adventuring_gear' }, quantity: 1, containerId: bagId }]);
    expect(good.ok).toBe(true);

    const conds = () => service.getActor(hero.id).conditions.map((c) => c.conditionId);
    // Drop to 0 -> unconscious
    expect(act([{ type: 'set_resource', actorId: hero.id, resourceId: 'hp', current: 0 }]).ok).toBe(true);
    expect(conds()).toContain('unconscious');
    expect(service.getActor(hero.id).extras.isStable).toBe(false);

    // Kill, then raise HP -> revived, no zombie state
    expect(act([{ type: 'kill', actorId: hero.id }]).ok).toBe(true);
    expect(service.getActor(hero.id).extras.isDead).toBe(true);
    expect(act([{ type: 'set_resource', actorId: hero.id, resourceId: 'hp', current: 5 }]).ok).toBe(true);
    const a = service.getActor(hero.id);
    expect(a.extras.isDead).toBe(false);
    expect(a.conditions.map((c) => c.conditionId)).not.toContain('unconscious');
    expect(a.conditions.map((c) => c.conditionId)).not.toContain('dead');

    // Non-health resources are untouched by the sync
    expect(act([{ type: 'set_resource', actorId: hero.id, resourceId: 'temporary_hp', current: 3 }]).ok).toBe(true);
    service.close();
  });

  it('rejects a High Elf wizard picking the same cantrip twice (racial + class) and disables it in the UI', () => {
    const profile = C.genreProfileFor({ id: 'fantasy', stats: [], itemCategories: [], damageTypes: [], resources: [] } as never);
    const base = {
      name: 'Ael',
      raceId: 'elf',
      subraceId: 'high_elf',
      classId: 'wizard',
      backgroundId: 'acolyte',
      abilityMethod: 'standard_array',
      baseAbilities: { str: 8, dex: 13, con: 14, int: 15, wis: 12, cha: 10 },
      classSkills: ['arcana', 'investigation'],
      spells: ['magic_missile', 'shield', 'sleep', 'mage_armor'],
    };
    const dup = C.characterChoicesSchema.parse({ ...base, racialCantrip: 'fire_bolt', cantrips: ['fire_bolt', 'mage_hand', 'light'] });
    expect(() => C.buildCharacter(dup, { profile })).toThrow(/High Elf bonus cantrip/);
    const ok = C.characterChoicesSchema.parse({ ...base, racialCantrip: 'fire_bolt', cantrips: ['ray_of_frost', 'mage_hand', 'light'] });
    expect(() => C.buildCharacter(ok, { profile })).not.toThrow();

    const js = fs.readFileSync(path.resolve(process.cwd(), 'public/characters.js'), 'utf8');
    expect(js).toContain("c.cantrips.includes(x.id) ? 'disabled' : ''");
    expect(js).toContain("s.id === c.racialCantrip ||");
  });

  it('returns 409 DUPLICATE_TEMPLATE for duplicate custom templates instead of 500', async () => {
    const service = new GameService();
    const app = await createApp({ service, adminApiKey: 'k' });
    const body = { ...FANTASY_TEMPLATE, id: 'mygenre', name: 'My Genre', builtIn: undefined };
    const headers = { 'x-admin-key': 'k' };
    const first = await app.inject({ method: 'POST', url: '/api/templates', headers, payload: body });
    expect(first.statusCode).toBe(201);
    const second = await app.inject({ method: 'POST', url: '/api/templates', headers, payload: body });
    expect(second.statusCode).toBe(409);
    expect((second.json() as { error: { code: string } }).error.code).toBe('DUPLICATE_TEMPLATE');
    const builtin = await app.inject({ method: 'POST', url: '/api/templates', headers, payload: { ...body, id: 'fantasy' } });
    expect(builtin.statusCode).toBe(409);
    await app.close();
    service.close();
  });

  it('level-up UI blocks incomplete required picks and double submits', () => {
    const js = fs.readFileSync(path.resolve(process.cwd(), 'public/characters.js'), 'utf8');
    expect(js).toContain('function levelUpProblem()');
    expect(js).toContain('if (state.busy || levelUpProblem()) return;');
    expect(js).toContain("state.busy || levelUpProblem() ? 'disabled' : ''");
    expect(js).toContain('lu.expertise.length !== 2');
  });
});
