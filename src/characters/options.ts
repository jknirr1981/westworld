/**
 * Everything the character creator UI needs for one genre, in one payload.
 */
import { ABILITIES, POINT_BUY_BUDGET, POINT_BUY_COSTS, SKILLS, STANDARD_ARRAY } from './data/abilities.js';
import { BACKGROUNDS } from './data/backgrounds.js';
import { CLASSES, FIGHTING_STYLES, spellSlotsFor, type ItemRef } from './data/classes.js';
import { DRACONIC_ANCESTRIES, racesForGenre } from './data/races.js';
import { SPELLS } from './data/spells.js';
import { SRD_LICENSE } from './attribution.js';
import { grantFor } from './builder.js';
import type { GenreProfile } from './archetypes.js';

function refLabel(profile: GenreProfile, refs: ItemRef[]): string {
  return refs
    .map((r, i) => {
      const g = grantFor(r, profile, String(i));
      return g.quantity > 1 ? `${g.quantity} × ${g.name}` : g.name;
    })
    .join(', ');
}

export function characterOptions(profile: GenreProfile) {
  const races = racesForGenre(profile.id);
  return {
    genre: profile.id,
    rules: 'srd-5.1',
    license: SRD_LICENSE,
    powersLabel: profile.powersLabel,
    abilities: ABILITIES.map((a) => ({ id: a, label: profile.abilityLabels[a] })),
    skills: SKILLS.map((s) => ({ id: s.id, name: s.name, label: profile.skillLabels[s.id] ?? s.name, ability: s.ability })),
    abilityMethods: {
      standardArray: [...STANDARD_ARRAY],
      pointBuy: { budget: POINT_BUY_BUDGET, costs: POINT_BUY_COSTS, min: 8, max: 15 },
      roll: '4d6, drop the lowest die, six times',
    },
    races: races.map((r) => ({
      id: r.id,
      name: r.name,
      size: r.size,
      speed: r.speed,
      abilityBonuses: r.abilityBonuses,
      abilityChoice: r.abilityChoice ?? null,
      skillChoice: r.skillChoice ?? null,
      skillProficiencies: r.skillProficiencies ?? [],
      darkvision: r.darkvision ?? null,
      traits: r.traits,
      draconicAncestry: !!r.draconicAncestry,
      subraces: r.subraces.map((s) => ({
        id: s.id,
        name: s.name,
        abilityBonuses: s.abilityBonuses,
        traits: s.traits,
        cantripChoiceFromClass: s.cantripChoiceFromClass ?? null,
      })),
    })),
    draconicAncestries: DRACONIC_ANCESTRIES,
    backgrounds: BACKGROUNDS.map((b) => ({
      id: b.id,
      name: b.name,
      skillProficiencies: b.skillProficiencies,
      skillChoice: b.skillChoice ?? null,
      feature: b.feature,
      srd: b.srd,
    })),
    fightingStyles: FIGHTING_STYLES,
    classes: CLASSES.map((c) => {
      const arch = profile.archetypes[c.id];
      return {
        id: c.id,
        name: c.name,
        archetype: arch?.name ?? c.name,
        description: arch?.description || c.description,
        hitDie: c.hitDie,
        primaryAbilities: c.primaryAbilities,
        savingThrows: c.savingThrows,
        armorProficiencies: c.armorProficiencies,
        weaponProficiencies: c.weaponProficiencies,
        toolProficiencies: c.toolProficiencies,
        skillChoices: c.skillChoices,
        subclass: c.subclass,
        fightingStyles: c.fightingStyleLevel === 1 ? (c.fightingStyles ?? []) : [],
        expertiseAtLevel1: c.expertiseLevels?.includes(1) ?? false,
        equipment: {
          fixed: refLabel(profile, c.equipment.fixed),
          choices: c.equipment.choices.map((ch) => ({
            id: ch.id,
            label: ch.label,
            options: ch.options.map((o) => ({ id: o.id, label: profile.id === 'fantasy' ? o.label : refLabel(profile, o.items) })),
          })),
        },
        features: c.features.filter((x) => x.level <= 5).map((x) => ({ level: x.level, name: x.name, summary: x.summary, subclass: !!x.subclass })),
        spellcasting: c.spellcasting
          ? {
              ability: c.spellcasting.ability,
              style: c.spellcasting.style,
              startsAt: c.spellcasting.startsAt,
              cantripsAtLevel1: c.spellcasting.cantripsKnown?.[0] ?? 0,
              spellsAtLevel1:
                c.spellcasting.startsAt > 1
                  ? 0
                  : c.spellcasting.style === 'known'
                    ? (c.spellcasting.spellsKnown?.[0] ?? 0)
                    : null,
              slotsAtLevel1: spellSlotsFor(c, 1),
              cantrips: SPELLS.filter((s) => s.level === 0 && s.classes.includes(c.id)).map((s) => ({ id: s.id, name: s.name, summary: s.summary })),
              level1: SPELLS.filter((s) => s.level === 1 && (s.classes.includes(c.id) || c.spellcasting!.expandedList?.some((e) => e.level <= 1 && e.spells.includes(s.id)))).map((s) => ({ id: s.id, name: s.name, summary: s.summary })),
              spellList: SPELLS.filter((s) => s.level > 0 && (s.classes.includes(c.id) || c.spellcasting!.expandedList?.some((e) => e.spells.includes(s.id)))).map((s) => ({ id: s.id, name: s.name, level: s.level })),
              alwaysPrepared: (c.spellcasting.subclassSpells ?? []).filter((x) => x.level <= 1).flatMap((x) => x.spells),
            }
          : null,
      };
    }),
    wizardCantrips: SPELLS.filter((s) => s.level === 0 && s.classes.includes('wizard')).map((s) => ({ id: s.id, name: s.name })),
  };
}
