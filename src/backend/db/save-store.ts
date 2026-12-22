import type {
  EncounterRecord,
  InventoryInstance,
  SaveKind,
  SavePointDetail,
  SavePointRecord,
  SaveSnapshot,
} from '../types.js';
import { GameError } from '../types.js';
import type { Db } from './client.js';
import { newId, nowIso } from './client.js';
import * as store from './store.js';
import * as sheetStore from './character-store.js';
import type { CharacterSheetState } from '../../characters/builder.js';
import * as play from './play-store.js';

export const AUTO_SAVE_LIMIT = 5;

export function formatSaveClock(date = new Date()): string {
  return date.toLocaleString('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function defaultSaveName(kind: SaveKind, turnRound?: number): string {
  if (kind === 'auto' && turnRound === 0) return 'Autosave - opening';
  if (kind === 'auto' && turnRound != null) return `Autosave - turn ${turnRound}`;
  return `Autosave - ${formatSaveClock()}`;
}

type SaveRow = {
  id: string;
  session_id: string;
  game_id: string | null;
  name: string;
  kind: SaveKind;
  created_at: string;
  created_by: string | null;
  created_by_member_id: string | null;
  session_version: number;
  snapshot_json: string;
};

function mapSave(row: Omit<SaveRow, 'snapshot_json'>): SavePointRecord {
  return {
    id: row.id,
    sessionId: row.session_id,
    gameId: row.game_id,
    name: row.name,
    kind: row.kind,
    createdAt: row.created_at,
    createdBy: row.created_by,
    createdByMemberId: row.created_by_member_id,
    sessionVersion: row.session_version,
  };
}

function parseSnapshot(raw: string): SaveSnapshot {
  return JSON.parse(raw) as SaveSnapshot;
}

export function captureSaveSnapshot(db: Db, gameId: string): SaveSnapshot {
  const game = play.requireGame(db, gameId);
  const session = store.requireSession(db, game.sessionId);
  const world = store.requireWorld(db, game.worldId);
  const members = play.listMembers(db, game.id).map((m) => ({ id: m.id, actorId: m.actorId }));
  const actors = store.listActorsForWorld(db, world.id).map((record) => ({
    record,
    resources: store.listResources(db, record.id),
    conditions: store.listConditions(db, record.id),
    inventory: store.listInventoryForActor(db, record.id),
  }));
  const storyBeats = play.listStory(db, game.id, 10_000);
  return {
    capturedAt: nowIso(),
    session,
    world: {
      id: world.id,
      name: world.name,
      concept: world.concept,
      settingSummary: world.settingSummary,
      templateId: world.templateId,
    },
    game: {
      id: game.id,
      status: game.status,
      turnRound: game.turnRound,
      campaignSummary: game.campaignSummary,
    },
    members,
    actors,
    itemDefs: store.listItemDefs(db, world.id),
    encounters: store.listEncountersForSession(db, session.id),
    storyBeats,
    rolls: play.listRolls(db, game.id, 10_000),
    intents: play.listAllIntents(db, game.id),
    lastStoryBeatId: storyBeats.at(-1)?.id ?? null,
    characterSheets: sheetStore.listSheetsForWorld(db, world.id).map((row) => ({
      actorId: row.actorId,
      worldId: row.worldId,
      playerId: row.playerId,
      state: row.state,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
    })),
  };
}

export function insertSavePoint(
  db: Db,
  input: {
    gameId: string;
    sessionId: string;
    name: string;
    kind: SaveKind;
    createdBy?: string | null;
    createdByMemberId?: string | null;
    sessionVersion: number;
    snapshot: SaveSnapshot;
  },
): SavePointRecord {
  const id = newId();
  const ts = nowIso();
  db.prepare(
    `INSERT INTO save_points (
       id, session_id, game_id, name, kind, created_at, created_by, created_by_member_id, session_version, snapshot_json
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.sessionId,
    input.gameId,
    input.name,
    input.kind,
    ts,
    input.createdBy ?? null,
    input.createdByMemberId ?? null,
    input.sessionVersion,
    JSON.stringify(input.snapshot),
  );
  return getSavePoint(db, id)!;
}

export function createSavePoint(
  db: Db,
  input: {
    game: { id: string; sessionId: string };
    name: string;
    kind: SaveKind;
    createdBy?: string | null;
    createdByMemberId?: string | null;
  },
): SavePointRecord {
  const snapshot = captureSaveSnapshot(db, input.game.id);
  return insertSavePoint(db, {
    gameId: input.game.id,
    sessionId: input.game.sessionId,
    name: input.name,
    kind: input.kind,
    createdBy: input.createdBy,
    createdByMemberId: input.createdByMemberId,
    sessionVersion: snapshot.session.version,
    snapshot,
  });
}

export function getSavePoint(db: Db, id: string): SavePointRecord | undefined {
  const row = db.prepare('SELECT * FROM save_points WHERE id = ?').get(id) as SaveRow | undefined;
  return row ? mapSave(row) : undefined;
}

export function getSavePointDetail(db: Db, id: string): SavePointDetail | undefined {
  const row = db.prepare('SELECT * FROM save_points WHERE id = ?').get(id) as SaveRow | undefined;
  if (!row) return undefined;
  return { ...mapSave(row), snapshot: parseSnapshot(row.snapshot_json) };
}

export function requireSavePoint(db: Db, id: string): SavePointDetail {
  const save = getSavePointDetail(db, id);
  if (!save) {
    throw new GameError('ENTITY_NOT_FOUND', `Save not found: ${id}`, { saveId: id }, 404);
  }
  return save;
}

export function listSavePointsByGame(db: Db, gameId: string): SavePointRecord[] {
  const rows = db
    .prepare(
      `SELECT id, session_id, game_id, name, kind, created_at, created_by, created_by_member_id, session_version
       FROM save_points WHERE game_id = ? ORDER BY created_at DESC, id DESC`,
    )
    .all(gameId) as Array<Omit<SaveRow, 'snapshot_json'>>;
  return rows.map(mapSave);
}

export function listSavePointsBySession(db: Db, sessionId: string): SavePointRecord[] {
  const rows = db
    .prepare(
      `SELECT id, session_id, game_id, name, kind, created_at, created_by, created_by_member_id, session_version
       FROM save_points WHERE session_id = ? ORDER BY created_at DESC, id DESC`,
    )
    .all(sessionId) as Array<Omit<SaveRow, 'snapshot_json'>>;
  return rows.map(mapSave);
}

export function latestSavePoint(db: Db, gameId: string): SavePointRecord | null {
  return listSavePointsByGame(db, gameId)[0] ?? null;
}

export function pruneAutoSaves(db: Db, sessionId: string, keep = AUTO_SAVE_LIMIT): number {
  const rows = db
    .prepare(
      `SELECT id FROM save_points WHERE session_id = ? AND kind = 'auto' ORDER BY created_at DESC, id DESC`,
    )
    .all(sessionId) as { id: string }[];
  const extras = rows.slice(Math.max(0, keep));
  const del = db.prepare('DELETE FROM save_points WHERE id = ?');
  for (const row of extras) del.run(row.id);
  return extras.length;
}

function orderInventory(items: InventoryInstance[]): InventoryInstance[] {
  const known = new Set(items.map((i) => i.id));
  const placed = new Set<string>();
  const out: InventoryInstance[] = [];
  let progress = true;
  while (out.length < items.length && progress) {
    progress = false;
    for (const item of items) {
      if (placed.has(item.id)) continue;
      if (!item.containerId || placed.has(item.containerId) || !known.has(item.containerId)) {
        out.push(item);
        placed.add(item.id);
        progress = true;
      }
    }
  }
  for (const item of items) {
    if (!placed.has(item.id)) out.push(item);
  }
  return out;
}

function upsertEncounter(db: Db, encounter: EncounterRecord): void {
  const existing = store.getEncounter(db, encounter.id);
  if (existing) {
    store.updateEncounter(db, encounter.id, {
      name: encounter.name,
      status: encounter.status,
      round: encounter.round,
      turnOrder: encounter.turnOrder,
      currentTurnIndex: encounter.currentTurnIndex,
      endedAt: encounter.endedAt,
    });
    return;
  }
  db.prepare(
    `INSERT INTO encounters (id, session_id, name, status, round, turn_order_json, current_turn_index, created_at, updated_at, ended_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    encounter.id,
    encounter.sessionId,
    encounter.name,
    encounter.status,
    encounter.round,
    JSON.stringify(encounter.turnOrder),
    encounter.currentTurnIndex,
    encounter.createdAt,
    encounter.updatedAt,
    encounter.endedAt,
  );
}

/**
 * Rewind a game to a captured save. Must be called inside a transaction.
 * Session version is bumped from the *current* version (not the saved one)
 * so optimistic concurrency stays consistent for everyone at the table.
 */
export function restoreSavePoint(
  db: Db,
  gameId: string,
  save: SavePointDetail,
  restoredBy: string,
): { version: number } {
  const game = play.requireGame(db, gameId);
  if ((save.gameId && save.gameId !== game.id) || save.sessionId !== game.sessionId) {
    throw new GameError('ENTITY_NOT_FOUND', `Save not found: ${save.id}`, { saveId: save.id }, 404);
  }
  const snapshot = save.snapshot;
  if (snapshot.game.id !== game.id || snapshot.session.id !== game.sessionId) {
    throw new GameError('INVALID_ACTION', 'This save does not belong to the current game', {
      saveId: save.id,
    });
  }

  const worldId = game.worldId;
  const sessionId = game.sessionId;
  const current = store.requireSession(db, sessionId);
  const nextVersion = current.version + 1;
  const ts = nowIso();
  const keepActorIds = new Set(snapshot.actors.map((a) => a.record.id));
  const keepItemIds = new Set(snapshot.itemDefs.map((i) => i.id));
  const keepEncounterIds = new Set(snapshot.encounters.map((e) => e.id));

  db.prepare('UPDATE game_members SET actor_id = NULL WHERE game_id = ?').run(game.id);
  db.prepare('UPDATE inventory SET container_id = NULL WHERE world_id = ?').run(worldId);
  db.prepare('DELETE FROM inventory WHERE world_id = ?').run(worldId);

  const worldActors = store.listActorsForWorld(db, worldId);
  if (snapshot.characterSheets) {
    sheetStore.deleteSheetsForWorld(db, worldId);
  } else {
    // Older save without sheets: keep sheets for surviving actors only.
    for (const actor of worldActors) {
      if (!keepActorIds.has(actor.id)) sheetStore.deleteSheet(db, actor.id);
    }
  }
  for (const actor of worldActors) {
    db.prepare('DELETE FROM actor_resources WHERE actor_id = ?').run(actor.id);
    db.prepare('DELETE FROM actor_conditions WHERE actor_id = ?').run(actor.id);
  }
  for (const actor of worldActors) {
    if (!keepActorIds.has(actor.id)) {
      db.prepare('UPDATE ability_roll_sets SET used_by_actor_id = NULL WHERE used_by_actor_id = ?').run(actor.id);
      db.prepare('DELETE FROM actors WHERE id = ?').run(actor.id);
    }
  }
  // Remove roll sets created after the snapshot was captured and clear any remaining dangling references.
  db.prepare('DELETE FROM ability_roll_sets WHERE world_id = ? AND created_at > ?').run(worldId, snapshot.capturedAt);
  if (keepActorIds.size > 0) {
    db.prepare(
      `UPDATE ability_roll_sets SET used_by_actor_id = NULL WHERE world_id = ? AND used_by_actor_id IS NOT NULL AND used_by_actor_id NOT IN (${[...keepActorIds].map(() => '?').join(', ')})`,
    ).run(worldId, ...keepActorIds);
  } else {
    db.prepare('UPDATE ability_roll_sets SET used_by_actor_id = NULL WHERE world_id = ?').run(worldId);
  }

  db.prepare(
    `DELETE FROM item_defs WHERE world_id = ? AND id NOT IN (${
      keepItemIds.size ? [...keepItemIds].map(() => '?').join(', ') : "''"
    })`,
  ).run(worldId, ...keepItemIds);

  for (const def of snapshot.itemDefs) {
    if (store.getItemDef(db, def.id)) {
      db.prepare(
        `UPDATE item_defs SET name = ?, description = ?, category_id = ?, properties_json = ? WHERE id = ?`,
      ).run(def.name, def.description, def.categoryId, JSON.stringify(def.properties), def.id);
    } else {
      db.prepare(
        `INSERT INTO item_defs (id, world_id, name, description, category_id, properties_json, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        def.id,
        def.worldId,
        def.name,
        def.description,
        def.categoryId,
        JSON.stringify(def.properties),
        def.createdAt,
      );
    }
  }

  for (const entry of snapshot.actors) {
    const a = entry.record;
    if (store.getActor(db, a.id)) {
      db.prepare(
        `UPDATE actors
         SET player_id = ?, kind = ?, name = ?, concept = ?, description = ?, stats_json = ?, extras_json = ?, updated_at = ?
         WHERE id = ?`,
      ).run(
        a.playerId,
        a.kind,
        a.name,
        a.concept,
        a.description,
        JSON.stringify(a.stats),
        JSON.stringify(a.extras),
        a.updatedAt,
        a.id,
      );
    } else {
      db.prepare(
        `INSERT INTO actors (id, world_id, player_id, kind, name, concept, description, stats_json, extras_json, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        a.id,
        a.worldId,
        a.playerId,
        a.kind,
        a.name,
        a.concept,
        a.description,
        JSON.stringify(a.stats),
        JSON.stringify(a.extras),
        a.createdAt,
        a.updatedAt,
      );
    }
    for (const res of entry.resources) {
      store.setResource(db, a.id, res.resourceId, res.current, res.max);
    }
    for (const cond of entry.conditions) {
      db.prepare(
        `INSERT INTO actor_conditions (id, actor_id, condition_id, remaining_rounds, notes, applied_at)
         VALUES (?, ?, ?, ?, ?, ?)`,
      ).run(cond.id, cond.actorId, cond.conditionId, cond.remainingRounds, cond.notes, cond.appliedAt);
    }
    for (const item of orderInventory(entry.inventory)) {
      db.prepare(
        `INSERT INTO inventory (id, world_id, item_def_id, owner_actor_id, container_id, quantity, equipped, slot, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        item.id,
        item.worldId,
        item.itemDefId,
        item.ownerActorId,
        item.containerId,
        item.quantity,
        item.equipped ? 1 : 0,
        item.slot,
        item.notes,
      );
    }
  }

  for (const saved of snapshot.characterSheets ?? []) {
    if (!store.getActor(db, saved.actorId)) continue;
    sheetStore.insertSheet(db, {
      actorId: saved.actorId,
      worldId: saved.worldId,
      playerId: saved.playerId,
      state: saved.state as CharacterSheetState,
      createdAt: saved.createdAt,
      updatedAt: saved.updatedAt,
    });
  }

  for (const member of snapshot.members) {
    if (play.getMember(db, member.id)) {
      play.setMemberActor(db, member.id, member.actorId);
    }
  }

  for (const encounter of store.listEncountersForSession(db, sessionId)) {
    if (!keepEncounterIds.has(encounter.id)) {
      db.prepare('DELETE FROM encounters WHERE id = ?').run(encounter.id);
    }
  }
  for (const encounter of snapshot.encounters) {
    upsertEncounter(db, encounter);
  }

  db.prepare('DELETE FROM story_beats WHERE game_id = ?').run(game.id);
  const insertBeat = db.prepare(
    `INSERT INTO story_beats (id, game_id, session_id, at, kind, speaker, text, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const beat of snapshot.storyBeats) {
    insertBeat.run(
      beat.id,
      beat.gameId,
      beat.sessionId,
      beat.at,
      beat.kind,
      beat.speaker,
      beat.text,
      JSON.stringify(beat.payload ?? {}),
    );
  }

  db.prepare('DELETE FROM roll_log WHERE game_id = ?').run(game.id);
  const insertRoll = db.prepare(
    `INSERT INTO roll_log (id, game_id, session_id, at, actor_id, notation, result_json, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const roll of snapshot.rolls) {
    insertRoll.run(
      roll.id,
      roll.gameId,
      roll.sessionId,
      roll.at,
      roll.actorId,
      roll.notation,
      JSON.stringify(roll.result ?? {}),
      roll.summary,
    );
  }

  db.prepare('DELETE FROM turn_intents WHERE game_id = ?').run(game.id);
  const insertIntent = db.prepare(
    `INSERT INTO turn_intents (id, game_id, session_id, round, member_id, actor_id, text, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const intent of snapshot.intents) {
    insertIntent.run(
      intent.id,
      intent.gameId,
      intent.sessionId,
      intent.round,
      intent.memberId,
      intent.actorId,
      intent.text,
      intent.createdAt,
    );
  }

  db.prepare(
    `UPDATE worlds SET setting_summary = ?, updated_at = ? WHERE id = ?`,
  ).run(snapshot.world.settingSummary, ts, worldId);

  db.prepare(
    `UPDATE sessions SET version = ?, seed = ?, rng_call_count = ?, status = ?, name = ?, updated_at = ? WHERE id = ?`,
  ).run(
    nextVersion,
    snapshot.session.seed,
    snapshot.session.rngCallCount,
    snapshot.session.status,
    snapshot.session.name,
    ts,
    sessionId,
  );

  play.updateGame(db, game.id, {
    status: snapshot.game.status,
    turnRound: snapshot.game.turnRound,
    campaignSummary: snapshot.game.campaignSummary,
  });

  store.appendEvent(db, {
    worldId,
    sessionId,
    type: 'restored_save',
    proposedBy: restoredBy,
    reason: `Restored save: ${save.name}`,
    payload: {
      saveId: save.id,
      name: save.name,
      kind: save.kind,
      savedVersion: save.sessionVersion,
      restoredBy,
    },
    versionAfter: nextVersion,
  });

  play.insertStoryBeat(db, {
    gameId: game.id,
    sessionId,
    kind: 'system',
    speaker: restoredBy,
    text: `${restoredBy} loaded the save “${save.name}”. The story and everyone's stats are back at that point.`,
  });

  return { version: nextVersion };
}
