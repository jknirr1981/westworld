import type { Db } from './db/client.js';
import * as store from './db/store.js';
import type {
  ActorSnapshot,
  EventLogEntry,
  InventoryView,
  NarrationContext,
  NarrationActor,
  SessionSnapshot,
} from './types.js';

export function buildActorSnapshot(db: Db, actorId: string): ActorSnapshot {
  const actor = store.requireActor(db, actorId);
  const resources = store.listResources(db, actorId);
  const conditions = store.listConditions(db, actorId);
  const inventory = store.listInventoryForActor(db, actorId);
  const views: InventoryView[] = inventory.map((inst) => {
    const item = store.requireItemDef(db, inst.itemDefId);
    return { ...inst, item };
  });
  const resourceMap: ActorSnapshot['resources'] = {};
  for (const r of resources) {
    resourceMap[r.resourceId] = { current: r.current, max: r.max };
  }
  return {
    id: actor.id,
    worldId: actor.worldId,
    playerId: actor.playerId,
    kind: actor.kind,
    name: actor.name,
    concept: actor.concept,
    description: actor.description,
    stats: actor.stats,
    resources: resourceMap,
    conditions,
    extras: actor.extras,
    inventory: views,
    createdAt: actor.createdAt,
    updatedAt: actor.updatedAt,
  };
}

export function buildSessionSnapshot(db: Db, sessionId: string): SessionSnapshot {
  const session = store.requireSession(db, sessionId);
  const world = store.requireWorld(db, session.worldId);
  const actors = store.listActorsForWorld(db, world.id).map((a) => buildActorSnapshot(db, a.id));
  const itemDefs = store.listItemDefs(db, world.id);
  const encounter =
    store.getActiveEncounter(db, session.id) ?? store.getLatestEncounter(db, session.id) ?? null;
  const recentEvents = store.listRecentEvents(db, world.id, session.id, 20);
  return { world, session, actors, itemDefs, encounter, recentEvents };
}

function formatResource(current: number, max: number | null): string {
  return max !== null ? `${current}/${max}` : String(current);
}

function inventorySummary(actor: ActorSnapshot): string {
  if (actor.inventory.length === 0) return '(empty)';
  return actor.inventory
    .map((i) => {
      const qty = i.quantity > 1 ? `${i.quantity}x ` : '';
      const eq = i.equipped ? ' (equipped)' : '';
      return `${qty}${i.item.name}${eq}`;
    })
    .join(', ');
}

function eventSummary(entry: EventLogEntry): string {
  const payload = entry.payload as { summary?: string } | undefined;
  if (payload && typeof payload.summary === 'string') return payload.summary;
  if (entry.reason) return `${entry.type}: ${entry.reason}`;
  return entry.type;
}

export function buildNarrationContext(db: Db, sessionId: string): NarrationContext {
  const snap = buildSessionSnapshot(db, sessionId);
  const actors: NarrationActor[] = snap.actors.map((a) => {
    const resources: Record<string, string> = {};
    for (const [id, val] of Object.entries(a.resources)) {
      resources[id] = formatResource(val.current, val.max);
    }
    return {
      id: a.id,
      name: a.name,
      kind: a.kind,
      isDead: Boolean(a.extras.isDead),
      resources,
      conditions: a.conditions.map((c) => c.conditionId),
      equipped: a.inventory.filter((i) => i.equipped).map((i) => i.item.name),
      inventorySummary: inventorySummary(a),
      stats: a.stats,
    };
  });

  const encounter = snap.encounter
    ? {
        id: snap.encounter.id,
        name: snap.encounter.name,
        status: snap.encounter.status,
        round: snap.encounter.round,
        currentActorId:
          snap.encounter.turnOrder[snap.encounter.currentTurnIndex] ?? null,
        currentActorName: (() => {
          const id = snap.encounter.turnOrder[snap.encounter.currentTurnIndex];
          return actors.find((a) => a.id === id)?.name ?? null;
        })(),
        turnOrder: snap.encounter.turnOrder,
      }
    : null;

  return {
    world: {
      id: snap.world.id,
      name: snap.world.name,
      genre: snap.world.templateSnapshot.name,
      templateId: snap.world.templateId,
      settingSummary: snap.world.settingSummary,
    },
    session: {
      id: snap.session.id,
      name: snap.session.name,
      status: snap.session.status,
      version: snap.session.version,
    },
    encounter,
    actors,
    recentEvents: snap.recentEvents.map((e) => ({
      at: e.at,
      type: e.type,
      summary: eventSummary(e),
    })),
  };
}
