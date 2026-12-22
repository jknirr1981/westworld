/* Westworld — SRD 5.1 character creator, sheet, tap-to-roll and level-up.
   Loaded before app.js; shares its globals ($, state, store, api, escapeHtml, render). */

const CREATOR_STEPS = [
  { id: 'race', label: 'Origin' },
  { id: 'class', label: 'Class' },
  { id: 'abilities', label: 'Abilities' },
  { id: 'background', label: 'Background' },
  { id: 'skills', label: 'Skills' },
  { id: 'equipment', label: 'Gear' },
  { id: 'spells', label: 'Powers' },
  { id: 'details', label: 'Details' },
  { id: 'review', label: 'Review' },
];
const ABIL = ['str', 'dex', 'con', 'int', 'wis', 'cha'];
const ABIL_SHORT = { str: 'STR', dex: 'DEX', con: 'CON', int: 'INT', wis: 'WIS', cha: 'CHA' };
const sgn = (n) => (n >= 0 ? `+${n}` : `${n}`);
const mod = (score) => Math.floor((score - 10) / 2);

function newCreator() {
  return {
    step: 0,
    options: null,
    loading: false,
    raceId: '', subraceId: '', draconicAncestry: '', racialAbilityChoices: [], racialSkillChoices: [], racialCantrip: '',
    classId: '', fightingStyle: '', expertise: [],
    abilityMethod: 'standard_array', pool: [15, 14, 13, 12, 10, 8], assign: {}, pointBuy: { str: 8, dex: 8, con: 8, int: 8, wis: 8, cha: 8 },
    rollSet: null,
    backgroundId: 'acolyte', backgroundSkills: [],
    classSkills: [],
    equipment: {},
    cantrips: [], spells: [],
    name: '', alignment: '', appearance: '', description: '', backstory: '',
    backstoryBusy: false,
  };
}

const C = () => state.creator;
const opt = () => state.creator?.options;
const selRace = () => opt()?.races.find((r) => r.id === C().raceId);
const selSub = () => selRace()?.subraces.find((s) => s.id === C().subraceId) || (selRace()?.subraces.length === 1 ? selRace().subraces[0] : null);
const selClass = () => opt()?.classes.find((c) => c.id === C().classId);
const selBg = () => opt()?.backgrounds.find((b) => b.id === C().backgroundId);
const abilityLabel = (a) => opt()?.abilities.find((x) => x.id === a)?.label || ABIL_SHORT[a];
const skillLabel = (id) => {
  const o = opt() || state.sheetOptions;
  return o?.skills.find((s) => s.id === id)?.label || id.replace(/_/g, ' ');
};

async function openCreator() {
  state.creator = newCreator();
  state.view = 'creator';
  state.error = '';
  render();
  try {
    state.creator.options = await api(`/api/play/games/${store.gameId}/character-options`);
    const o = state.creator.options;
    state.creator.raceId = o.races[0]?.id || '';
    state.creator.classId = o.classes[0]?.id || '';
    applyClassDefaults();
  } catch (err) { state.error = err.message; }
  render();
}

function baseScores() {
  const c = C();
  if (c.abilityMethod === 'point_buy') return { ...c.pointBuy };
  const out = {};
  for (const a of ABIL) out[a] = c.assign[a] != null && c.assign[a] !== '' ? c.pool[Number(c.assign[a])] : null;
  return out;
}

function racialBonus() {
  const r = selRace(); const s = selSub(); const c = C();
  const out = Object.fromEntries(ABIL.map((a) => [a, 0]));
  for (const [a, v] of Object.entries(r?.abilityBonuses || {})) out[a] += v;
  for (const [a, v] of Object.entries(s?.abilityBonuses || {})) out[a] += v;
  if (r?.abilityChoice) for (const a of c.racialAbilityChoices) out[a] += r.abilityChoice.amount;
  return out;
}

function autoAssign() {
  const c = C(); const cls = selClass();
  const pri = [...new Set([...(cls?.primaryAbilities || []), 'con', 'dex', 'wis', 'str', 'cha', 'int'])].filter((a) => ABIL.includes(a));
  const order = c.pool.map((v, i) => [v, i]).sort((x, y) => y[0] - x[0]);
  c.assign = {};
  pri.forEach((a, i) => { c.assign[a] = String(order[i][1]); });
}

function applyClassDefaults() {
  const c = C(); const cls = selClass();
  if (!cls) return;
  c.classSkills = []; c.expertise = []; c.cantrips = []; c.spells = [];
  c.fightingStyle = cls.fightingStyles[0] || '';
  c.equipment = Object.fromEntries(cls.equipment.choices.map((ch) => [ch.id, ch.options[0]?.id]));
  if (c.abilityMethod !== 'point_buy') autoAssign();
}

function pointCost() {
  const costs = opt()?.abilityMethods.pointBuy.costs || {};
  return ABIL.reduce((sum, a) => sum + (costs[C().pointBuy[a]] ?? 0), 0);
}

function grantedSkills() {
  const set = new Set();
  const r = selRace(); const bg = selBg(); const c = C();
  (r?.skillProficiencies || []).forEach((s) => set.add(s));
  (bg?.skillProficiencies || []).forEach((s) => set.add(s));
  if (bg?.skillChoice) c.backgroundSkills.forEach((s) => set.add(s));
  return set;
}

function spellLimits() {
  const cls = selClass(); const sc = cls?.spellcasting;
  if (!sc || sc.startsAt > 1) return { cantrips: sc?.cantripsAtLevel1 || 0, spells: 0 };
  let spells = sc.spellsAtLevel1;
  if (spells == null) {
    const b = baseScores(); const rb = racialBonus();
    spells = Math.max(1, mod((b[sc.ability] ?? 10) + rb[sc.ability]) + 1);
  }
  return { cantrips: sc.cantripsAtLevel1 || 0, spells };
}

function stepVisible(id) {
  if (id === 'spells') {
    const cls = selClass();
    return !!cls?.spellcasting && cls.spellcasting.startsAt === 1;
  }
  return true;
}
const visibleSteps = () => CREATOR_STEPS.filter((s) => stepVisible(s.id));

function chip(name, value, checked, label, disabled = false, type = 'checkbox') {
  return `<label class="chip ${checked ? 'on' : ''} ${disabled ? 'off' : ''}"><input type="${escapeHtml(type)}" name="${escapeHtml(name)}" value="${escapeHtml(value)}" ${checked ? 'checked' : ''} ${disabled ? 'disabled' : ''}/> ${escapeHtml(label)}</label>`;
}

