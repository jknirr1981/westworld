import { afterEach, describe, expect, it } from 'vitest';
import { GameService } from '../../src/backend/service.js';
import { PlayService } from '../../src/backend/play/play-service.js';
import { createApp } from '../../src/backend/api/app.js';
import { clearCustomTemplates } from '../../src/backend/templates/index.js';
import { GameError } from '../../src/backend/types.js';

afterEach(() => clearCustomTemplates());

const FIGHTER = {
  name: 'Brakka',
  raceId: 'dwarf',
  subraceId: 'hill_dwarf',
  classId: 'fighter',
  backgroundId: 'acolyte',
  abilityMethod: 'standard_array',
  baseAbilities: { str: 15, dex: 13, con: 14, int: 8, wis: 12, cha: 10 },
  classSkills: ['athletics', 'perception'],
  fightingStyle: 'defense',
};

async function table(templateId = 'fantasy', seed = 11) {
  const games = new GameService();
  const play = new PlayService(games);
  const created = await play.createGame({ templateId, concept: 'A goblin ambush on the old forest road.', hostName: 'Jay', seed });
  return { games, play, created, gameId: created.game.id, token: created.token };
}

describe('sheet characters in a play game', () => {
  it('creates a dwarf fighter with sheet-derived HP, AC, items and engine stats', async () => {
    const { games, play, gameId, token } = await table();
    const out = play.createSheetCharacter(gameId, token, FIGHTER);
    const actor = games.getActor(out.character.id);
    expect(out.sheet.maxHp).toBe(14);
    expect(actor.resources.hp!.current).toBe(14);
    expect(actor.resources.hp!.max).toBe(14);
    expect(actor.extras.armorClass).toBe(out.sheet.armorClass);
    expect(actor.extras.proficiencyBonus).toBe(2);
    const inv = games.getInventory(actor.id);
    expect(inv.some((i) => i.equipped)).toBe(true);
    expect(out.state.you.sheet!.identity.name).toBe('Brakka');
    expect(out.state.sheets[actor.id]!.armorClass).toBe(out.sheet.armorClass);
    expect(() => play.createSheetCharacter(gameId, token, FIGHTER)).toThrow(/already/i);
    games.close();
  });

  it('rejects illegal choices with a validation error', async () => {
    const { games, play, gameId, token } = await table();
    expect(() => play.createSheetCharacter(gameId, token, { ...FIGHTER, classSkills: ['arcana', 'athletics'] })).toThrow(GameError);
    expect(() => play.createSheetCharacter(gameId, token, { ...FIGHTER, baseAbilities: { ...FIGHTER.baseAbilities, str: 18 } })).toThrow(GameError);
    games.close();
  });

  it('uses a server-side ability roll set exactly once', async () => {
    const { games, play, gameId, token } = await table();
    const { rollSet } = play.rollAbilityScores(gameId, token);
    expect(rollSet.values).toHaveLength(6);
    const v = [...rollSet.values].sort((a, b) => b - a);
    const base = { str: v[0], con: v[1], dex: v[2], wis: v[3], cha: v[4], int: v[5] };
    expect(() => play.createSheetCharacter(gameId, token, { ...FIGHTER, abilityMethod: 'roll', baseAbilities: base })).toThrow(/roll/i);
    const out = play.createSheetCharacter(gameId, token, { ...FIGHTER, abilityMethod: 'roll', rollSetId: rollSet.id, baseAbilities: base });
    expect(out.sheet.abilities.str.base).toBe(v[0]);
    const rolls = games.getEventLog(games.getWorld(out.character.worldId).id).filter((e) => e.type === 'ability_scores_rolled');
    expect(rolls).toHaveLength(1);
    games.close();
  });

  it('levels up with the session RNG and records a level_up event', async () => {
    const { games, play, gameId, token } = await table();
    const out = play.createSheetCharacter(gameId, token, FIGHTER);
    const lu = play.levelUpCharacter(gameId, token, out.character.id, { hpMethod: 'average' });
    expect(lu.sheet.identity.level).toBe(2);
    // d10 avg 6 + con 3 + hill dwarf 1
    expect(lu.sheet.maxHp).toBe(14 + 10);
    expect(games.getActor(out.character.id).resources.hp!.max).toBe(24);
    const r = play.levelUpCharacter(gameId, token, out.character.id, { hpMethod: 'roll' });
    expect(r.sheet.identity.level).toBe(3);
    expect(r.sheet.identity.subclass).toMatch(/champion/i);
    expect(() => play.levelUpCharacter(gameId, token, out.character.id, {})).toThrow(/ability score/i);
    games.close();
  });

  it('only lets the owner or host roll and level a character', async () => {
    const { games, play, gameId, token, created } = await table();
    const joined = play.joinGame(created.inviteCode, 'Nyx');
    const out = play.createSheetCharacter(gameId, joined.token, { ...FIGHTER, name: 'Nyx' });
    expect(() => play.sheetRoll(gameId, token, out.character.id, { kind: 'skill', key: 'athletics' })).not.toThrow(); // host
    const third = play.joinGame(created.inviteCode, 'Rook');
    expect(() => play.sheetRoll(gameId, third.token, out.character.id, { kind: 'skill', key: 'athletics' })).toThrow(/owns/i);
    expect(play.getCharacterSheet(gameId, third.token, out.character.id).sheet.identity.name).toBe('Nyx');
    games.close();
  });
});

