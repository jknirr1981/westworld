import type { Creature } from '../creatures/index.js';
import { cloneCreature } from '../creatures/index.js';
import type { Encounter } from '../combat/index.js';

export interface SessionState {
  version: 1;
  id: string;
  name: string;
  seed: number;
  /** Monotonic RNG call counter for replay alignment (optional). */
  rngCallCount: number;
  creatures: Record<string, Creature>;
  encounter: Encounter | null;
  createdAt: string;
  updatedAt: string;
}

export function createSession(
  id: string,
  name: string,
  seed: number,
  creatures: Creature[] = [],
): SessionState {
  const map: Record<string, Creature> = {};
  for (const c of creatures) {
    map[c.id] = cloneCreature(c);
  }
  const now = new Date().toISOString();
  return {
    version: 1,
    id,
    name,
    seed,
    rngCallCount: 0,
    creatures: map,
    encounter: null,
    createdAt: now,
    updatedAt: now,
  };
}

export function serializeSession(state: SessionState): string {
  return JSON.stringify(state, null, 2);
}

export function deserializeSession(json: string): SessionState {
  const raw = JSON.parse(json) as SessionState;
  if (raw.version !== 1) {
    throw new Error(`Unsupported session version: ${(raw as { version: unknown }).version}`);
  }
  if (!raw.id || typeof raw.seed !== 'number') {
    throw new Error('Invalid session state: missing id or seed');
  }
  return raw;
}

/** Deep clone via JSON (session is plain data). */
export function cloneSession(state: SessionState): SessionState {
  return deserializeSession(serializeSession(state));
}

export function touchSession(state: SessionState): SessionState {
  return { ...state, updatedAt: new Date().toISOString() };
}

export function upsertCreature(
  state: SessionState,
  creature: Creature,
): SessionState {
  return touchSession({
    ...state,
    creatures: {
      ...state.creatures,
      [creature.id]: cloneCreature(creature),
    },
  });
}

export function setEncounter(
  state: SessionState,
  encounter: Encounter | null,
): SessionState {
  // Keep session creature map in sync with encounter creatures when present
  let creatures = state.creatures;
  if (encounter) {
    creatures = { ...creatures };
    for (const [id, c] of Object.entries(encounter.creatures)) {
      creatures[id] = cloneCreature(c);
    }
  }
  return touchSession({ ...state, encounter, creatures });
}