function stepRace() {
  const o = opt(); const c = C(); const r = selRace(); const s = selSub();
  const cards = o.races.map((x) => {
    const bonus = Object.entries(x.abilityBonuses).map(([a, v]) => `${ABIL_SHORT[a]} ${sgn(v)}`).join(' ') || (x.abilityChoice ? `+${x.abilityChoice.amount} to ${x.abilityChoice.count} of your choice` : '');
    return `<button type="button" class="pick ${x.id === c.raceId ? 'selected' : ''}" data-race="${escapeHtml(x.id)}"><strong>${escapeHtml(x.name)}</strong><span>${escapeHtml(bonus)} · ${x.speed} ft</span></button>`;
  }).join('');
  const subs = r && r.subraces.length > 1 ? `<label>Subrace<select data-field="subraceId"><option value="">Choose…</option>${r.subraces.map((x) => `<option value="${x.id}" ${x.id === c.subraceId ? 'selected' : ''}>${escapeHtml(x.name)}</option>`).join('')}</select></label>` : '';
  const anc = r?.draconicAncestry ? `<label>Draconic ancestry<select data-field="draconicAncestry"><option value="">Choose…</option>${o.draconicAncestries.map((a) => `<option value="${a.id}" ${a.id === c.draconicAncestry ? 'selected' : ''}>${escapeHtml(a.name)} — ${escapeHtml(a.damageType)}</option>`).join('')}</select></label>` : '';
  const ac = r?.abilityChoice ? `<div><label>Pick ${r.abilityChoice.count} abilities for +${r.abilityChoice.amount}</label><div class="chips">${ABIL.map((a) => chip('racialAbility', a, c.racialAbilityChoices.includes(a), abilityLabel(a), r.abilityChoice.exclude.includes(a))).join('')}</div></div>` : '';
  const cantrip = s?.cantripChoiceFromClass ? `<label>Bonus wizard cantrip<select data-field="racialCantrip"><option value="">Choose…</option>${o.wizardCantrips.map((x) => `<option value="${x.id}" ${x.id === c.racialCantrip ? 'selected' : ''} ${c.cantrips.includes(x.id) ? 'disabled' : ''}>${escapeHtml(x.name)}${c.cantrips.includes(x.id) ? ' (already a class cantrip)' : ''}</option>`).join('')}</select></label>` : '';
  const traits = [...(r?.traits || []), ...(s?.traits || [])].map((t) => `<li><strong>${escapeHtml(t.name)}.</strong> ${escapeHtml(t.summary)}</li>`).join('');
  return `<p class="muted">Origin sets your size, speed, and a few innate traits.</p>
    <div class="picks">${cards}</div>
    ${subs}${anc}${ac}${cantrip}
    ${traits ? `<ul class="traits">${traits}</ul>` : ''}`;
}

function stepClass() {
  const o = opt(); const c = C(); const cls = selClass();
  const cards = o.classes.map((x) => `<button type="button" class="pick ${x.id === c.classId ? 'selected' : ''}" data-class="${escapeHtml(x.id)}">
      <strong>${escapeHtml(x.archetype)}</strong><span>${x.archetype !== x.name ? escapeHtml(x.name) + ' · ' : ''}d${x.hitDie} · ${x.primaryAbilities.map((a) => ABIL_SHORT[a]).join('/')}</span></button>`).join('');
  const feats = (cls?.features || []).filter((f) => f.level <= 3).map((f) => `<li><span class="lvl">L${f.level}</span> <strong>${escapeHtml(f.name)}</strong> — ${escapeHtml(f.summary)}</li>`).join('');
  const fs = cls?.fightingStyles.length ? `<label>Fighting style<select data-field="fightingStyle">${cls.fightingStyles.map((f) => `<option value="${f}" ${f === c.fightingStyle ? 'selected' : ''}>${escapeHtml(o.fightingStyles[f] || f)}</option>`).join('')}</select></label>` : '';
  return `<p class="muted">Pick a class. The engine applies the SRD 5e rules for it — hit points, proficiencies, features, and spell slots — automatically.</p>
    <div class="picks">${cards}</div>
    ${cls ? `<div class="card"><p>${escapeHtml(cls.description)}</p>
      <p class="muted">Saves: ${cls.savingThrows.map((a) => escapeHtml(abilityLabel(a))).join(', ')} · Armor: ${escapeHtml(cls.armorProficiencies.join(', ') || 'none')} · Subclass: ${escapeHtml(cls.subclass.name)} (level ${cls.subclass.level})</p>
      <ul class="traits">${feats}</ul></div>` : ''}
    ${fs}`;
}

function stepAbilities() {
  const o = opt(); const c = C(); const rb = racialBonus(); const b = baseScores();
  const tabs = [['standard_array', 'Standard array'], ['point_buy', 'Point buy (27)'], ['roll', 'Roll 4d6']].map(([id, label]) =>
    `<button type="button" class="seg ${c.abilityMethod === id ? 'on' : ''}" data-method="${id}">${label}</button>`).join('');
  let body = '';
  if (c.abilityMethod === 'point_buy') {
    const spent = pointCost();
    body = `<p class="muted">Spent <strong>${spent}</strong> / ${o.abilityMethods.pointBuy.budget}. Scores 8–15 before racial bonuses.</p>
      <div class="abil-grid">${ABIL.map((a) => `<div class="abil"><div class="abil-name">${escapeHtml(abilityLabel(a))}</div>
        <div class="stepper"><button type="button" class="ghost" data-pb="${a}:-1">−</button><span>${c.pointBuy[a]}</span><button type="button" class="ghost" data-pb="${a}:1">+</button></div>
        <div class="muted">${rb[a] ? sgn(rb[a]) + ' → ' : ''}<strong>${c.pointBuy[a] + rb[a]}</strong> (${sgn(mod(c.pointBuy[a] + rb[a]))})</div></div>`).join('')}</div>`;
  } else {
    const rollBtn = c.abilityMethod === 'roll'
      ? `<div class="row"><button type="button" id="roll-abilities" ${c.loading ? 'disabled' : ''}>${c.rollSet ? 'Roll again (logged)' : 'Roll 4d6 drop lowest ×6'}</button>
          ${c.rollSet ? `<span class="muted mono">${c.rollSet.sets.map((s) => `[${s.dice.join(',')}]→${s.total}`).join(' ')}</span>` : ''}</div>`
      : '';
    const ready = c.abilityMethod !== 'roll' || c.rollSet;
    const used = new Set(Object.entries(c.assign).filter(([, v]) => v !== '' && v != null).map(([, v]) => v));
    body = `${rollBtn}${ready ? `<p class="muted">Assign each value once. Values: ${c.pool.join(', ')}</p>
      <div class="abil-grid">${ABIL.map((a) => `<div class="abil"><div class="abil-name">${escapeHtml(abilityLabel(a))}</div>
        <select data-assign="${a}"><option value="">—</option>${c.pool.map((v, i) => `<option value="${i}" ${String(c.assign[a]) === String(i) ? 'selected' : ''} ${used.has(String(i)) && String(c.assign[a]) !== String(i) ? 'disabled' : ''}>${v}</option>`).join('')}</select>
        <div class="muted">${b[a] != null ? `${rb[a] ? sgn(rb[a]) + ' → ' : ''}<strong>${b[a] + rb[a]}</strong> (${sgn(mod(b[a] + rb[a]))})` : '&nbsp;'}</div></div>`).join('')}</div>` : ''}`;
  }
  return `<div class="segs">${tabs}</div>${body}`;
}

