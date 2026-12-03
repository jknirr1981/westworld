import { describe, it, expect } from 'vitest';
import { createSeededRng } from '../src/dice/index.js';
import { createFighterPc, createGoblin } from '../src/creatures/index.js';
import {
  createEncounter,
  startEncounter,
  attack,
} from '../src/combat/index.js';
import {
  createSession,
  serializeSession,
  deserializeSession,
  setEncounter,
  cloneSession,
} from '../src/state/index.js';

describe('session JSON round-trip', () => {
  it('preserves creatures and encounter after serialize/deserialize', () => {
    const fighter = createFighterPc();
    const goblin = createGoblin();
    let session = createSession('s1', 'Test', 99, [fighter, goblin]);
    let enc = createEncounter('e1', [fighter, goblin]);
    enc = startEncounter(enc, createSeededRng(99));
    const result = attack(enc, fighter.id, goblin.id, 0, createSeededRng(100));
    enc = result.encounter;
    session = setEncounter(session, enc);

    const json = serializeSession(session);
    const restored = deserializeSession(json);

    expect(restored.id).toBe('s1');
    expect(restored.seed).toBe(99);
    expect(restored.version).toBe(1);
    expect(restored.encounter?.status).toBe('active');
    expect(restored.encounter?.creatures[goblin.id].hitPoints).toEqual(
      enc.creatures[goblin.id].hitPoints,
    );
    expect(restored.creatures[fighter.id].name).toBe(fighter.name);

    const cloned = cloneSession(restored);
    expect(cloned).toEqual(restored);
  });

  it('rejects bad version', () => {
    expect(() =>
      deserializeSession(JSON.stringify({ version: 99, id: 'x', seed: 1 })),
    ).toThrow(/Unsupported session version/);
  });
});
