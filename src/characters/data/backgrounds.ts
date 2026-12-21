/**
 * Backgrounds. Acolyte is the SRD 5.1 background (CC-BY-4.0, paraphrased).
 * "Custom" lets a player pick any two skills (genre-neutral, for non-fantasy worlds).
 */
import type { SkillId } from './abilities.js';

export interface BackgroundData {
  id: string;
  name: string;
  skillProficiencies: SkillId[];
  /** If set, the player picks this many skills instead of fixed ones. */
  skillChoice?: number;
  toolProficiencies: string[];
  languages: number;
  equipment: Array<{ gearId: string; quantity?: number }>;
  gold: number;
  feature: { name: string; summary: string };
  srd: boolean;
}

export const BACKGROUNDS: BackgroundData[] = [
  {
    id: 'acolyte',
    name: 'Acolyte',
    skillProficiencies: ['insight', 'religion'],
    toolProficiencies: [],
    languages: 2,
    equipment: [
      { gearId: 'holy_symbol' },
      { gearId: 'prayer_book' },
      { gearId: 'incense', quantity: 5 },
      { gearId: 'vestments' },
      { gearId: 'common_clothes' },
    ],
    gold: 15,
    feature: {
      name: 'Shelter of the Faithful',
      summary: 'You and your companions can expect free healing and care at temples of your faith, and the support of its priests.',
    },
    srd: true,
  },
  {
    id: 'custom',
    name: 'Custom background',
    skillProficiencies: [],
    skillChoice: 2,
    toolProficiencies: [],
    languages: 1,
    equipment: [{ gearId: 'common_clothes' }],
    gold: 10,
    feature: {
      name: 'Life Before',
      summary: 'Describe where you came from; the narrator will use it for contacts, favors, and complications.',
    },
    srd: false,
  },
];

export function backgroundById(id: string): BackgroundData | undefined {
  return BACKGROUNDS.find((b) => b.id === id);
}