function stepBackground() {
  const o = opt(); const c = C(); const bg = selBg();
  const pick = bg?.skillChoice ? `<label>Pick ${bg.skillChoice} skills</label><div class="chips">${o.skills.map((s) => chip('bgSkill', s.id, c.backgroundSkills.includes(s.id), s.label, (selRace()?.skillProficiencies || []).includes(s.id))).join('')}</div>` : '';
  return `<div class="picks">${o.backgrounds.map((b) => `<button type="button" class="pick ${b.id === c.backgroundId ? 'selected' : ''}" data-bg="${escapeHtml(b.id)}"><strong>${escapeHtml(b.name)}</strong><span>${b.skillProficiencies.length ? b.skillProficiencies.map((id) => escapeHtml(skillLabel(id))).join(', ') : 'choose 2 skills'}${b.srd ? ' · SRD' : ''}</span></button>`).join('')}</div>
    ${bg ? `<div class="card"><strong>${escapeHtml(bg.feature.name)}</strong><p class="muted">${escapeHtml(bg.feature.summary)}</p></div>` : ''}
    ${pick}`;
}

function stepSkills() {
  const o = opt(); const c = C(); const cls = selClass(); const r = selRace();
  const granted = grantedSkills();
  const racial = r?.skillChoice ? `<label>${escapeHtml(r.name)}: pick ${r.skillChoice.count}</label><div class="chips">${o.skills.map((s) => chip('raceSkill', s.id, c.racialSkillChoices.includes(s.id), s.label, granted.has(s.id) || c.classSkills.includes(s.id))).join('')}</div>` : '';
  const taken = new Set([...granted, ...c.racialSkillChoices]);
  const clsSkills = `<label>${escapeHtml(cls.archetype)}: pick ${cls.skillChoices.count} (${c.classSkills.length} chosen)</label>
    <div class="chips">${cls.skillChoices.from.map((id) => chip('classSkill', id, c.classSkills.includes(id), skillLabel(id), taken.has(id))).join('')}</div>`;
  const expertise = cls.expertiseAtLevel1 ? `<label>Expertise: pick 2 (doubles proficiency)</label><div class="chips">${[...c.classSkills, ...taken, 'thieves_tools'].filter((v, i, a) => a.indexOf(v) === i).map((id) => chip('expertise', id, c.expertise.includes(id), id === 'thieves_tools' ? "Thieves' tools" : skillLabel(id))).join('')}</div>` : '';
  return `<p class="muted">Already proficient: ${[...granted].map((id) => escapeHtml(skillLabel(id))).join(', ') || 'none'}</p>${racial}${clsSkills}${expertise}`;
}

function stepEquipment() {
  const cls = selClass(); const c = C();
  return `<p class="muted">Always included: ${escapeHtml(cls.equipment.fixed || '—')}</p>
    ${cls.equipment.choices.map((ch) => `<div class="card"><div class="muted">${escapeHtml(ch.label)}</div>
      ${ch.options.map((op) => `<label class="radio"><input type="radio" name="eq-${escapeHtml(ch.id)}" data-eq="${escapeHtml(ch.id)}" value="${escapeHtml(op.id)}" ${c.equipment[ch.id] === op.id ? 'checked' : ''}/> ${escapeHtml(op.label)}</label>`).join('')}</div>`).join('')}`;
}

function stepSpells() {
  const cls = selClass(); const sc = cls.spellcasting; const c = C(); const lim = spellLimits(); const o = opt();
  const always = new Set(sc.alwaysPrepared || []);
  return `<p class="muted">${escapeHtml(o.powersLabel || 'Spells')} use ${escapeHtml(abilityLabel(sc.ability))}. Level 1 slots: ${Object.entries(sc.slotsAtLevel1).map(([l, n]) => `${n}× L${l}`).join(', ') || 'none'}.</p>
    ${lim.cantrips ? `<label>Cantrips: ${c.cantrips.length}/${lim.cantrips}</label><div class="chips">${sc.cantrips.map((s) => chip('cantrip', s.id, c.cantrips.includes(s.id), s.id === c.racialCantrip ? `${s.name} (High Elf bonus)` : s.name, s.id === c.racialCantrip || (!c.cantrips.includes(s.id) && c.cantrips.length >= lim.cantrips))).join('')}</div>` : ''}
    ${lim.spells ? `<label>Level 1 ${sc.style === 'known' ? 'known' : 'prepared'}: ${c.spells.length}/${lim.spells}</label><div class="chips">${sc.level1.filter((s) => !always.has(s.id)).map((s) => chip('spell', s.id, c.spells.includes(s.id), s.name, !c.spells.includes(s.id) && c.spells.length >= lim.spells)).join('')}</div>` : ''}
    ${always.size ? `<p class="muted">Always prepared (${escapeHtml(cls.subclass.name)}): ${[...always].map((id) => escapeHtml(sc.level1.find((s) => s.id === id)?.name || id)).join(', ')}</p>` : ''}
    <details><summary>What do these do?</summary><ul class="traits">${[...sc.cantrips, ...sc.level1].map((s) => `<li><strong>${escapeHtml(s.name)}</strong> — ${escapeHtml(s.summary)}</li>`).join('')}</ul></details>`;
}

function stepDetails() {
  const c = C();
  return `<label>Name<input data-field="name" value="${escapeHtml(c.name)}" placeholder="Character name" maxlength="60"/></label>
    <label>Alignment (optional)<input data-field="alignment" value="${escapeHtml(c.alignment)}" placeholder="Neutral good"/></label>
    <label>Appearance<textarea data-field="appearance" placeholder="Scar over one eye, always in a long coat.">${escapeHtml(c.appearance)}</textarea></label>
    <label>Personality / description<textarea data-field="description" placeholder="Quiet, loyal, terrible at cards.">${escapeHtml(c.description)}</textarea></label>
    <label>Backstory<textarea data-field="backstory" placeholder="Write one, or let the narrator suggest one.">${escapeHtml(c.backstory)}</textarea></label>
    <div class="row"><button type="button" class="secondary" id="suggest-backstory" ${c.backstoryBusy ? 'disabled' : ''}>${c.backstoryBusy ? 'Thinking…' : '✨ Suggest a backstory'}</button></div>`;
}