describe('sheet roll endpoints', () => {
  it('rolls skills, saves, attacks and damage over HTTP, logs them and broadcasts over SSE', async () => {
    const { games, play, gameId, token } = await table();
    const app = await createApp({ service: games, play });
    const h = { 'x-player-token': token };
    const opts = await app.inject({ method: 'GET', url: `/api/play/games/${gameId}/character-options`, headers: h });
    expect(opts.statusCode).toBe(200);
    expect(opts.json().classes).toHaveLength(12);
    expect(opts.json().license.name).toMatch(/CC-BY-4.0|Creative Commons/);

    const made = await app.inject({ method: 'POST', url: `/api/play/games/${gameId}/characters`, headers: h, payload: FIGHTER });
    expect(made.statusCode).toBe(201);
    const actorId = made.json().character.id as string;
    const sheet = made.json().sheet;

    const events: string[] = [];
    const off = play.hub.subscribe(gameId, (ev) => events.push(ev.type));

    const skill = await app.inject({ method: 'POST', url: `/api/play/games/${gameId}/characters/${actorId}/roll`, headers: h, payload: { kind: 'skill', key: 'athletics', mode: 'advantage', dc: 12 } });
    expect(skill.statusCode).toBe(200);
    const sp = skill.json().roll.payload;
    expect(sp.modifier).toBe(sheet.skills.find((s: { id: string }) => s.id === 'athletics').modifier);
    expect(sp.mode).toBe('advantage');
    expect(sp.rolls).toHaveLength(2);
    expect(typeof sp.success).toBe('boolean');

    const save = await app.inject({ method: 'POST', url: `/api/play/games/${gameId}/characters/${actorId}/roll`, headers: h, payload: { kind: 'save', key: 'con', mode: 'disadvantage' } });
    expect(save.json().roll.payload.modifier).toBe(sheet.abilities.con.save);

    const atkId = sheet.attacks[0].id;
    const atk = await app.inject({ method: 'POST', url: `/api/play/games/${gameId}/characters/${actorId}/roll`, headers: h, payload: { kind: 'attack', key: atkId } });
    expect(atk.json().roll.payload.modifier).toBe(sheet.attacks[0].toHit);
    const dmg = await app.inject({ method: 'POST', url: `/api/play/games/${gameId}/characters/${actorId}/roll`, headers: h, payload: { kind: 'damage', key: atkId, crit: true } });
    expect(dmg.json().roll.payload.total).toBeGreaterThanOrEqual(0);

    const bad = await app.inject({ method: 'POST', url: `/api/play/games/${gameId}/characters/${actorId}/roll`, headers: h, payload: { kind: 'skill', key: 'basket_weaving' } });
    expect(bad.statusCode).toBe(400);

    off();
    expect(events.filter((e) => e === 'roll').length).toBe(4);
    expect(events).toContain('state');
    const st = play.getPlayState(gameId, token);
    expect(st.rolls.some((r: { summary: string }) => /Athletics/.test(r.summary))).toBe(true);

    const sh = await app.inject({ method: 'GET', url: `/api/play/games/${gameId}/characters/${actorId}/sheet`, headers: h });
    expect(sh.json().sheet.identity.archetype).toBe('Fighter');
    const lu = await app.inject({ method: 'POST', url: `/api/play/games/${gameId}/characters/${actorId}/level-up`, headers: h, payload: { hpMethod: 'average' } });
    expect(lu.json().sheet.identity.level).toBe(2);

    const bs = await app.inject({ method: 'POST', url: `/api/play/games/${gameId}/backstory`, headers: h, payload: { name: 'Brakka', classId: 'fighter', raceId: 'dwarf' } });
    expect(bs.statusCode).toBe(200);
    expect(bs.json().backstory).toMatch(/Brakka/);
    await app.close();
    games.close();
  });

  it('exposes generic SRD routes', async () => {
    const { games, play, created } = await table('spy');
    const adminKey = 'test-admin-secret';
    const ah = { 'x-admin-key': adminKey };
    const app = await createApp({ service: games, play, adminApiKey: adminKey });
    const attr = await app.inject({ method: 'GET', url: '/api/srd/attribution' });
    expect(attr.json().license.attribution).toMatch(/Wizards of the Coast/);
    const opts = await app.inject({ method: 'GET', url: '/api/characters/options?templateId=wwii' });
    const names = opts.json().classes.map((c: { archetype: string }) => c.archetype);
    expect(names).toEqual(expect.arrayContaining(['Infantry', 'Medic', 'Sniper', 'Officer']));
    const rolled = await app.inject({ method: 'POST', url: `/api/worlds/${created.game.worldId}/ability-rolls`, headers: ah, payload: { seed: 5 } });
    expect(rolled.statusCode).toBe(201);
    const again = await app.inject({ method: 'POST', url: `/api/worlds/${created.game.worldId}/ability-rolls`, headers: ah, payload: { seed: 5 } });
    expect(again.json().rollSet.values).toEqual(rolled.json().rollSet.values);
    const made = await app.inject({
      method: 'POST',
      url: `/api/worlds/${created.game.worldId}/sheet-characters`,
      headers: ah,
      payload: { ...FIGHTER, raceId: 'human', subraceId: undefined, sessionId: created.game.sessionId },
    });
    expect(made.statusCode).toBe(201);
    expect(made.json().sheet.identity.archetype).toBe('Operative');
    const id = made.json().character.id;
    const roll = await app.inject({ method: 'POST', url: `/api/sessions/${created.game.sessionId}/characters/${id}/roll`, headers: ah, payload: { kind: 'initiative' } });
    expect(roll.statusCode).toBe(200);
    const sh = await app.inject({ method: 'GET', url: `/api/characters/${id}/sheet`, headers: ah });
    expect(sh.statusCode).toBe(200);
    await app.close();
    games.close();
  });
});

