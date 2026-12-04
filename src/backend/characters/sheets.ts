/**
 * Glue between the pure SRD character builder and the game database.
 */
import type { Db } from '../db/client.js';
import * as store from '../db/store.js';
import * as sheets from '../db/character-store.js';
import type { GenreTemplate, WorldRecord } from '../types.js';
import {
  computeSheet,
  genreProfileFor,
  projectStats,
  finalAbilities,
  type CharacterSheet,
  type GenreProfile,
  type SheetInventoryItem,
} from '../../characters/index.js';

export function profileForTemplate(template: GenreTemplate): GenreProfile {
  return genreProfileFor(template);
}

export function sheetInventory(db: Db, actorId: string): SheetInventoryItem[] {
  const items = store.listInventoryForActor(db, actorId);
  return items.map((inst) => {
    const def = store.getItemDef(db, inst.itemDefId);
    return {
      id: inst.id,
      name: def?.name ?? 'Item',
      quantity: inst.quantity,
      equipped: inst.equipped,
      categoryId: def?.categoryId,
      properties: (def?.properties ?? {}) as Record<string, unknown>,
    };
  });
}

export interface LoadedSheet {
  row: sheets.CharacterSheetRow;
  sheet: CharacterSheet;
}

export function loadCharacterSheet(db: Db, actorId: string, template: GenreTemplate): LoadedSheet | undefined {
  const row = sheets.getSheet(db, actorId);
  if (!row) return undefined;
  const sheet = computeSheet(row.state, sheetInventory(db, actorId), profileForTemplate(template));
  return { row, sheet };
}

/**
 * Push sheet-derived numbers into the generic actor so the existing engine
 * (combat bridge, checks, narrator snapshot) sees the same values.
 */
export function syncActorFromSheet(
  db: Db,
  actorId: string,
  template: GenreTemplate,
  opts: { hp?: 'full' | { delta: number } } = {},
): CharacterSheet | undefined {
  const loaded = loadCharacterSheet(db, actorId, template);
  if (!loaded) return undefined;
  const { sheet, row } = loaded;
  const actor = store.requireActor(db, actorId);
  const profile = profileForTemplate(template);
  const stats = projectStats(profile, template, finalAbilities(row.state));
  store.updateActor(db, actorId, {
    stats,
    extras: {
      ...actor.extras,
      armorClass: sheet.armorClass,
      proficiencyBonus: sheet.proficiencyBonus,
      speed: sheet.speed,
      levelOrCr: `Level ${sheet.identity.level} ${sheet.identity.archetype}`,
      characterLevel: sheet.identity.level,
      classId: sheet.identity.classId,
    },
  });
  const hpId = template.primaryHealthResource;
  if (opts.hp === 'full') {
    store.setResource(db, actorId, hpId, sheet.maxHp, sheet.maxHp);
  } else if (opts.hp && typeof opts.hp === 'object') {
    const hp = store.getResource(db, actorId, hpId);
    const current = Math.max(0, Math.min(sheet.maxHp, (hp?.current ?? 0) + opts.hp.delta));
    store.setResource(db, actorId, hpId, current, sheet.maxHp);
  }
  return sheet;
}

/** Refresh AC/speed for every sheet in a world (cheap; ≤ 6 players). */
export function syncWorldSheets(db: Db, world: WorldRecord): void {
  for (const row of sheets.listSheetsForWorld(db, world.id)) {
    if (!store.getActor(db, row.actorId)) continue;
    syncActorFromSheet(db, row.actorId, world.templateSnapshot);
  }
}
