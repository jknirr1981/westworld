import type {
  ActorExtras,
  ActorKind,
  ActorRecord,
  ConditionInstance,
  EncounterRecord,
  EncounterStatus,
  EventLogEntry,
  GenreTemplate,
  InventoryInstance,
  ItemDefRecord,
  ItemProperties,
  PlayerRecord,
  ResourceValue,
  SessionRecord,
  SessionStatus,
  WorldRecord,
} from '../types.js';
import { GameError } from '../types.js';
import type { Db } from './client.js';
import { newId, nowIso } from './client.js';

function parseJson<T>(raw: string, fallback: T): T {
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

// --- Players ---

export function insertPlayer(db: Db, displayName: string, id = newId()): PlayerRecord {
  const createdAt = nowIso();
  db.prepare(
    'INSERT INTO players (id, display_name, created_at) VALUES (?, ?, ?)',
  ).run(id, displayName, createdAt);
  return { id, displayName, createdAt };
}

export function getPlayer(db: Db, id: string): PlayerRecord | undefined {
  const row = db
    .prepare('SELECT * FROM players WHERE id = ?')
    .get(id) as { id: string; display_name: string; created_at: string } | undefined;
  if (!row) return undefined;
  return { id: row.id, displayName: row.display_name, createdAt: row.created_at };
}

// --- Custom templates ---

export function insertCustomTemplate(db: Db, template: GenreTemplate): void {
  db.prepare(
    'INSERT INTO custom_templates (id, name, definition_json, created_at) VALUES (?, ?, ?, ?)',
  ).run(template.id, template.name, JSON.stringify(template), nowIso());
}

export function listCustomTemplates(db: Db): GenreTemplate[] {
  const rows = db
    .prepare('SELECT definition_json FROM custom_templates')
    .all() as { definition_json: string }[];
  return rows.map((r) => parseJson<GenreTemplate>(r.definition_json, {} as GenreTemplate));
}

// --- Worlds ---

export function insertWorld(
  db: Db,
  input: {
    id?: string;
    name: string;
    concept: string;
    settingSummary: string;
    templateId: string;
    templateSnapshot: GenreTemplate;
    createdBy?: string | null;
  },
): WorldRecord {
  const id = input.id ?? newId();
  const ts = nowIso();
  db.prepare(
    `INSERT INTO worlds (id, name, concept, setting_summary, template_id, template_snapshot, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.name,
    input.concept,
    input.settingSummary,
    input.templateId,
    JSON.stringify(input.templateSnapshot),
    input.createdBy ?? null,
    ts,
    ts,
  );
  return getWorld(db, id)!;
}

export function getWorld(db: Db, id: string): WorldRecord | undefined {
  const row = db.prepare('SELECT * FROM worlds WHERE id = ?').get(id) as
    | {
        id: string;
        name: string;
        concept: string;
        setting_summary: string;
        template_id: string;
        template_snapshot: string;
        created_by: string | null;
        created_at: string;
        updated_at: string;
      }
    | undefined;
  if (!row) return undefined;
  return {
    id: row.id,
    name: row.name,
    concept: row.concept,
    settingSummary: row.setting_summary,
    templateId: row.template_id,
    templateSnapshot: parseJson<GenreTemplate>(row.template_snapshot, {} as GenreTemplate),
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listWorlds(db: Db): WorldRecord[] {
  const rows = db.prepare('SELECT id FROM worlds ORDER BY created_at DESC').all() as {
    id: string;
  }[];
  return rows.map((r) => getWorld(db, r.id)!);
}

export function touchWorld(db: Db, id: string): void {
  db.prepare('UPDATE worlds SET updated_at = ? WHERE id = ?').run(nowIso(), id);
}

// --- Sessions ---

export function insertSession(
  db: Db,
  input: {
    id?: string;
    worldId: string;
    name: string;
    status?: SessionStatus;
    seed?: number;
  },
): SessionRecord {
  const id = input.id ?? newId();
  const ts = nowIso();
  const seed = input.seed ?? Math.floor(Math.random() * 1_000_000_000);
  db.prepare(
    `INSERT INTO sessions (id, world_id, name, status, version, seed, rng_call_count, created_at, updated_at)
     VALUES (?, ?, ?, ?, 0, ?, 0, ?, ?)`,
  ).run(id, input.worldId, input.name, input.status ?? 'lobby', seed, ts, ts);
  return getSession(db, id)!;
}

export function getSession(db: Db, id: string): SessionRecord | undefined {
  const row = db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as
    | {
        id: string;
        world_id: string;
        name: string;
        status: SessionStatus;
        version: number;
        seed: number;
        rng_call_count: number;
        created_at: string;
        updated_at: string;
      }
    | undefined;
  if (!row) return undefined;
  return {
    id: row.id,
    worldId: row.world_id,
    name: row.name,
    status: row.status,
    version: row.version,
    seed: row.seed,
    rngCallCount: row.rng_call_count,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function listSessionsForWorld(db: Db, worldId: string): SessionRecord[] {
  const rows = db
    .prepare('SELECT id FROM sessions WHERE world_id = ? ORDER BY created_at')
    .all(worldId) as { id: string }[];
  return rows.map((r) => getSession(db, r.id)!);
}

export function bumpSessionVersion(
  db: Db,
  session: SessionRecord,
  rngConsumed = 0,
  status?: SessionStatus,
): SessionRecord {
  const version = session.version + 1;
  const rngCallCount = session.rngCallCount + rngConsumed;
  const ts = nowIso();
  db.prepare(
    `UPDATE sessions SET version = ?, rng_call_count = ?, status = ?, updated_at = ? WHERE id = ?`,
  ).run(version, rngCallCount, status ?? session.status, ts, session.id);
  return getSession(db, session.id)!;
}

export function requireSession(db: Db, id: string): SessionRecord {
  const session = getSession(db, id);
  if (!session) {
    throw new GameError('ENTITY_NOT_FOUND', `Session not found: ${id}`, { sessionId: id }, 404);
  }
  return session;
}

export function requireWorld(db: Db, id: string): WorldRecord {
  const world = getWorld(db, id);
  if (!world) {
    throw new GameError('ENTITY_NOT_FOUND', `World not found: ${id}`, { worldId: id }, 404);
  }
  return world;
}

// --- Actors ---

export function insertActor(
  db: Db,
  input: {
    id?: string;
    worldId: string;
    playerId?: string | null;
    kind: ActorKind;
    name: string;
    concept?: string;
    description?: string;
    stats: Record<string, number>;
    extras?: ActorExtras;
  },
): ActorRecord {
  const id = input.id ?? newId();
  const ts = nowIso();
  const extras: ActorExtras = {
    isDead: false,
    isStable: false,
    ...(input.extras ?? {}),
  };
  db.prepare(
    `INSERT INTO actors (id, world_id, player_id, kind, name, concept, description, stats_json, extras_json, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.worldId,
    input.playerId ?? null,
    input.kind,
    input.name,
    input.concept ?? '',
    input.description ?? '',
    JSON.stringify(input.stats),
    JSON.stringify(extras),
    ts,
    ts,
  );
  return getActor(db, id)!;
}

export function getActor(db: Db, id: string): ActorRecord | undefined {
  const row = db.prepare('SELECT * FROM actors WHERE id = ?').get(id) as
    | {
        id: string;
        world_id: string;
        player_id: string | null;
        kind: ActorKind;
        name: string;
        concept: string;
        description: string;
        stats_json: string;
        extras_json: string;
        created_at: string;
        updated_at: string;
      }
    | undefined;
  if (!row) return undefined;
  return {
    id: row.id,
    worldId: row.world_id,
    playerId: row.player_id,
    kind: row.kind,
    name: row.name,
    concept: row.concept,
    description: row.description,
    stats: parseJson<Record<string, number>>(row.stats_json, {}),
    extras: parseJson<ActorExtras>(row.extras_json, { isDead: false, isStable: false }),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function requireActor(db: Db, id: string): ActorRecord {
  const actor = getActor(db, id);
  if (!actor) {
    throw new GameError('ENTITY_NOT_FOUND', `Actor not found: ${id}`, { actorId: id }, 404);
  }
  return actor;
}

export function listActorsForWorld(db: Db, worldId: string): ActorRecord[] {
  const rows = db
    .prepare('SELECT id FROM actors WHERE world_id = ? ORDER BY kind, created_at')
    .all(worldId) as { id: string }[];
  return rows.map((r) => getActor(db, r.id)!);
}

export function updateActor(
  db: Db,
  id: string,
  patch: { stats?: Record<string, number>; extras?: ActorExtras; name?: string },
): ActorRecord {
  const current = requireActor(db, id);
  const stats = patch.stats ?? current.stats;
  const extras = patch.extras ?? current.extras;
  const name = patch.name ?? current.name;
  db.prepare(
    'UPDATE actors SET stats_json = ?, extras_json = ?, name = ?, updated_at = ? WHERE id = ?',
  ).run(JSON.stringify(stats), JSON.stringify(extras), name, nowIso(), id);
  return getActor(db, id)!;
}

// --- Resources ---

export function setResource(
  db: Db,
  actorId: string,
  resourceId: string,
  current: number,
  max: number | null,
): ResourceValue {
  db.prepare(
    `INSERT INTO actor_resources (actor_id, resource_id, current, max)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(actor_id, resource_id) DO UPDATE SET current = excluded.current, max = excluded.max`,
  ).run(actorId, resourceId, current, max);
  return { actorId, resourceId, current, max };
}

export function listResources(db: Db, actorId: string): ResourceValue[] {
  const rows = db
    .prepare('SELECT * FROM actor_resources WHERE actor_id = ?')
    .all(actorId) as {
    actor_id: string;
    resource_id: string;
    current: number;
    max: number | null;
  }[];
  return rows.map((r) => ({
    actorId: r.actor_id,
    resourceId: r.resource_id,
    current: r.current,
    max: r.max,
  }));
}

export function getResource(
  db: Db,
  actorId: string,
  resourceId: string,
): ResourceValue | undefined {
  return listResources(db, actorId).find((r) => r.resourceId === resourceId);
}

// --- Conditions ---

export function insertCondition(
  db: Db,
  input: {
    id?: string;
    actorId: string;
    conditionId: string;
    remainingRounds?: number | null;
    notes?: string | null;
  },
): ConditionInstance {
  const id = input.id ?? newId();
  const appliedAt = nowIso();
  db.prepare(
    `INSERT INTO actor_conditions (id, actor_id, condition_id, remaining_rounds, notes, applied_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.actorId,
    input.conditionId,
    input.remainingRounds ?? null,
    input.notes ?? null,
    appliedAt,
  );
  return {
    id,
    actorId: input.actorId,
    conditionId: input.conditionId,
    remainingRounds: input.remainingRounds ?? null,
    notes: input.notes ?? null,
    appliedAt,
  };
}

export function listConditions(db: Db, actorId: string): ConditionInstance[] {
  const rows = db
    .prepare('SELECT * FROM actor_conditions WHERE actor_id = ?')
    .all(actorId) as {
    id: string;
    actor_id: string;
    condition_id: string;
    remaining_rounds: number | null;
    notes: string | null;
    applied_at: string;
  }[];
  return rows.map((r) => ({
    id: r.id,
    actorId: r.actor_id,
    conditionId: r.condition_id,
    remainingRounds: r.remaining_rounds,
    notes: r.notes,
    appliedAt: r.applied_at,
  }));
}

export function deleteConditions(db: Db, actorId: string, conditionId: string): number {
  const info = db
    .prepare('DELETE FROM actor_conditions WHERE actor_id = ? AND condition_id = ?')
    .run(actorId, conditionId);
  return info.changes;
}

export function replaceConditions(db: Db, actorId: string, conditions: string[]): void {
  db.prepare('DELETE FROM actor_conditions WHERE actor_id = ?').run(actorId);
  for (const conditionId of conditions) {
    insertCondition(db, { actorId, conditionId });
  }
}

export function hasCondition(db: Db, actorId: string, conditionId: string): boolean {
  return listConditions(db, actorId).some((c) => c.conditionId === conditionId);
}

// --- Items ---

export function insertItemDef(
  db: Db,
  input: {
    id?: string;
    worldId: string;
    name: string;
    description?: string;
    categoryId: string;
    properties?: ItemProperties;
  },
): ItemDefRecord {
  const id = input.id ?? newId();
  const createdAt = nowIso();
  db.prepare(
    `INSERT INTO item_defs (id, world_id, name, description, category_id, properties_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.worldId,
    input.name,
    input.description ?? '',
    input.categoryId,
    JSON.stringify(input.properties ?? {}),
    createdAt,
  );
  return getItemDef(db, id)!;
}

export function getItemDef(db: Db, id: string): ItemDefRecord | undefined {
  const row = db.prepare('SELECT * FROM item_defs WHERE id = ?').get(id) as
    | {
        id: string;
        world_id: string;
        name: string;
        description: string;
        category_id: string;
        properties_json: string;
        created_at: string;
      }
    | undefined;
  if (!row) return undefined;
  return {
    id: row.id,
    worldId: row.world_id,
    name: row.name,
    description: row.description,
    categoryId: row.category_id,
    properties: parseJson<ItemProperties>(row.properties_json, {}),
    createdAt: row.created_at,
  };
}

export function requireItemDef(db: Db, id: string): ItemDefRecord {
  const def = getItemDef(db, id);
  if (!def) {
    throw new GameError('ENTITY_NOT_FOUND', `Item definition not found: ${id}`, { itemDefId: id }, 404);
  }
  return def;
}

export function listItemDefs(db: Db, worldId: string): ItemDefRecord[] {
  const rows = db
    .prepare('SELECT id FROM item_defs WHERE world_id = ? ORDER BY name')
    .all(worldId) as { id: string }[];
  return rows.map((r) => getItemDef(db, r.id)!);
}

export function findItemDefByName(
  db: Db,
  worldId: string,
  name: string,
): ItemDefRecord | undefined {
  return listItemDefs(db, worldId).find(
    (d) => d.name.toLowerCase() === name.toLowerCase(),
  );
}

export function insertInventory(
  db: Db,
  input: {
    id?: string;
    worldId: string;
    itemDefId: string;
    ownerActorId: string;
    containerId?: string | null;
    quantity: number;
    equipped?: boolean;
    slot?: string | null;
    notes?: string | null;
  },
): InventoryInstance {
  if (input.quantity <= 0) {
    throw new GameError('INVALID_QUANTITY', 'Inventory quantity must be positive');
  }
  const id = input.id ?? newId();
  db.prepare(
    `INSERT INTO inventory (id, world_id, item_def_id, owner_actor_id, container_id, quantity, equipped, slot, notes)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.worldId,
    input.itemDefId,
    input.ownerActorId,
    input.containerId ?? null,
    input.quantity,
    input.equipped ? 1 : 0,
    input.slot ?? null,
    input.notes ?? null,
  );
  return getInventoryInstance(db, id)!;
}

export function getInventoryInstance(db: Db, id: string): InventoryInstance | undefined {
  const row = db.prepare('SELECT * FROM inventory WHERE id = ?').get(id) as
    | {
        id: string;
        world_id: string;
        item_def_id: string;
        owner_actor_id: string;
        container_id: string | null;
        quantity: number;
        equipped: number;
        slot: string | null;
        notes: string | null;
      }
    | undefined;
  if (!row) return undefined;
  return {
    id: row.id,
    worldId: row.world_id,
    itemDefId: row.item_def_id,
    ownerActorId: row.owner_actor_id,
    containerId: row.container_id,
    quantity: row.quantity,
    equipped: row.equipped === 1,
    slot: row.slot,
    notes: row.notes,
  };
}

export function requireInventory(db: Db, id: string): InventoryInstance {
  const inst = getInventoryInstance(db, id);
  if (!inst) {
    throw new GameError(
      'ENTITY_NOT_FOUND',
      `Inventory instance not found: ${id}`,
      { instanceId: id },
      404,
    );
  }
  return inst;
}

export function listInventoryForActor(db: Db, actorId: string): InventoryInstance[] {
  const rows = db
    .prepare('SELECT id FROM inventory WHERE owner_actor_id = ?')
    .all(actorId) as { id: string }[];
  return rows.map((r) => getInventoryInstance(db, r.id)!);
}

export function listContainedItems(db: Db, containerId: string): InventoryInstance[] {
  const rows = db
    .prepare('SELECT id FROM inventory WHERE container_id = ?')
    .all(containerId) as { id: string }[];
  return rows.map((r) => getInventoryInstance(db, r.id)!);
}

export function updateInventory(
  db: Db,
  id: string,
  patch: Partial<
    Pick<InventoryInstance, 'quantity' | 'ownerActorId' | 'containerId' | 'equipped' | 'slot'>
  >,
): InventoryInstance {
  const current = requireInventory(db, id);
  const quantity = patch.quantity ?? current.quantity;
  if (quantity < 0) {
    throw new GameError('NEGATIVE_INVENTORY', 'Inventory quantity cannot be negative');
  }
  if (quantity === 0) {
    deleteInventoryCascade(db, id);
    return { ...current, quantity: 0 };
  }
  db.prepare(
    `UPDATE inventory SET quantity = ?, owner_actor_id = ?, container_id = ?, equipped = ?, slot = ?
     WHERE id = ?`,
  ).run(
    quantity,
    patch.ownerActorId ?? current.ownerActorId,
    patch.containerId === undefined ? current.containerId : patch.containerId,
    (patch.equipped ?? current.equipped) ? 1 : 0,
    patch.slot === undefined ? current.slot : patch.slot,
    id,
  );
  return getInventoryInstance(db, id)!;
}

export function deleteInventoryCascade(db: Db, id: string): void {
  const contained = listContainedItems(db, id);
  for (const child of contained) {
    deleteInventoryCascade(db, child.id);
  }
  db.prepare('DELETE FROM inventory WHERE id = ?').run(id);
}

export function findStackableInstance(
  db: Db,
  ownerActorId: string,
  itemDefId: string,
  containerId: string | null,
): InventoryInstance | undefined {
  return listInventoryForActor(db, ownerActorId).find(
    (i) =>
      i.itemDefId === itemDefId &&
      i.containerId === containerId &&
      !i.equipped,
  );
}

// --- Encounters ---

export function insertEncounter(
  db: Db,
  input: {
    id?: string;
    sessionId: string;
    name: string;
    status?: EncounterStatus;
    round?: number;
    turnOrder?: string[];
    currentTurnIndex?: number;
  },
): EncounterRecord {
  const id = input.id ?? newId();
  const ts = nowIso();
  db.prepare(
    `INSERT INTO encounters (id, session_id, name, status, round, turn_order_json, current_turn_index, created_at, updated_at, ended_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
  ).run(
    id,
    input.sessionId,
    input.name,
    input.status ?? 'idle',
    input.round ?? 1,
    JSON.stringify(input.turnOrder ?? []),
    input.currentTurnIndex ?? 0,
    ts,
    ts,
  );
  return getEncounter(db, id)!;
}

export function getEncounter(db: Db, id: string): EncounterRecord | undefined {
  const row = db.prepare('SELECT * FROM encounters WHERE id = ?').get(id) as
    | {
        id: string;
        session_id: string;
        name: string;
        status: EncounterStatus;
        round: number;
        turn_order_json: string;
        current_turn_index: number;
        created_at: string;
        updated_at: string;
        ended_at: string | null;
      }
    | undefined;
  if (!row) return undefined;
  return {
    id: row.id,
    sessionId: row.session_id,
    name: row.name,
    status: row.status,
    round: row.round,
    turnOrder: parseJson<string[]>(row.turn_order_json, []),
    currentTurnIndex: row.current_turn_index,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    endedAt: row.ended_at,
  };
}

export function getActiveEncounter(db: Db, sessionId: string): EncounterRecord | undefined {
  const row = db
    .prepare(
      `SELECT id FROM encounters WHERE session_id = ? AND status = 'active' ORDER BY created_at DESC LIMIT 1`,
    )
    .get(sessionId) as { id: string } | undefined;
  return row ? getEncounter(db, row.id) : undefined;
}

export function getLatestEncounter(db: Db, sessionId: string): EncounterRecord | undefined {
  const row = db
    .prepare(
      `SELECT id FROM encounters WHERE session_id = ? ORDER BY created_at DESC LIMIT 1`,
    )
    .get(sessionId) as { id: string } | undefined;
  return row ? getEncounter(db, row.id) : undefined;
}

export function updateEncounter(
  db: Db,
  id: string,
  patch: Partial<
    Pick<EncounterRecord, 'status' | 'round' | 'turnOrder' | 'currentTurnIndex' | 'endedAt' | 'name'>
  >,
): EncounterRecord {
  const current = getEncounter(db, id);
  if (!current) {
    throw new GameError('ENTITY_NOT_FOUND', `Encounter not found: ${id}`, { encounterId: id }, 404);
  }
  const status = patch.status ?? current.status;
  const endedAt =
    patch.endedAt !== undefined
      ? patch.endedAt
      : status === 'ended' && !current.endedAt
        ? nowIso()
        : current.endedAt;
  db.prepare(
    `UPDATE encounters SET name = ?, status = ?, round = ?, turn_order_json = ?, current_turn_index = ?, updated_at = ?, ended_at = ?
     WHERE id = ?`,
  ).run(
    patch.name ?? current.name,
    status,
    patch.round ?? current.round,
    JSON.stringify(patch.turnOrder ?? current.turnOrder),
    patch.currentTurnIndex ?? current.currentTurnIndex,
    nowIso(),
    endedAt,
    id,
  );
  return getEncounter(db, id)!;
}

export function listEncountersForSession(db: Db, sessionId: string): EncounterRecord[] {
  const rows = db
    .prepare('SELECT id FROM encounters WHERE session_id = ? ORDER BY created_at')
    .all(sessionId) as { id: string }[];
  return rows.map((r) => getEncounter(db, r.id)!);
}

// --- Event log ---

export function appendEvent(
  db: Db,
  input: {
    worldId: string;
    sessionId?: string | null;
    type: string;
    actorId?: string | null;
    proposedBy?: string | null;
    reason?: string | null;
    payload?: unknown;
    versionAfter?: number | null;
  },
): EventLogEntry {
  const id = newId();
  const at = nowIso();
  db.prepare(
    `INSERT INTO event_log (id, world_id, session_id, at, type, actor_id, proposed_by, reason, payload_json, version_after)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.worldId,
    input.sessionId ?? null,
    at,
    input.type,
    input.actorId ?? null,
    input.proposedBy ?? null,
    input.reason ?? null,
    JSON.stringify(input.payload ?? {}),
    input.versionAfter ?? null,
  );
  return {
    id,
    worldId: input.worldId,
    sessionId: input.sessionId ?? null,
    at,
    type: input.type,
    actorId: input.actorId ?? null,
    proposedBy: input.proposedBy ?? null,
    reason: input.reason ?? null,
    payload: input.payload ?? {},
    versionAfter: input.versionAfter ?? null,
  };
}

export function listEvents(
  db: Db,
  opts: { worldId: string; sessionId?: string; limit?: number; offset?: number },
): EventLogEntry[] {
  const limit = opts.limit ?? 100;
  const offset = opts.offset ?? 0;
  const rows = (
    opts.sessionId
      ? db
          .prepare(
            `SELECT * FROM event_log WHERE world_id = ? AND session_id = ? ORDER BY at ASC, id ASC LIMIT ? OFFSET ?`,
          )
          .all(opts.worldId, opts.sessionId, limit, offset)
      : db
          .prepare(
            `SELECT * FROM event_log WHERE world_id = ? ORDER BY at ASC, id ASC LIMIT ? OFFSET ?`,
          )
          .all(opts.worldId, limit, offset)
  ) as Array<{
    id: string;
    world_id: string;
    session_id: string | null;
    at: string;
    type: string;
    actor_id: string | null;
    proposed_by: string | null;
    reason: string | null;
    payload_json: string;
    version_after: number | null;
  }>;
  return rows.map((r) => ({
    id: r.id,
    worldId: r.world_id,
    sessionId: r.session_id,
    at: r.at,
    type: r.type,
    actorId: r.actor_id,
    proposedBy: r.proposed_by,
    reason: r.reason,
    payload: parseJson(r.payload_json, {}),
    versionAfter: r.version_after,
  }));
}

export function listRecentEvents(
  db: Db,
  worldId: string,
  sessionId: string | undefined,
  limit: number,
): EventLogEntry[] {
  const rows = (
    sessionId
      ? db
          .prepare(
            `SELECT * FROM event_log WHERE world_id = ? AND session_id = ? ORDER BY at DESC, id DESC LIMIT ?`,
          )
          .all(worldId, sessionId, limit)
      : db
          .prepare(
            `SELECT * FROM event_log WHERE world_id = ? ORDER BY at DESC, id DESC LIMIT ?`,
          )
          .all(worldId, limit)
  ) as Array<{
    id: string;
    world_id: string;
    session_id: string | null;
    at: string;
    type: string;
    actor_id: string | null;
    proposed_by: string | null;
    reason: string | null;
    payload_json: string;
    version_after: number | null;
  }>;
  return rows
    .map((r) => ({
      id: r.id,
      worldId: r.world_id,
      sessionId: r.session_id,
      at: r.at,
      type: r.type,
      actorId: r.actor_id,
      proposedBy: r.proposed_by,
      reason: r.reason,
      payload: parseJson(r.payload_json, {}),
      versionAfter: r.version_after,
    }))
    .reverse();
}
