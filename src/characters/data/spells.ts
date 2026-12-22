/**
 * SRD 5.1 cantrips and 1st–2nd level spells: names, class lists, and short
 * mechanical summaries written for this app (not reproduced rules text).
 * Source: System Reference Document 5.1 (CC-BY-4.0). See ../attribution.ts.
 */
import type { Ability } from './abilities.js';

export interface SpellData {
  id: string;
  name: string;
  level: 0 | 1 | 2;
  school: string;
  castingTime: string;
  range: string;
  duration: string;
  concentration?: boolean;
  ritual?: boolean;
  classes: string[];
  summary: string;
  attack?: 'melee' | 'ranged';
  save?: Ability;
  damage?: { dice: string; type: string; scales?: boolean; addMod?: boolean };
  heal?: { dice: string; addMod?: boolean };
}

type Opt = Partial<Omit<SpellData, 'id' | 'name' | 'level' | 'school' | 'classes' | 'summary'>>;
const s = (
  id: string,
  name: string,
  level: SpellData['level'],
  school: string,
  classes: string,
  summary: string,
  opt: Opt = {},
): SpellData => ({
  id,
  name,
  level,
  school,
  castingTime: opt.castingTime ?? '1 action',
  range: opt.range ?? '60 ft',
  duration: opt.duration ?? 'Instantaneous',
  classes: classes.split(' '),
  summary,
  ...opt,
});

