import { describe, expect, it } from 'vitest';
import { parseGeneratedWorld } from '../../src/backend/schema/worldgen.js';
import { parseAction, parseProposeActions } from '../../src/backend/schema/actions.js';
import { FANTASY_TEMPLATE, SPY_TEMPLATE } from '../../src/backend/templates/index.js';
import { GameError } from '../../src/backend/types.js';

describe('world-generation schema', () => {
  const validSpy = {
    name: 'Casino Royale Night',
    setting: { summary: 'A high-stakes auction in Monte Carlo.' },
    characters: [
      {
        name: 'Agent Vale',
        stats: { stealth: 16, marksmanship: 14 },
        resources: { hp: { current: 12, max: 12 }, ammo: { current: 8 } },
        inventory: [
          { name: 'Walther PPK', categoryId: 'firearm', quantity: 1 },
        ],
      },
    ],
    npcs: [{ name: 'Viktor Kade' }],
  };

  it('accepts a valid spy-world draft', () => {
    const parsed = parseGeneratedWorld(SPY_TEMPLATE, validSpy);
    expect(parsed.characters[0]!.name).toBe('Agent Vale');
  });

  it('rejects unknown stats for the template', () => {
    expect(() =>
      parseGeneratedWorld(SPY_TEMPLATE, {
        ...validSpy,
        characters: [{ name: 'X', stats: { strength: 16 } }],
      }),
    ).toThrow(GameError);
  });

  it('rejects out-of-range stats', () => {
    expect(() =>
      parseGeneratedWorld(SPY_TEMPLATE, {
        ...validSpy,
        characters: [{ name: 'X', stats: { stealth: 99 } }],
      }),
    ).toThrow(GameError);
  });

  it('rejects unknown resources and item categories', () => {
    expect(() =>
      parseGeneratedWorld(SPY_TEMPLATE, {
        ...validSpy,
        characters: [{ name: 'X', resources: { mana: { current: 1 } } }],
      }),
    ).toThrow(GameError);

    expect(() =>
      parseGeneratedWorld(SPY_TEMPLATE, {
        ...validSpy,
        characters: [
          { name: 'X', inventory: [{ name: 'Staff', categoryId: 'weapon' }] },
        ],
      }),
    ).toThrow(GameError);
  });

  it('rejects a draft with no player characters or missing name', () => {
    expect(() =>
      parseGeneratedWorld(FANTASY_TEMPLATE, {
        name: 'Empty',
        setting: { summary: 'void' },
        characters: [],
        npcs: [],
      }),
    ).toThrow(GameError);

    expect(() =>
      parseGeneratedWorld(FANTASY_TEMPLATE, {
        setting: { summary: 'void' },
        characters: [{ name: 'A' }],
        npcs: [],
      }),
    ).toThrow(GameError);
  });
});

describe('action proposal schema', () => {
  it('parses a valid batch', () => {
    const parsed = parseProposeActions({
      expectedVersion: 0,
      reason: 'opening shot',
      actions: [
        { type: 'damage', actorId: 'a1', amount: 3, damageType: 'ballistic' },
        { type: 'spend_resource', actorId: 'a1', resourceId: 'ammo', amount: 1 },
      ],
    });
    expect(parsed.actions).toHaveLength(2);
  });

  it('rejects negative damage, zero quantity, and empty batches', () => {
    expect(() => parseAction({ type: 'damage', actorId: 'a', amount: -1 })).toThrow(
      GameError,
    );
    expect(() =>
      parseAction({ type: 'remove_item', instanceId: 'i', quantity: 0 }),
    ).toThrow(GameError);
    expect(() => parseProposeActions({ expectedVersion: 0, actions: [] })).toThrow(
      GameError,
    );
  });

  it('rejects unknown action types', () => {
    expect(() => parseAction({ type: 'invent_hp', actorId: 'a', amount: 99 })).toThrow(
      GameError,
    );
  });
});