function stepReview() {
  const c = C(); const r = selRace(); const s = selSub(); const cls = selClass(); const bg = selBg();
  const b = baseScores(); const rb = racialBonus();
  const fin = Object.fromEntries(ABIL.map((a) => [a, (b[a] ?? 0) + rb[a]]));
  const hp = cls.hitDie + mod(fin.con) + (s?.id === 'hill_dwarf' ? 1 : 0) + (cls.id === 'sorcerer' ? 1 : 0);
  return `<div class="card">
    <h3>${escapeHtml(c.name || 'Unnamed')}</h3>
    <p class="muted">${escapeHtml(s?.name || r?.name || '')} ${escapeHtml(cls.archetype)}${cls.archetype !== cls.name ? ' (' + escapeHtml(cls.name) + ')' : ''} · ${escapeHtml(bg?.name || '')}</p>
    <div class="abil-grid">${ABIL.map((a) => `<div class="abil"><div class="abil-name">${ABIL_SHORT[a]}</div><div class="big">${fin[a]}</div><div class="muted">${sgn(mod(fin[a]))}</div></div>`).join('')}</div>
    <p>Hit points at level 1: <strong>${hp}</strong> (d${cls.hitDie} max + CON)</p>
    <p class="muted">Skills: ${[...grantedSkills(), ...c.racialSkillChoices, ...c.classSkills].map((id) => escapeHtml(skillLabel(id))).join(', ')}</p>
    ${c.cantrips.length || c.spells.length ? `<p class="muted">Powers: ${escapeHtml([...c.cantrips, ...c.spells].join(', ').replace(/_/g, ' '))}</p>` : ''}
  </div>
  <p class="muted small">Armor class, attacks and everything else are computed by the rules engine when you create the character.</p>`;
}

function creatorPayload() {
  const c = C(); const r = selRace(); const s = selSub();
  return {
    name: c.name.trim(),
    raceId: c.raceId,
    subraceId: s?.id || undefined,
    classId: c.classId,
    backgroundId: c.backgroundId,
    abilityMethod: c.abilityMethod,
    baseAbilities: baseScores(),
    rollSetId: c.abilityMethod === 'roll' ? c.rollSet?.id : undefined,
    racialAbilityChoices: r?.abilityChoice ? c.racialAbilityChoices : undefined,
    racialSkillChoices: r?.skillChoice ? c.racialSkillChoices : undefined,
    draconicAncestry: c.draconicAncestry || undefined,
    classSkills: c.classSkills,
    backgroundSkills: selBg()?.skillChoice ? c.backgroundSkills : undefined,
    expertise: c.expertise.length ? c.expertise : undefined,
    fightingStyle: selClass()?.fightingStyles.length ? c.fightingStyle : undefined,
    equipment: c.equipment,
    cantrips: c.cantrips,
    spells: c.spells,
    racialCantrip: c.racialCantrip || undefined,
    alignment: c.alignment || undefined,
    appearance: c.appearance || undefined,
    description: c.description || undefined,
    backstory: c.backstory || undefined,
  };
}

function stepProblem(id) {
  const c = C(); const r = selRace(); const cls = selClass(); const bg = selBg();
  if (id === 'race') {
    if (!r) return 'Pick an origin.';
    if (r.subraces.length > 1 && !c.subraceId) return 'Pick a subrace.';
    if (r.draconicAncestry && !c.draconicAncestry) return 'Pick a draconic ancestry.';
    if (r.abilityChoice && c.racialAbilityChoices.length !== r.abilityChoice.count) return `Pick ${r.abilityChoice.count} abilities.`;
    if (selSub()?.cantripChoiceFromClass && !c.racialCantrip) return 'Pick your bonus cantrip.';
    if (selSub()?.cantripChoiceFromClass && c.racialCantrip && c.cantrips.includes(c.racialCantrip)) return 'Your High Elf bonus cantrip is already one of your class cantrips.';
  }
  if (id === 'class' && !cls) return 'Pick a class.';
  if (id === 'abilities') {
    if (c.abilityMethod === 'roll' && !c.rollSet) return 'Roll your scores first.';
    if (c.abilityMethod === 'point_buy' && pointCost() > 27) return 'Over the 27-point budget.';
    if (Object.values(baseScores()).some((v) => v == null)) return 'Assign a value to every ability.';
  }
  if (id === 'background' && bg?.skillChoice && c.backgroundSkills.length !== bg.skillChoice) return `Pick ${bg.skillChoice} background skills.`;
  if (id === 'skills') {
    if (r?.skillChoice && c.racialSkillChoices.length !== r.skillChoice.count) return `Pick ${r.skillChoice.count} origin skills.`;
    if (c.classSkills.length !== cls.skillChoices.count) return `Pick ${cls.skillChoices.count} class skills.`;
    if (cls.expertiseAtLevel1 && c.expertise.length !== 2) return 'Pick 2 expertise choices.';
  }
  if (id === 'spells') {
    const lim = spellLimits();
    if (c.cantrips.length > lim.cantrips) return `Pick at most ${lim.cantrips} cantrips.`;
    if (c.spells.length > lim.spells) return `Pick at most ${lim.spells} level 1 spells.`;
  }
  if (id === 'details' && !c.name.trim()) return 'Give your character a name.';
  return '';
}