export const SPELLS: SpellData[] = [
  // Cantrips
  s('acid_splash', 'Acid Splash', 0, 'Conjuration', 'sorcerer wizard', 'One or two adjacent creatures make a Dex save or take acid damage.', { save: 'dex', damage: { dice: '1d6', type: 'acid', scales: true } }),
  s('chill_touch', 'Chill Touch', 0, 'Necromancy', 'sorcerer warlock wizard', 'Ranged spell attack; necrotic damage and the target cannot regain HP until your next turn.', { range: '120 ft', duration: '1 round', attack: 'ranged', damage: { dice: '1d8', type: 'necrotic', scales: true } }),
  s('dancing_lights', 'Dancing Lights', 0, 'Evocation', 'bard sorcerer wizard', 'Create up to four floating lights you can move.', { range: '120 ft', duration: '1 minute', concentration: true }),
  s('druidcraft', 'Druidcraft', 0, 'Transmutation', 'druid', 'Minor nature effects: predict weather, bloom a flower, light or snuff a small flame.', { range: '30 ft' }),
  s('eldritch_blast', 'Eldritch Blast', 0, 'Evocation', 'warlock', 'Ranged spell attack beam of force; extra beams at 5th, 11th, and 17th level.', { range: '120 ft', attack: 'ranged', damage: { dice: '1d10', type: 'force', scales: true } }),
  s('fire_bolt', 'Fire Bolt', 0, 'Evocation', 'sorcerer wizard', 'Ranged spell attack; fire damage and ignites unattended flammable objects.', { range: '120 ft', attack: 'ranged', damage: { dice: '1d10', type: 'fire', scales: true } }),
  s('guidance', 'Guidance', 0, 'Divination', 'cleric druid', 'A willing creature adds 1d4 to one ability check.', { range: 'Touch', duration: '1 minute', concentration: true }),
  s('light', 'Light', 0, 'Evocation', 'bard cleric sorcerer wizard', 'An object sheds bright light in a 20 ft radius.', { range: 'Touch', duration: '1 hour' }),
  s('mage_hand', 'Mage Hand', 0, 'Conjuration', 'bard sorcerer warlock wizard', 'A spectral hand manipulates objects up to 10 lb.', { range: '30 ft', duration: '1 minute' }),
  s('mending', 'Mending', 0, 'Transmutation', 'bard cleric druid sorcerer wizard', 'Repair a single break or tear in an object.', { castingTime: '1 minute', range: 'Touch' }),
  s('message', 'Message', 0, 'Transmutation', 'bard sorcerer wizard', 'Whisper a message to a creature who can whisper back.', { range: '120 ft', duration: '1 round' }),
  s('minor_illusion', 'Minor Illusion', 0, 'Illusion', 'bard sorcerer warlock wizard', 'Create a sound or a small still image.', { range: '30 ft', duration: '1 minute' }),
  s('poison_spray', 'Poison Spray', 0, 'Conjuration', 'druid sorcerer warlock wizard', 'A creature within 10 ft makes a Con save or takes poison damage.', { range: '10 ft', save: 'con', damage: { dice: '1d12', type: 'poison', scales: true } }),
  s('prestidigitation', 'Prestidigitation', 0, 'Transmutation', 'bard sorcerer warlock wizard', 'Minor magical tricks: clean, chill, warm, flavor, small sensory effects.', { range: '10 ft', duration: 'Up to 1 hour' }),
  s('produce_flame', 'Produce Flame', 0, 'Conjuration', 'druid', 'Hold a flame for light, or hurl it as a ranged spell attack.', { range: 'Self', duration: '10 minutes', attack: 'ranged', damage: { dice: '1d8', type: 'fire', scales: true } }),
  s('ray_of_frost', 'Ray of Frost', 0, 'Evocation', 'sorcerer wizard', 'Ranged spell attack; cold damage and -10 ft speed until your next turn.', { attack: 'ranged', damage: { dice: '1d8', type: 'cold', scales: true } }),
  s('resistance', 'Resistance', 0, 'Abjuration', 'cleric druid', 'A willing creature adds 1d4 to one saving throw.', { range: 'Touch', duration: '1 minute', concentration: true }),
  s('sacred_flame', 'Sacred Flame', 0, 'Evocation', 'cleric', 'A creature makes a Dex save (no cover bonus) or takes radiant damage.', { save: 'dex', damage: { dice: '1d8', type: 'radiant', scales: true } }),
  s('shillelagh', 'Shillelagh', 0, 'Transmutation', 'druid', 'Your club or quarterstaff uses your spellcasting ability and deals 1d8.', { castingTime: '1 bonus action', range: 'Touch', duration: '1 minute' }),
  s('shocking_grasp', 'Shocking Grasp', 0, 'Evocation', 'sorcerer wizard', 'Melee spell attack (advantage vs metal armor); lightning damage and no reactions.', { range: 'Touch', attack: 'melee', damage: { dice: '1d8', type: 'lightning', scales: true } }),
  s('spare_the_dying', 'Spare the Dying', 0, 'Necromancy', 'cleric', 'A living creature at 0 HP becomes stable.', { range: 'Touch' }),
  s('thaumaturgy', 'Thaumaturgy', 0, 'Transmutation', 'cleric', 'Minor wonders: booming voice, flickering flames, tremors, eerie sounds.', { range: '30 ft', duration: 'Up to 1 minute' }),
  s('true_strike', 'True Strike', 0, 'Divination', 'bard sorcerer warlock wizard', 'Gain advantage on your first attack against the target next turn.', { range: '30 ft', duration: '1 round', concentration: true }),
  s('vicious_mockery', 'Vicious Mockery', 0, 'Enchantment', 'bard', 'Insult a creature: Wis save or psychic damage and disadvantage on its next attack.', { save: 'wis', damage: { dice: '1d4', type: 'psychic', scales: true } }),

  // 1st level
  s('alarm', 'Alarm', 1, 'Abjuration', 'ranger wizard', 'Ward an area; you are alerted when a creature enters.', { castingTime: '1 minute', range: '30 ft', duration: '8 hours', ritual: true }),
  s('animal_friendship', 'Animal Friendship', 1, 'Enchantment', 'bard druid ranger', 'A beast makes a Wis save or is charmed by you.', { range: '30 ft', duration: '24 hours', save: 'wis' }),
  s('bane', 'Bane', 1, 'Enchantment', 'bard cleric', 'Up to three creatures make Cha saves or subtract 1d4 from attacks and saves.', { range: '30 ft', duration: '1 minute', concentration: true, save: 'cha' }),
  s('bless', 'Bless', 1, 'Enchantment', 'cleric paladin', 'Up to three creatures add 1d4 to attack rolls and saving throws.', { range: '30 ft', duration: '1 minute', concentration: true }),
  s('burning_hands', 'Burning Hands', 1, 'Evocation', 'sorcerer wizard', '15 ft cone; Dex save for half fire damage.', { range: 'Self (15 ft cone)', save: 'dex', damage: { dice: '3d6', type: 'fire' } }),
  s('charm_person', 'Charm Person', 1, 'Enchantment', 'bard druid sorcerer warlock wizard', 'A humanoid makes a Wis save or regards you as a friendly acquaintance.', { range: '30 ft', duration: '1 hour', save: 'wis' }),
  s('color_spray', 'Color Spray', 1, 'Illusion', 'sorcerer wizard', 'Blind creatures in a cone, lowest HP first, up to 6d10 total HP.', { range: 'Self (15 ft cone)', duration: '1 round' }),
  s('command', 'Command', 1, 'Enchantment', 'cleric paladin', 'Speak a one-word command; Wis save or the target obeys on its next turn.', { duration: '1 round', save: 'wis' }),
  s('comprehend_languages', 'Comprehend Languages', 1, 'Divination', 'bard sorcerer warlock wizard', 'Understand any spoken or written language.', { range: 'Self', duration: '1 hour', ritual: true }),
  s('create_or_destroy_water', 'Create or Destroy Water', 1, 'Transmutation', 'cleric druid', 'Create or destroy up to 10 gallons of water.', { range: '30 ft' }),
  s('cure_wounds', 'Cure Wounds', 1, 'Evocation', 'bard cleric druid paladin ranger', 'A touched creature regains HP.', { range: 'Touch', heal: { dice: '1d8', addMod: true } }),
  s('detect_evil_and_good', 'Detect Evil and Good', 1, 'Divination', 'cleric paladin', 'Sense aberrations, celestials, elementals, fey, fiends, and undead within 30 ft.', { range: 'Self', duration: '10 minutes', concentration: true }),
  s('detect_magic', 'Detect Magic', 1, 'Divination', 'bard cleric druid paladin ranger sorcerer wizard', 'Sense magic within 30 ft and see its aura and school.', { range: 'Self', duration: '10 minutes', concentration: true, ritual: true }),
  s('detect_poison_and_disease', 'Detect Poison and Disease', 1, 'Divination', 'cleric druid paladin ranger', 'Sense poisons, poisonous creatures, and diseases within 30 ft.', { range: 'Self', duration: '10 minutes', concentration: true, ritual: true }),
  s('disguise_self', 'Disguise Self', 1, 'Illusion', 'bard sorcerer wizard', 'Change your appearance with an illusion.', { range: 'Self', duration: '1 hour' }),
  s('divine_favor', 'Divine Favor', 1, 'Evocation', 'paladin', 'Your weapon attacks deal an extra 1d4 radiant damage.', { castingTime: '1 bonus action', range: 'Self', duration: '1 minute', concentration: true, damage: { dice: '1d4', type: 'radiant' } }),
  s('entangle', 'Entangle', 1, 'Conjuration', 'druid', 'Grasping plants in a 20 ft square; Str save or restrained.', { range: '90 ft', duration: '1 minute', concentration: true, save: 'str' }),
  s('expeditious_retreat', 'Expeditious Retreat', 1, 'Transmutation', 'sorcerer warlock wizard', 'Dash as a bonus action each turn.', { castingTime: '1 bonus action', range: 'Self', duration: '10 minutes', concentration: true }),
  s('faerie_fire', 'Faerie Fire', 1, 'Evocation', 'bard druid', 'Outline creatures in a 20 ft cube (Dex save); attacks against them have advantage.', { duration: '1 minute', concentration: true, save: 'dex' }),
  s('false_life', 'False Life', 1, 'Necromancy', 'sorcerer wizard', 'Gain 1d4 + 4 temporary hit points.', { range: 'Self', duration: '1 hour', heal: { dice: '1d4+4' } }),
  s('feather_fall', 'Feather Fall', 1, 'Transmutation', 'bard sorcerer wizard', 'Up to five falling creatures descend slowly and take no falling damage.', { castingTime: '1 reaction', duration: '1 minute' }),
  s('find_familiar', 'Find Familiar', 1, 'Conjuration', 'wizard', 'Summon a spirit animal familiar.', { castingTime: '1 hour', range: '10 ft', ritual: true }),
  s('fog_cloud', 'Fog Cloud', 1, 'Conjuration', 'druid ranger sorcerer wizard', 'A 20 ft radius sphere of heavy fog.', { range: '120 ft', duration: '1 hour', concentration: true }),
  s('goodberry', 'Goodberry', 1, 'Transmutation', 'druid ranger', 'Create ten berries; each restores 1 HP and feeds a creature for a day.', { range: 'Touch' }),
  s('grease', 'Grease', 1, 'Conjuration', 'wizard', 'A 10 ft square becomes slick; Dex save or fall prone.', { duration: '1 minute', save: 'dex' }),
  s('guiding_bolt', 'Guiding Bolt', 1, 'Evocation', 'cleric', 'Ranged spell attack; radiant damage and the next attack on the target has advantage.', { range: '120 ft', duration: '1 round', attack: 'ranged', damage: { dice: '4d6', type: 'radiant' } }),
  s('healing_word', 'Healing Word', 1, 'Evocation', 'bard cleric druid', 'Bonus action: a creature you can see regains HP.', { castingTime: '1 bonus action', heal: { dice: '1d4', addMod: true } }),
  s('hellish_rebuke', 'Hellish Rebuke', 1, 'Evocation', 'warlock', 'Reaction when damaged: the attacker makes a Dex save or takes fire damage (half on success).', { castingTime: '1 reaction', save: 'dex', damage: { dice: '2d10', type: 'fire' } }),
  s('heroism', 'Heroism', 1, 'Enchantment', 'bard paladin', "A creature can't be frightened and gains temp HP equal to your spellcasting mod each turn.", { range: 'Touch', duration: '1 minute', concentration: true }),
  s('hideous_laughter', 'Hideous Laughter', 1, 'Enchantment', 'bard wizard', 'Wis save or the target falls prone laughing, incapacitated.', { range: '30 ft', duration: '1 minute', concentration: true, save: 'wis' }),
  s('hunters_mark', "Hunter's Mark", 1, 'Divination', 'ranger', 'Mark a target: +1d6 damage on your weapon hits against it and advantage to track it.', { castingTime: '1 bonus action', range: '90 ft', duration: '1 hour', concentration: true, damage: { dice: '1d6', type: 'force' } }),
  s('identify', 'Identify', 1, 'Divination', 'bard wizard', "Learn a magic item's properties.", { castingTime: '1 minute', range: 'Touch', ritual: true }),
  s('illusory_script', 'Illusory Script', 1, 'Illusion', 'bard warlock wizard', 'Write a message only chosen readers can understand.', { castingTime: '1 minute', range: 'Touch', duration: '10 days', ritual: true }),
  s('inflict_wounds', 'Inflict Wounds', 1, 'Necromancy', 'cleric', 'Melee spell attack dealing necrotic damage.', { range: 'Touch', attack: 'melee', damage: { dice: '3d10', type: 'necrotic' } }),
  s('jump', 'Jump', 1, 'Transmutation', 'druid ranger sorcerer wizard', "Triple a creature's jump distance.", { range: 'Touch', duration: '1 minute' }),
  s('longstrider', 'Longstrider', 1, 'Transmutation', 'bard druid ranger wizard', "+10 ft to a creature's speed.", { range: 'Touch', duration: '1 hour' }),
  s('mage_armor', 'Mage Armor', 1, 'Abjuration', 'sorcerer wizard', 'An unarmored creature’s AC becomes 13 + Dex mod.', { range: 'Touch', duration: '8 hours' }),
  s('magic_missile', 'Magic Missile', 1, 'Evocation', 'sorcerer wizard', 'Three darts that always hit, each 1d4 + 1 force damage.', { range: '120 ft', damage: { dice: '3d4+3', type: 'force' } }),
  s('protection_from_evil_and_good', 'Protection from Evil and Good', 1, 'Abjuration', 'cleric paladin warlock wizard', 'Protect a creature from aberrations, celestials, elementals, fey, fiends, and undead.', { range: 'Touch', duration: '10 minutes', concentration: true }),
  s('purify_food_and_drink', 'Purify Food and Drink', 1, 'Transmutation', 'cleric druid paladin', 'Remove poison and disease from food and drink.', { range: '10 ft', ritual: true }),
  s('sanctuary', 'Sanctuary', 1, 'Abjuration', 'cleric', 'Attackers must make a Wis save to target the warded creature.', { castingTime: '1 bonus action', range: '30 ft', duration: '1 minute' }),
  s('shield', 'Shield', 1, 'Abjuration', 'sorcerer wizard', 'Reaction: +5 AC until your next turn, and no damage from magic missile.', { castingTime: '1 reaction', range: 'Self', duration: '1 round' }),
  s('shield_of_faith', 'Shield of Faith', 1, 'Abjuration', 'cleric paladin', '+2 AC to a creature.', { castingTime: '1 bonus action', duration: '10 minutes', concentration: true }),
  s('silent_image', 'Silent Image', 1, 'Illusion', 'bard sorcerer wizard', 'A silent visual illusion up to a 15 ft cube.', { duration: '10 minutes', concentration: true }),
  s('sleep', 'Sleep', 1, 'Enchantment', 'bard sorcerer wizard', 'Creatures fall unconscious, lowest HP first, up to 5d8 total HP.', { range: '90 ft', duration: '1 minute' }),
  s('speak_with_animals', 'Speak with Animals', 1, 'Divination', 'bard druid ranger', 'Talk with beasts.', { range: 'Self', duration: '10 minutes', ritual: true }),
  s('thunderwave', 'Thunderwave', 1, 'Evocation', 'bard druid sorcerer wizard', '15 ft cube; Con save or thunder damage and pushed 10 ft (half on success).', { range: 'Self (15 ft cube)', save: 'con', damage: { dice: '2d8', type: 'thunder' } }),
  s('unseen_servant', 'Unseen Servant', 1, 'Conjuration', 'bard warlock wizard', 'An invisible force performs simple tasks.', { duration: '1 hour', ritual: true }),

  // 2nd level
  s('acid_arrow', 'Acid Arrow', 2, 'Evocation', 'wizard', 'Ranged spell attack; acid damage now and 2d4 more at the end of its next turn.', { range: '90 ft', attack: 'ranged', damage: { dice: '4d4', type: 'acid' } }),
  s('aid', 'Aid', 2, 'Abjuration', 'cleric paladin', 'Up to three creatures gain +5 to current and maximum HP.', { range: '30 ft', duration: '8 hours' }),
  s('alter_self', 'Alter Self', 2, 'Transmutation', 'sorcerer wizard', 'Change your form: aquatic adaptation, new appearance, or natural weapons.', { range: 'Self', duration: '1 hour', concentration: true }),
  s('animal_messenger', 'Animal Messenger', 2, 'Enchantment', 'bard druid ranger', 'A tiny beast delivers a short message.', { range: '30 ft', duration: '24 hours', ritual: true }),
  s('arcane_lock', 'Arcane Lock', 2, 'Abjuration', 'wizard', 'Magically lock a door, window, or container.', { range: 'Touch', duration: 'Until dispelled' }),
  s('augury', 'Augury', 2, 'Divination', 'cleric', 'Receive an omen about a course of action within 30 minutes.', { castingTime: '1 minute', range: 'Self', ritual: true }),
  s('barkskin', 'Barkskin', 2, 'Transmutation', 'druid ranger', "A creature's AC can't be lower than 16.", { range: 'Touch', duration: '1 hour', concentration: true }),
  s('blindness_deafness', 'Blindness/Deafness', 2, 'Necromancy', 'bard cleric sorcerer wizard', 'Con save or the target is blinded or deafened.', { range: '30 ft', duration: '1 minute', save: 'con' }),
  s('blur', 'Blur', 2, 'Illusion', 'sorcerer wizard', 'Attackers have disadvantage against you.', { range: 'Self', duration: '1 minute', concentration: true }),
  s('calm_emotions', 'Calm Emotions', 2, 'Enchantment', 'bard cleric', 'Suppress strong emotions in a 20 ft sphere (Cha save).', { duration: '1 minute', concentration: true, save: 'cha' }),
  s('continual_flame', 'Continual Flame', 2, 'Evocation', 'cleric wizard', 'A heatless flame that lasts until dispelled.', { range: 'Touch', duration: 'Until dispelled' }),
  s('darkness', 'Darkness', 2, 'Evocation', 'sorcerer warlock wizard', 'Magical darkness fills a 15 ft sphere.', { duration: '10 minutes', concentration: true }),
  s('darkvision', 'Darkvision', 2, 'Transmutation', 'druid ranger sorcerer wizard', 'A creature gains darkvision out to 60 ft.', { range: 'Touch', duration: '8 hours' }),
  s('detect_thoughts', 'Detect Thoughts', 2, 'Divination', 'bard sorcerer wizard', 'Read surface thoughts; probe deeper with a Wis save.', { range: 'Self', duration: '1 minute', concentration: true, save: 'wis' }),
  s('enhance_ability', 'Enhance Ability', 2, 'Transmutation', 'bard cleric druid sorcerer', 'Grant advantage on checks with one ability (plus a minor bonus).', { range: 'Touch', duration: '1 hour', concentration: true }),
  s('enlarge_reduce', 'Enlarge/Reduce', 2, 'Transmutation', 'sorcerer wizard', 'Grow or shrink a creature (Con save if unwilling).', { range: '30 ft', duration: '1 minute', concentration: true, save: 'con' }),
  s('enthrall', 'Enthrall', 2, 'Enchantment', 'bard warlock', 'Creatures make a Wis save or have disadvantage on Perception to notice others.', { duration: '1 minute', save: 'wis' }),
  s('find_steed', 'Find Steed', 2, 'Conjuration', 'paladin', 'Summon a loyal spirit mount.', { castingTime: '10 minutes', range: '30 ft' }),
  s('find_traps', 'Find Traps', 2, 'Divination', 'cleric druid ranger', 'Sense the presence of traps within line of sight.', { range: '120 ft' }),
  s('flame_blade', 'Flame Blade', 2, 'Evocation', 'druid', 'Evoke a fiery blade; melee spell attacks deal fire damage.', { castingTime: '1 bonus action', range: 'Self', duration: '10 minutes', concentration: true, attack: 'melee', damage: { dice: '3d6', type: 'fire' } }),
  s('flaming_sphere', 'Flaming Sphere', 2, 'Conjuration', 'druid wizard', 'A rolling ball of fire; Dex save for half fire damage.', { duration: '1 minute', concentration: true, save: 'dex', damage: { dice: '2d6', type: 'fire' } }),
  s('gentle_repose', 'Gentle Repose', 2, 'Necromancy', 'cleric wizard', 'Protect a corpse from decay and undeath.', { range: 'Touch', duration: '10 days', ritual: true }),
  s('gust_of_wind', 'Gust of Wind', 2, 'Evocation', 'druid sorcerer wizard', 'A 60 ft line of wind; Str save or pushed 15 ft.', { range: 'Self (60 ft line)', duration: '1 minute', concentration: true, save: 'str' }),
  s('heat_metal', 'Heat Metal', 2, 'Transmutation', 'bard druid', 'Make a metal object glow red-hot; holder takes fire damage.', { duration: '1 minute', concentration: true, save: 'con', damage: { dice: '2d8', type: 'fire' } }),
  s('hold_person', 'Hold Person', 2, 'Enchantment', 'bard cleric druid sorcerer warlock wizard', 'A humanoid makes a Wis save or is paralyzed (repeats save each turn).', { duration: '1 minute', concentration: true, save: 'wis' }),
  s('invisibility', 'Invisibility', 2, 'Illusion', 'bard sorcerer warlock wizard', 'A creature turns invisible until it attacks or casts a spell.', { range: 'Touch', duration: '1 hour', concentration: true }),
  s('knock', 'Knock', 2, 'Transmutation', 'bard sorcerer wizard', 'Unlock a lock, loudly.', { range: '60 ft' }),
  s('lesser_restoration', 'Lesser Restoration', 2, 'Abjuration', 'bard cleric druid paladin ranger', 'End a disease or the blinded, deafened, paralyzed, or poisoned condition.', { range: 'Touch' }),
  s('levitate', 'Levitate', 2, 'Transmutation', 'sorcerer wizard', 'Lift a creature or object up to 20 ft (Con save if unwilling).', { duration: '10 minutes', concentration: true, save: 'con' }),
  s('locate_animals_or_plants', 'Locate Animals or Plants', 2, 'Divination', 'bard druid ranger', 'Find the nearest beast or plant of a named kind within 5 miles.', { range: 'Self', ritual: true }),
  s('locate_object', 'Locate Object', 2, 'Divination', 'bard cleric druid paladin ranger wizard', 'Sense the direction of a familiar object within 1,000 ft.', { range: 'Self', duration: '10 minutes', concentration: true }),
  s('magic_mouth', 'Magic Mouth', 2, 'Illusion', 'bard wizard', 'An object speaks a message when triggered.', { castingTime: '1 minute', range: '30 ft', duration: 'Until dispelled', ritual: true }),
  s('magic_weapon', 'Magic Weapon', 2, 'Transmutation', 'paladin wizard', 'A weapon becomes magical with +1 to attack and damage.', { castingTime: '1 bonus action', range: 'Touch', duration: '1 hour', concentration: true }),
  s('mirror_image', 'Mirror Image', 2, 'Illusion', 'sorcerer warlock wizard', 'Three illusory duplicates draw attacks away from you.', { range: 'Self', duration: '1 minute' }),
  s('misty_step', 'Misty Step', 2, 'Conjuration', 'sorcerer warlock wizard', 'Bonus action: teleport up to 30 ft.', { castingTime: '1 bonus action', range: 'Self' }),
  s('moonbeam', 'Moonbeam', 2, 'Evocation', 'druid', 'A beam of pale light; Con save or radiant damage (half on success).', { range: '120 ft', duration: '1 minute', concentration: true, save: 'con', damage: { dice: '2d10', type: 'radiant' } }),
  s('pass_without_trace', 'Pass without Trace', 2, 'Abjuration', 'druid ranger', 'You and allies within 30 ft gain +10 to Stealth and leave no tracks.', { range: 'Self', duration: '1 hour', concentration: true }),
  s('prayer_of_healing', 'Prayer of Healing', 2, 'Evocation', 'cleric', 'Up to six creatures each regain HP.', { castingTime: '10 minutes', range: '30 ft', heal: { dice: '2d8', addMod: true } }),
  s('protection_from_poison', 'Protection from Poison', 2, 'Abjuration', 'cleric druid paladin ranger', 'Neutralize a poison; advantage on saves and resistance against poison.', { range: 'Touch', duration: '1 hour' }),
  s('ray_of_enfeeblement', 'Ray of Enfeeblement', 2, 'Necromancy', 'warlock wizard', 'Ranged spell attack; the target deals half damage with Strength weapons.', { duration: '1 minute', concentration: true, attack: 'ranged' }),
  s('rope_trick', 'Rope Trick', 2, 'Transmutation', 'wizard', 'A rope leads to a hidden extradimensional space.', { range: 'Touch', duration: '1 hour' }),
  s('scorching_ray', 'Scorching Ray', 2, 'Evocation', 'sorcerer wizard', 'Three rays; each is a ranged spell attack dealing 2d6 fire.', { range: '120 ft', attack: 'ranged', damage: { dice: '2d6', type: 'fire' } }),
  s('see_invisibility', 'See Invisibility', 2, 'Divination', 'bard sorcerer wizard', 'See invisible creatures and into the Ethereal Plane.', { range: 'Self', duration: '1 hour' }),
  s('shatter', 'Shatter', 2, 'Evocation', 'bard sorcerer warlock wizard', 'A burst of sound in a 10 ft sphere; Con save for half thunder damage.', { save: 'con', damage: { dice: '3d8', type: 'thunder' } }),
  s('silence', 'Silence', 2, 'Illusion', 'bard cleric ranger', 'No sound in a 20 ft sphere.', { range: '120 ft', duration: '10 minutes', concentration: true, ritual: true }),
  s('spider_climb', 'Spider Climb', 2, 'Transmutation', 'sorcerer warlock wizard', 'Climb walls and ceilings with your hands free.', { range: 'Touch', duration: '1 hour', concentration: true }),
  s('spiritual_weapon', 'Spiritual Weapon', 2, 'Evocation', 'cleric', 'A floating weapon makes melee spell attacks as a bonus action.', { castingTime: '1 bonus action', duration: '1 minute', attack: 'melee', damage: { dice: '1d8', type: 'force', addMod: true } }),
  s('suggestion', 'Suggestion', 2, 'Enchantment', 'bard sorcerer warlock wizard', 'Suggest a reasonable course of action; Wis save or the target follows it.', { range: '30 ft', duration: '8 hours', concentration: true, save: 'wis' }),
  s('warding_bond', 'Warding Bond', 2, 'Abjuration', 'cleric', 'A creature gains +1 AC and saves and resistance; you share its damage.', { range: 'Touch', duration: '1 hour' }),
  s('web', 'Web', 2, 'Conjuration', 'sorcerer wizard', 'Sticky webs in a 20 ft cube; Dex save or restrained.', { duration: '1 hour', concentration: true, save: 'dex' }),
  s('zone_of_truth', 'Zone of Truth', 2, 'Enchantment', 'bard cleric paladin', "Creatures in a 15 ft sphere can't knowingly lie (Cha save).", { duration: '10 minutes', save: 'cha' }),
];

export function spellById(id: string): SpellData | undefined {
  return SPELLS.find((x) => x.id === id);
}

export function spellsForClass(classId: string, maxLevel: number): SpellData[] {
  return SPELLS.filter((x) => x.classes.includes(classId) && x.level <= maxLevel);
}

/** Cantrip damage dice count multiplier by character level (1 / 2 / 3 / 4). */
export function cantripDiceMultiplier(characterLevel: number): number {
  if (characterLevel >= 17) return 4;
  if (characterLevel >= 11) return 3;
  if (characterLevel >= 5) return 2;
  return 1;
}