describe('engine integration', () => {
  it('runs a narrated turn with a sheet character and shows the sheet to the narrator', async () => {
    const { games, play, gameId, token } = await table();
    const out = play.createSheetCharacter(gameId, token, FIGHTER);
    await play.startGame(gameId, token);
    await play.submitIntent(gameId, token, 'I climb the wagon and look for the goblin archers.');
    const st = play.getPlayState(gameId, token);
    expect(st.story.length).toBeGreaterThan(1);
    const game = games.db.prepare('SELECT * FROM games WHERE id = ?').get(gameId) as Record<string, unknown>;
    const compact = JSON.stringify((play as unknown as { compactStateJson(g: unknown, o: boolean, r: number): unknown }).compactStateJson(
      { id: game.id, worldId: game.world_id, sessionId: game.session_id, contentRating: game.content_rating, turnRound: game.turn_round, campaignSummary: game.campaign_summary ?? '' },
      false,
      0,
    ));
    expect(compact).toContain('"attackId"');
    expect(compact).toContain('"archetype":"Fighter"');
    expect(games.getActor(out.character.id).extras.characterLevel).toBe(1);
    games.close();
  });

  it('resolves a sheet attack against an NPC and a skill check via proposeActions', async () => {
    const { games, play, gameId, token, created } = await table();
    const out = play.createSheetCharacter(gameId, token, FIGHTER);
    const sessionId = created.game.sessionId;
    let version = games.getSession(sessionId).version;
    const spawned = games.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [{ type: 'spawn_npc', npc: { name: 'Goblin', resources: { hp: { current: 7, max: 7 } } } }],
    });
    const goblinId = (spawned.applied[0]!.payload as { actorId: string }).actorId;
    version = spawned.version;
    const attackId = out.sheet.attacks[0]!.id;
    const res = games.proposeActions(sessionId, {
      expectedVersion: version,
      actions: [
        { type: 'attack', actorId: out.character.id, targetId: goblinId, attackId },
        { type: 'check', actorId: out.character.id, skillId: 'perception', dc: 10 },
      ],
    });
    const atk = res.applied[0]!;
    expect(atk.summary).toMatch(/vs AC 10/);
    const p = atk.payload as { hit: boolean; damage?: { amount: number }; toHit: number };
    expect(p.toHit).toBe(out.sheet.attacks[0]!.toHit);
    const gob = games.getActor(goblinId);
    if (p.hit) expect(gob.resources.hp!.current).toBe(Math.max(0, 7 - (p.damage?.amount ?? 0)));
    else expect(gob.resources.hp!.current).toBe(7);
    const chk = res.applied[1]!.payload as { modifier: number };
    expect(chk.modifier).toBe(out.sheet.skills.find((s) => s.id === 'perception')!.modifier);
    games.close();
  });

  it('captures sheets in save points and restores them', async () => {
    const { games, play, gameId, token } = await table();
    const out = play.createSheetCharacter(gameId, token, FIGHTER);
    const saved = play.createSave(gameId, token, 'Before level up');
    play.levelUpCharacter(gameId, token, out.character.id, { hpMethod: 'average' });
    expect(play.getCharacterSheet(gameId, token, out.character.id).sheet.identity.level).toBe(2);
    play.restoreSave(gameId, token, saved.save.id);
    const after = play.getCharacterSheet(gameId, token, out.character.id).sheet;
    expect(after.identity.level).toBe(1);
    expect(after.maxHp).toBe(14);
    games.close();
  });

  it('removes sheets of characters created after the save when restoring', async () => {
    const { games, play, gameId, token } = await table();
    const saved = play.createSave(gameId, token, 'Empty table');
    const out = play.createSheetCharacter(gameId, token, FIGHTER);
    expect(() => play.restoreSave(gameId, token, saved.save.id)).not.toThrow();
    expect(() => play.getCharacterSheet(gameId, token, out.character.id)).toThrow();
    games.close();
  });
});