function viewCreator() {
  const c = C();
  if (!c?.options) return `<section class="panel"><p class="muted">Loading character options…</p>${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ''}</section>`;
  const steps = visibleSteps();
  if (c.step >= steps.length) c.step = steps.length - 1;
  const step = steps[c.step];
  const body = { race: stepRace, class: stepClass, abilities: stepAbilities, background: stepBackground, skills: stepSkills, equipment: stepEquipment, spells: stepSpells, details: stepDetails, review: stepReview }[step.id]();
  const problem = stepProblem(step.id);
  const last = c.step === steps.length - 1;
  return `<section class="panel creator" id="creator">
    <ol class="stepper-bar">${steps.map((s, i) => `<li class="${i === c.step ? 'on' : i < c.step ? 'done' : ''}" data-step="${i}">${i + 1}. ${s.label}</li>`).join('')}</ol>
    <h2>${escapeHtml(step.label)}</h2>
    <div class="grid">${body}</div>
    ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ''}
    <div class="row nav-row">
      <button type="button" class="secondary" id="creator-back">${c.step === 0 ? 'Cancel' : 'Back'}</button>
      ${last
        ? `<button type="button" id="creator-create" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Creating…' : 'Create character'}</button>`
        : `<button type="button" id="creator-next" ${problem ? 'disabled' : ''}>Next</button>`}
      ${!last ? `<span class="muted" id="creator-problem">${escapeHtml(problem)}</span>` : ''}
    </div>
    <p class="muted small license">${escapeHtml(c.options.license.attribution)}</p>
  </section>`;
}

function toggleIn(arr, v, max) {
  const i = arr.indexOf(v);
  if (i >= 0) arr.splice(i, 1);
  else if (max == null || arr.length < max) arr.push(v);
}

function bindCreator() {
  const root = $('#creator');
  if (!root) return;
  const c = C();
  const rerender = () => render();
  root.querySelectorAll('[data-race]').forEach((b) => b.addEventListener('click', () => {
    c.raceId = b.dataset.race; c.subraceId = ''; c.racialAbilityChoices = []; c.racialSkillChoices = []; c.racialCantrip = ''; c.draconicAncestry = '';
    const raceSkills = selRace()?.skillProficiencies || [];
    c.backgroundSkills = c.backgroundSkills.filter((s) => !raceSkills.includes(s));
    c.classSkills = c.classSkills.filter((s) => !raceSkills.includes(s));
    c.expertise = c.expertise.filter((x) => x === 'thieves_tools' || c.classSkills.includes(x) || c.racialSkillChoices.includes(x) || grantedSkills().has(x));
    rerender();
  }));
  root.querySelectorAll('[data-class]').forEach((b) => b.addEventListener('click', () => { c.classId = b.dataset.class; applyClassDefaults(); rerender(); }));
  root.querySelectorAll('[data-bg]').forEach((b) => b.addEventListener('click', () => { c.backgroundId = b.dataset.bg; c.backgroundSkills = []; c.classSkills = c.classSkills.filter((s) => !(selBg()?.skillProficiencies || []).includes(s)); rerender(); }));
  root.querySelectorAll('[data-field]').forEach((el) => {
    const ev = el.tagName === 'SELECT' ? 'change' : 'input';
    el.addEventListener(ev, () => {
      c[el.dataset.field] = el.value;
      if (el.dataset.field === 'subraceId') { c.racialCantrip = ''; }
      if (el.dataset.field === 'racialCantrip' && c.racialCantrip) c.cantrips = c.cantrips.filter((id) => id !== c.racialCantrip);
      if (el.tagName === 'SELECT') rerender();
      else {
        const msg = stepProblem(visibleSteps()[c.step].id);
        const nb = $('#creator-next'); if (nb) nb.disabled = !!msg;
        const pb = $('#creator-problem'); if (pb) pb.textContent = msg;
      }
    });
  });
  root.querySelectorAll('input[name=racialAbility]').forEach((el) => el.addEventListener('change', () => { toggleIn(c.racialAbilityChoices, el.value, selRace().abilityChoice.count); rerender(); }));
  root.querySelectorAll('input[name=raceSkill]').forEach((el) => el.addEventListener('change', () => { toggleIn(c.racialSkillChoices, el.value, selRace().skillChoice.count); rerender(); }));
  root.querySelectorAll('input[name=bgSkill]').forEach((el) => el.addEventListener('change', () => { toggleIn(c.backgroundSkills, el.value, selBg().skillChoice); c.classSkills = c.classSkills.filter((s) => !c.backgroundSkills.includes(s)); rerender(); }));
  root.querySelectorAll('input[name=classSkill]').forEach((el) => el.addEventListener('change', () => { toggleIn(c.classSkills, el.value, selClass().skillChoices.count); c.expertise = c.expertise.filter((x) => x === 'thieves_tools' || c.classSkills.includes(x) || grantedSkills().has(x)); rerender(); }));
  root.querySelectorAll('input[name=expertise]').forEach((el) => el.addEventListener('change', () => { toggleIn(c.expertise, el.value, 2); rerender(); }));
  root.querySelectorAll('input[name=cantrip]').forEach((el) => el.addEventListener('change', () => { toggleIn(c.cantrips, el.value, spellLimits().cantrips); rerender(); }));
  root.querySelectorAll('input[name=spell]').forEach((el) => el.addEventListener('change', () => { toggleIn(c.spells, el.value, spellLimits().spells); rerender(); }));
  root.querySelectorAll('[data-eq]').forEach((el) => el.addEventListener('change', () => { c.equipment[el.dataset.eq] = el.value; }));
  root.querySelectorAll('[data-method]').forEach((b) => b.addEventListener('click', () => {
    c.abilityMethod = b.dataset.method;
    if (c.abilityMethod === 'standard_array') { c.pool = [...opt().abilityMethods.standardArray]; autoAssign(); }
    if (c.abilityMethod === 'roll') { c.pool = c.rollSet ? [...c.rollSet.values] : []; c.assign = {}; if (c.rollSet) autoAssign(); }
    rerender();
  }));
  root.querySelectorAll('[data-pb]').forEach((b) => b.addEventListener('click', () => {
    const [a, d] = b.dataset.pb.split(':');
    const next = c.pointBuy[a] + Number(d);
    if (next < 8 || next > 15) return;
    const before = c.pointBuy[a]; c.pointBuy[a] = next;
    if (pointCost() > 27) c.pointBuy[a] = before;
    rerender();
  }));
  root.querySelectorAll('[data-assign]').forEach((el) => el.addEventListener('change', () => { c.assign[el.dataset.assign] = el.value; rerender(); }));
  $('#roll-abilities')?.addEventListener('click', async () => {
    c.loading = true; state.error = ''; rerender();
    try {
      const data = await api(`/api/play/games/${store.gameId}/ability-rolls`, { method: 'POST', body: {} });
      c.rollSet = data.rollSet; c.pool = [...data.rollSet.values]; autoAssign();
    } catch (err) { state.error = err.message; }
    finally { c.loading = false; rerender(); }
  });
  root.querySelectorAll('[data-step]').forEach((li) => li.addEventListener('click', () => {
    const i = Number(li.dataset.step);
    if (i < c.step) { c.step = i; state.error = ''; rerender(); }
  }));
  $('#creator-back')?.addEventListener('click', () => {
    state.error = '';
    if (c.step === 0) { state.creator = null; state.view = state.play.game.status === 'lobby' ? 'lobby' : 'game'; }
    else c.step -= 1;
    rerender();
  });
  $('#creator-next')?.addEventListener('click', () => { state.error = ''; c.step += 1; rerender(); window.scrollTo(0, 0); });
  $('#suggest-backstory')?.addEventListener('click', async () => {
    c.backstoryBusy = true; rerender();
    try {
      const data = await api(`/api/play/games/${store.gameId}/backstory`, { method: 'POST', body: { name: c.name, raceId: c.raceId, classId: c.classId, backgroundId: c.backgroundId, notes: c.description } });
      c.backstory = data.backstory;
    } catch (err) { state.error = err.message; }
    finally { c.backstoryBusy = false; rerender(); }
  });
  $('#creator-create')?.addEventListener('click', async () => {
    state.busy = true; state.error = ''; rerender();
    try {
      const data = await api(`/api/play/games/${store.gameId}/characters`, { method: 'POST', body: creatorPayload() });
      state.play = data.state;
      store.rememberCurrent(state.play);
      state.creator = null;
      state.sheetOptions = opt();
      openSheet(data.character.id, data.sheet);
    } catch (err) { state.error = err.message; }
    finally { state.busy = false; render(); }
  });
}

// ------------------------------------------------------------------ sheet

async function openSheet(actorId, sheet) {
  state.sheet = { actorId, data: sheet || null, mode: 'normal', lastRoll: null, levelUp: null };
  state.view = 'sheet';
  render();
  if (!sheet) {
    try {
      const data = await api(`/api/play/games/${store.gameId}/characters/${actorId}/sheet`);
      state.sheet.data = data.sheet;
    } catch (err) { state.error = err.message; }
    render();
  }
}

function canEditSheet() {
  const you = state.play?.you;
  return !!you && (you.actorId === state.sheet?.actorId || you.isHost);
}

function rollBtn(label, req, cls = '') {
  return `<button type="button" class="rollbtn ${cls}" data-roll='${escapeHtml(JSON.stringify(req))}'>${label}</button>`;
}

function viewSheet() {
  const sv = state.sheet;
  const back = `<button type="button" class="secondary" id="sheet-back">← Back to table</button>`;
  if (!sv?.data) return `<section class="panel"><div class="row">${back}</div><p class="muted">Loading sheet…</p>${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ''}</section>`;
  const s = sv.data; const id = s.identity; const edit = canEditSheet();
  const actor = [...(state.play?.party || [])].find((a) => a.id === sv.actorId) || (state.play?.you.actorId === sv.actorId ? state.play.you.character : null);
  const hp = actor?.resources?.hp;
  const R = (label, req, cls) => (edit ? rollBtn(label, req, cls) : `<span class="rollbtn static ${cls || ''}">${label}</span>`);
  const modeSegs = ['disadvantage', 'normal', 'advantage'].map((m) => `<button type="button" class="seg ${sv.mode === m ? 'on' : ''}" data-mode="${m}">${m === 'normal' ? 'Normal' : m === 'advantage' ? 'Adv' : 'Dis'}</button>`).join('');
  const abilities = ABIL.map((a) => {
    const ab = s.abilities[a];
    return `<div class="abil">
      <div class="abil-name">${escapeHtml(ab.label)}</div>
      ${R(`<span class="big">${sgn(ab.modifier)}</span><span class="muted">${ab.score}</span>`, { kind: 'ability', key: a }, 'abil-roll')}
      ${R(`Save ${sgn(ab.save)}${ab.saveProficient ? ' ●' : ''}`, { kind: 'save', key: a }, 'save-roll')}
    </div>`;
  }).join('');
  const skills = s.skills.map((k) => `<li>${R(`<span class="dot">${k.expertise ? '◆' : k.proficient ? '●' : '○'}</span><span class="sk">${escapeHtml(k.label)} <em>${ABIL_SHORT[k.ability]}</em></span><strong>${sgn(k.modifier)}</strong>`, { kind: 'skill', key: k.id }, 'skill-roll')}</li>`).join('');
  const attacks = s.attacks.map((x) => `<div class="attack">
      <div><strong>${escapeHtml(x.name)}</strong>${x.equipped ? '' : ' <span class="muted">(carried)</span>'}<div class="muted small">${escapeHtml([x.range, x.properties.join(', ')].filter(Boolean).join(' · '))}${x.notes.length ? '<br>' + escapeHtml(x.notes.join(' · ')) : ''}</div></div>
      <div class="row">${R(`Hit ${sgn(x.toHit)}`, { kind: 'attack', key: x.id })}${R(`${escapeHtml(x.damage)} ${escapeHtml(x.damageType || '')}`, { kind: 'damage', key: x.id }, 'dmg')}</div>
    </div>`).join('') || '<p class="muted">No attacks.</p>';
  const sc = s.spellcasting;
  const spellRow = (sp) => `<div class="attack">
      <div><strong>${escapeHtml(sp.name)}</strong> <span class="muted small">${sp.level ? 'L' + sp.level : 'cantrip'} · ${escapeHtml(sp.castingTime)} · ${escapeHtml(sp.range)}${sp.concentration ? ' · conc.' : ''}</span><div class="muted small">${escapeHtml(sp.summary)}</div></div>
      <div class="row">${sp.attackBonus != null ? R(`Hit ${sgn(sp.attackBonus)}`, { kind: 'spell_attack', key: sp.id }) : ''}${sp.saveDc != null ? `<span class="tag">DC ${sp.saveDc} ${ABIL_SHORT[sp.saveAbility] || ''}</span>` : ''}${sp.damage ? R(`${escapeHtml(sp.damage)} ${escapeHtml(sp.damageType || '')}`, { kind: 'spell_damage', key: sp.id }, 'dmg') : ''}${sp.heal ? R(`Heal ${escapeHtml(sp.heal)}`, { kind: 'spell_heal', key: sp.id }, 'heal') : ''}</div>
    </div>`;
  const spells = sc ? `<section class="panel"><h3>${escapeHtml(sc.label || 'Spellcasting')}</h3>
      <div class="statrow"><div><span>Save DC</span><strong>${sc.saveDc}</strong></div><div><span>Attack</span><strong>${sgn(sc.attackBonus)}</strong></div>
      ${Object.entries(sc.slots).map(([l, n]) => `<div><span>L${l} slots</span><strong>${n}</strong></div>`).join('')}</div>
      ${sc.cantrips.map(spellRow).join('')}${sc.spells.map(spellRow).join('')}
      ${!sc.cantrips.length && !sc.spells.length ? '<p class="muted">No spells yet.</p>' : ''}</section>` : '';
  const res = s.resources.map((r) => `<li><strong>${escapeHtml(r.name)}</strong> ${r.unlimited ? '∞' : r.max ?? ''}${r.die ? ' · ' + escapeHtml(r.die) : ''} <span class="muted">(${escapeHtml(r.recharge)})</span></li>`).join('');
  const feats = s.features.map((f) => `<li><strong>${escapeHtml(f.name)}</strong> <span class="muted small">${escapeHtml(f.source)}${f.level ? ' ' + f.level : ''}</span><div class="muted small">${escapeHtml(f.summary)}</div></li>`).join('');
  const equipment = s.equipment.map((e) => `<li>${e.quantity > 1 ? e.quantity + '× ' : ''}${escapeHtml(e.name)}${e.equipped ? ' <span class="tag">equipped</span>' : ''}</li>`).join('') || '<li class="muted">Nothing.</li>';
  const last = sv.lastRoll;
  return `<div class="sheet" id="sheet">
    <section class="panel sheet-head">
      <div class="row" style="justify-content:space-between">${back}${edit && s.levelUp ? `<button type="button" id="levelup-open">Level up → ${s.levelUp.nextLevel}</button>` : ''}</div>
      <h2>${escapeHtml(id.name)}</h2>
      <p class="muted">Level ${id.level} ${escapeHtml(id.subrace || id.race)} ${escapeHtml(id.archetype)}${id.archetype !== id.className ? ` (${escapeHtml(id.className)})` : ''}${id.subclass ? ' · ' + escapeHtml(id.subclass) : ''} · ${escapeHtml(id.background)}${id.alignment ? ' · ' + escapeHtml(id.alignment) : ''}</p>
      <div class="statrow">
        <div><span>AC</span><strong>${s.armorClass}</strong></div>
        <div><span>HP</span><strong>${hp ? `${hp.current}/${hp.max ?? s.maxHp}` : s.maxHp}</strong></div>
        <div>${R(`<span>Init</span><strong>${sgn(s.initiative)}</strong>`, { kind: 'initiative' }, 'stat-roll')}</div>
        <div><span>Speed</span><strong>${s.speed}</strong></div>
        <div><span>Prof</span><strong>${sgn(s.proficiencyBonus)}</strong></div>
        <div><span>Passive Perc.</span><strong>${s.passivePerception}</strong></div>
      </div>
      <p class="muted small">${escapeHtml(s.acBreakdown)} · Hit dice ${s.hitDice.total}${escapeHtml(s.hitDice.die)}${s.darkvision ? ` · Darkvision ${s.darkvision} ft` : ''}${s.resistances.length ? ' · Resist ' + escapeHtml(s.resistances.join(', ')) : ''}</p>
      ${s.warnings.length ? `<p class="error small">${escapeHtml(s.warnings.join(' '))}</p>` : ''}
      ${edit ? `<div class="segs mode">${modeSegs}</div><p class="muted small">Tap any number to roll it. Rolls go to the table's dice log.</p>` : `<p class="muted small">Viewing another player's sheet.</p>`}
    </section>
    <section class="panel"><h3>Abilities &amp; saves</h3><div class="abil-grid">${abilities}</div></section>
    <section class="panel"><h3>Attacks${s.attacksPerAction > 1 ? ` <span class="muted small">(${s.attacksPerAction} per Attack action)</span>` : ''}</h3>${attacks}</section>
    ${spells}
    <section class="panel"><h3>Skills</h3><ul class="skills">${skills}</ul></section>
    <section class="panel"><h3>Features &amp; resources</h3>${res ? `<ul class="traits">${res}</ul>` : ''}<details open><summary>Features (${s.features.length})</summary><ul class="traits">${feats}</ul></details></section>
    <section class="panel"><h3>Equipment &amp; proficiencies</h3><ul class="traits">${equipment}</ul>
      <p class="muted small">Armor: ${escapeHtml(s.proficiencies.armor.join(', ') || 'none')} · Weapons: ${escapeHtml(s.proficiencies.weapons.join(', ') || 'none')}${s.proficiencies.tools.length ? ' · Tools: ' + escapeHtml(s.proficiencies.tools.join(', ')) : ''} · Languages: ${escapeHtml(s.proficiencies.languages.join(', '))}</p></section>
    ${id.appearance || id.description || id.backstory ? `<section class="panel"><h3>Story</h3>${id.appearance ? `<p><strong>Appearance.</strong> ${escapeHtml(id.appearance)}</p>` : ''}${id.description ? `<p><strong>Personality.</strong> ${escapeHtml(id.description)}</p>` : ''}${id.backstory ? `<p><strong>Backstory.</strong> ${escapeHtml(id.backstory)}</p>` : ''}</section>` : ''}
    <p class="muted small license">${escapeHtml(s.attribution)}</p>
    ${last ? `<div class="roll-toast ${last.success === false ? 'fail' : last.success ? 'ok' : ''}" id="roll-toast"><div class="muted small">${escapeHtml(last.by || '')}</div><div class="big">${escapeHtml(String(last.total ?? ''))}</div><div>${escapeHtml(last.summary)}</div></div>` : ''}
    ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ''}
  </div>${sv.levelUp ? viewLevelUp() : ''}`;
}

function levelUpProblem() {
  const s = state.sheet?.data; const lu = state.sheet?.levelUp;
  if (!s || !lu || !s.levelUp) return '';
  const p = s.levelUp;
  if (p.asi) {
    const total = Object.values(lu.asi).reduce((a, b) => a + b, 0);
    if (total !== 2) return `Spend exactly 2 Ability Score Improvement points (${total}/2).`;
  }
  if (p.fightingStyle && !lu.fightingStyle) return 'Pick a fighting style.';
  if (p.bonusSkills && lu.bonusSkills.length !== p.bonusSkills) return `Pick ${p.bonusSkills} bonus proficiencies (${lu.bonusSkills.length}/${p.bonusSkills}).`;
  if (p.expertise && lu.expertise.length !== 2) return `Pick 2 skills for Expertise (${lu.expertise.length}/2).`;
  return '';
}

function viewLevelUp() {
  const s = state.sheet.data; const p = s.levelUp; const lu = state.sheet.levelUp;
  const o = state.sheetOptions;
  const cls = o?.classes.find((c) => c.id === s.identity.classId);
  const known = new Set([...(s.spellcasting?.cantrips || []), ...(s.spellcasting?.spells || [])].map((x) => x.id));
  const counted = (s.spellcasting?.spells || []).filter((x) => x.source === 'class').length;
  const newSpellSlots = Math.max(0, p.spellLimit - counted);
  const spellChoices = (cls?.spellcasting?.spellList || []).filter((x) => x.level <= p.maxSpellLevel && !known.has(x.id));
  const cantripChoices = (cls?.spellcasting?.cantrips || []).filter((x) => !known.has(x.id));
  const profs = new Set(s.skills.filter((k) => k.proficient).map((k) => k.id));
  const asiTotal = Object.values(lu.asi).reduce((a, b) => a + b, 0);
  return `<div class="modal-backdrop" id="levelup-modal"><div class="panel modal wide" role="dialog" aria-modal="true">
    <h2>Level ${p.nextLevel}</h2>
    ${p.subclassUnlocked ? `<p>Subclass unlocked: <strong>${escapeHtml(p.subclassUnlocked)}</strong></p>` : ''}
    <ul class="traits">${p.newFeatures.map((f) => `<li><strong>${escapeHtml(f.name)}</strong> — ${escapeHtml(f.summary)}</li>`).join('') || '<li class="muted">No new features this level.</li>'}</ul>
    <label>Hit points</label>
    <div class="segs"><button type="button" class="seg ${lu.hpMethod === 'average' ? 'on' : ''}" data-hp="average">Take ${p.averageHp} + CON</button><button type="button" class="seg ${lu.hpMethod === 'roll' ? 'on' : ''}" data-hp="roll">Roll d${p.hitDie} + CON</button></div>
    ${p.asi ? `<label>Ability Score Improvement: +2 total (${asiTotal}/2, max 20)</label><div class="abil-grid">${ABIL.map((a) => `<div class="abil"><div class="abil-name">${escapeHtml(s.abilities[a].label)} ${s.abilities[a].score}</div><div class="stepper"><button type="button" class="ghost" data-asi="${a}:-1">−</button><span>+${lu.asi[a] || 0}</span><button type="button" class="ghost" data-asi="${a}:1">+</button></div></div>`).join('')}</div>` : ''}
    ${p.fightingStyle ? `<label>Fighting style<select id="lu-style">${p.fightingStyle.map((f) => `<option value="${f}" ${lu.fightingStyle === f ? 'selected' : ''}>${escapeHtml(o?.fightingStyles[f] || f)}</option>`).join('')}</select></label>` : ''}
    ${p.bonusSkills ? `<label>Bonus proficiencies: pick ${p.bonusSkills}</label><div class="chips">${s.skills.filter((k) => !profs.has(k.id)).map((k) => chip('lu-bonus', k.id, lu.bonusSkills.includes(k.id), k.label)).join('')}</div>` : ''}
    ${p.expertise ? `<label>Expertise: pick 2</label><div class="chips">${s.skills.filter((k) => k.proficient && !k.expertise).map((k) => chip('lu-exp', k.id, lu.expertise.includes(k.id), k.label)).join('')}</div>` : ''}
    ${p.newCantrips ? `<label>New cantrips: ${lu.cantrips.length}/${p.newCantrips}</label><div class="chips">${cantripChoices.map((x) => chip('lu-cantrip', x.id, lu.cantrips.includes(x.id), x.name)).join('')}</div>` : ''}
    ${newSpellSlots && spellChoices.length ? `<label>New spells (up to level ${p.maxSpellLevel}): ${lu.spells.length}/${newSpellSlots}</label><div class="chips">${spellChoices.map((x) => chip('lu-spell', x.id, lu.spells.includes(x.id), `${x.name} (L${x.level})`, !lu.spells.includes(x.id) && lu.spells.length >= newSpellSlots)).join('')}</div>` : ''}
    ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ''}
    ${levelUpProblem() ? `<p class="muted" id="levelup-problem">${escapeHtml(levelUpProblem())}</p>` : ''}
    <div class="row"><button type="button" id="levelup-go" ${state.busy || levelUpProblem() ? 'disabled' : ''}>Level up</button><button type="button" class="secondary" id="levelup-cancel">Cancel</button></div>
  </div></div>`;
}

function bindSheet() {
  const root = $('#sheet');
  if (!root) return;
  const sv = state.sheet;
  $('#sheet-back')?.addEventListener('click', () => { if (state.sheet) state.sheet.levelUp = null; state.sheet = null; state.error = ''; state.view = state.play.game.status === 'lobby' ? 'lobby' : 'game'; render(); });
  $('#roll-toast')?.addEventListener('click', () => { sv.lastRoll = null; render(); });
  root.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { sv.mode = b.dataset.mode; render(); }));
  root.querySelectorAll('[data-roll]').forEach((b) => b.addEventListener('click', async () => {
    const req = JSON.parse(b.getAttribute('data-roll'));
    if (['ability', 'save', 'skill', 'initiative', 'attack', 'spell_attack'].includes(req.kind)) req.mode = sv.mode;
    b.disabled = true; state.error = '';
    try {
      const data = await api(`/api/play/games/${store.gameId}/characters/${sv.actorId}/roll`, { method: 'POST', body: req });
      const p = data.roll.payload || {};
      sv.lastRoll = { summary: data.roll.summary, total: p.total, success: p.success, by: 'You' };
      state.play = data.state;
    } catch (err) { state.error = err.message; }
    render();
  }));
  $('#levelup-open')?.addEventListener('click', async () => {
    if (!state.sheetOptions) {
      try { state.sheetOptions = await api(`/api/play/games/${store.gameId}/character-options`); } catch { /* optional */ }
    }
    const p = sv.data.levelUp;
    sv.levelUp = { hpMethod: 'average', asi: {}, fightingStyle: p.fightingStyle?.[0] || '', bonusSkills: [], expertise: [], cantrips: [], spells: [] };
    state.error = '';
    render();
  });
  const lu = sv.levelUp;
  if (!lu) return;
  const p = sv.data.levelUp;
  document.querySelectorAll('[data-hp]').forEach((b) => b.addEventListener('click', () => { lu.hpMethod = b.dataset.hp; render(); }));
  document.querySelectorAll('[data-asi]').forEach((b) => b.addEventListener('click', () => {
    const [a, d] = b.dataset.asi.split(':');
    const cur = lu.asi[a] || 0; const next = cur + Number(d);
    const total = Object.values(lu.asi).reduce((x, y) => x + y, 0) + Number(d);
    if (next < 0 || total > 2 || sv.data.abilities[a].score + next > 20) return;
    if (next === 0) delete lu.asi[a]; else lu.asi[a] = next;
    render();
  }));
  $('#lu-style')?.addEventListener('change', (e) => { lu.fightingStyle = e.target.value; });
  document.querySelectorAll('input[name=lu-bonus]').forEach((el) => el.addEventListener('change', () => { toggleIn(lu.bonusSkills, el.value, p.bonusSkills); render(); }));
  document.querySelectorAll('input[name=lu-exp]').forEach((el) => el.addEventListener('change', () => { toggleIn(lu.expertise, el.value, 2); render(); }));
  document.querySelectorAll('input[name=lu-cantrip]').forEach((el) => el.addEventListener('change', () => { toggleIn(lu.cantrips, el.value, p.newCantrips); render(); }));
  const countedClassSpells = (sv.data.spellcasting?.spells || []).filter((x) => x.source === 'class').length;
  const maxNewSpells = Math.max(0, p.spellLimit - countedClassSpells);
  document.querySelectorAll('input[name=lu-spell]').forEach((el) => el.addEventListener('change', () => { toggleIn(lu.spells, el.value, maxNewSpells); render(); }));
  $('#levelup-cancel')?.addEventListener('click', () => { sv.levelUp = null; state.error = ''; render(); });
  $('#levelup-go')?.addEventListener('click', async () => {
    if (state.busy || levelUpProblem()) return; // ignore double-clicks and incomplete picks
    const body = { hpMethod: lu.hpMethod };
    if (p.asi) body.asi = lu.asi;
    if (p.fightingStyle) body.fightingStyle = lu.fightingStyle;
    if (p.bonusSkills) body.bonusSkills = lu.bonusSkills;
    if (p.expertise) body.expertise = lu.expertise;
    if (lu.cantrips.length) body.cantrips = lu.cantrips;
    if (lu.spells.length) body.spells = lu.spells;
    state.busy = true; state.error = ''; render();
    try {
      const data = await api(`/api/play/games/${store.gameId}/characters/${sv.actorId}/level-up`, { method: 'POST', body });
      sv.data = data.sheet; sv.levelUp = null; state.play = data.state;
      sv.lastRoll = { summary: data.summary, total: `Level ${data.sheet.identity.level}`, by: 'Level up' };
    } catch (err) { state.error = err.message; }
    finally { state.busy = false; render(); }
  });
}

function onRemoteRoll(data) {
  if (state.view !== 'sheet' || !state.sheet) return;
  if (data?.by && data.by === state.play?.you?.displayName) return;
  const p = data?.payload || {};
  state.sheet.lastRoll = { summary: data.summary, total: p.total, success: p.success, by: data.by || 'Table' };
  render();
}

async function refreshOpenSheet() {
  if (state.view !== 'sheet' || !state.sheet?.actorId || state.sheet.levelUp) return;
  try {
    const data = await api(`/api/play/games/${store.gameId}/characters/${state.sheet.actorId}/sheet`);
    state.sheet.data = data.sheet;
  } catch { /* keep the old one */ }
}
