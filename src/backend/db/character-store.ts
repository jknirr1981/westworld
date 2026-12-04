/**
 * Persistence for SRD character sheets and server-side ability roll sets.
 * Sheets hang off the existing actors table (1:1 by actor_id); HP lives in
 * actor_resources and gear in inventory, so the engine keeps one source of truth.
 */
import type { Db } from './client.js';
import { newId, nowIso } from './client.js';
import type { CharacterSheetState } from '../../characters/builder.js';
import type { AbilityRollSet } from '../../characters/builder.js';
import { GameError } from '../types.js';

export interface CharacterSheetRow {
  actorId: string;
  worldId: string;
  playerId: string | null;
  ruleset: string;
  genreId: string;
  classId: string;
  raceId: string;
  subraceId: string | null;
  backgroundId: string;
  archetypeName: string;
  level: number;
  state: CharacterSheetState;
  createdAt: string;
  updatedAt: string;
}

interface SheetDbRow {
  actor_id: string;
  world_id: string;
  player_id: string | null;
  ruleset: string;
  genre_id: string;
  class_id: string;
  race_id: string;
  subrace_id: string | null;
  background_id: string;
  archetype_name: string;
  level: number;
  state_json: string;
  created_at: string;
  updated_at: string;
}

function mapSheet(r: SheetDbRow): CharacterSheetRow {
  return {
    actorId: r.actor_id,
    worldId: r.world_id,
    playerId: r.player_id,
    ruleset: r.ruleset,
    genreId: r.genre_id,
    classId: r.class_id,
    raceId: r.race_id,
    subraceId: r.subrace_id,
    backgroundId: r.background_id,
    archetypeName: r.archetype_name,
    level: r.level,
    state: JSON.parse(r.state_json) as CharacterSheetState,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function insertSheet(
  db: Db,
  input: { actorId: string; worldId: string; playerId: string | null; state: CharacterSheetState; createdAt?: string; updatedAt?: string },
): CharacterSheetRow {
  const ts = nowIso();
  const s = input.state;
  db.prepare(
    `INSERT INTO character_sheets (actor_id, world_id, player_id, ruleset, genre_id, class_id, race_id, subrace_id, background_id, archetype_name, level, state_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    input.actorId,
    input.worldId,
    input.playerId,
    s.rules,
    s.genreId,
    s.classId,
    s.raceId,
    s.subraceId,
    s.backgroundId,
    s.archetypeName,
    s.level,
    JSON.stringify(s),
    input.createdAt ?? ts,
    input.updatedAt ?? ts,
  );
  return getSheet(db, input.actorId)!;
}

export function getSheet(db: Db, actorId: string): CharacterSheetRow | undefined {
  const row = db.prepare('SELECT * FROM character_sheets WHERE actor_id = ?').get(actorId) as SheetDbRow | undefined;
  return row ? mapSheet(row) : undefined;
}

export function requireSheet(db: Db, actorId: string): CharacterSheetRow {
  const row = getSheet(db, actorId);
  if (!row) throw new GameError('ENTITY_NOT_FOUND', `No character sheet for actor ${actorId}`, { actorId }, 404);
  return row;
}

export function updateSheetState(db: Db, actorId: string, state: CharacterSheetState): CharacterSheetRow {
  db.prepare(
    `UPDATE character_sheets SET level = ?, archetype_name = ?, state_json = ?, updated_at = ? WHERE actor_id = ?`,
  ).run(state.level, state.archetypeName, JSON.stringify(state), nowIso(), actorId);
  return requireSheet(db, actorId);
}

export function listSheetsForWorld(db: Db, worldId: string): CharacterSheetRow[] {
  return (
    db.prepare('SELECT * FROM character_sheets WHERE world_id = ? ORDER BY created_at').all(worldId) as SheetDbRow[]
  ).map(mapSheet);
}

export function deleteSheetsForWorld(db: Db, worldId: string): void {
  db.prepare('DELETE FROM character_sheets WHERE world_id = ?').run(worldId);
}

export function deleteSheet(db: Db, actorId: string): void {
  db.prepare('DELETE FROM character_sheets WHERE actor_id = ?').run(actorId);
}

// --- ability roll sets ---

export interface AbilityRollSetRecord extends AbilityRollSet {
  id: string;
  worldId: string;
  gameId: string | null;
  memberId: string | null;
  seed: number;
  usedByActorId: string | null;
  createdAt: string;
}

interface RollDbRow {
  id: string;
  world_id: string;
  game_id: string | null;
  member_id: string | null;
  seed: number;
  rolls_json: string;
  values_json: string;
  used_by_actor_id: string | null;
  created_at: string;
}

function mapRoll(r: RollDbRow): AbilityRollSetRecord {
  return {
    id: r.id,
    worldId: r.world_id,
    gameId: r.game_id,
    memberId: r.member_id,
    seed: r.seed,
    sets: JSON.parse(r.rolls_json),
    values: JSON.parse(r.values_json),
    usedByActorId: r.used_by_actor_id,
    createdAt: r.created_at,
  };
}

export function insertRollSet(
  db: Db,
  input: { worldId: string; gameId?: string | null; memberId?: string | null; seed: number; set: AbilityRollSet },
): AbilityRollSetRecord {
  const id = newId();
  db.prepare(
    `INSERT INTO ability_roll_sets (id, world_id, game_id, member_id, seed, rolls_json, values_json, used_by_actor_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
  ).run(
    id,
    input.worldId,
    input.gameId ?? null,
    input.memberId ?? null,
    input.seed,
    JSON.stringify(input.set.sets),
    JSON.stringify(input.set.values),
    nowIso(),
  );
  return getRollSet(db, id)!;
}

export function getRollSet(db: Db, id: string): AbilityRollSetRecord | undefined {
  const row = db.prepare('SELECT * FROM ability_roll_sets WHERE id = ?').get(id) as RollDbRow | undefined;
  return row ? mapRoll(row) : undefined;
}

export function markRollSetUsed(db: Db, id: string, actorId: string): void {
  db.prepare('UPDATE ability_roll_sets SET used_by_actor_id = ? WHERE id = ?').run(actorId, id);
}
