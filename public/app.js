/* Westworld playtest client — vanilla JS, works on phones and laptops. */
const $ = (sel, el = document) => el.querySelector(sel);

const store = {
  get token() { return localStorage.getItem('ww_token'); },
  set token(v) { v ? localStorage.setItem('ww_token', v) : localStorage.removeItem('ww_token'); },
  get gameId() { return localStorage.getItem('ww_game'); },
  set gameId(v) { v ? localStorage.setItem('ww_game', v) : localStorage.removeItem('ww_game'); },
  listCampaigns() {
    try { return JSON.parse(localStorage.getItem('ww_campaigns') || '[]'); }
    catch { return []; }
  },
  rememberCampaign(entry) {
    if (!entry?.gameId || !entry?.token) return;
    const list = this.listCampaigns().filter((c) => c.gameId !== entry.gameId);
    list.unshift({
      gameId: entry.gameId,
      token: entry.token,
      inviteCode: entry.inviteCode || '',
      worldName: entry.worldName || 'Campaign',
      updatedAt: Date.now(),
    });
    localStorage.setItem('ww_campaigns', JSON.stringify(list.slice(0, 24)));
  },
  forgetCampaign(gameId) {
    localStorage.setItem(
      'ww_campaigns',
      JSON.stringify(this.listCampaigns().filter((c) => c.gameId !== gameId)),
    );
  },
  rememberCurrent(play) {
    if (!this.token || !this.gameId || !play?.game) return;
    this.rememberCampaign({
      gameId: this.gameId,
      token: this.token,
      inviteCode: play.game.inviteCode,
      worldName: play.game.worldName,
    });
  },
};

const state = {
  view: 'home',
  templates: [],
  selectedTemplate: 'spy',
  draft: { hostName: '', concept: '', rating: 'teen', joinCode: '', joinName: '' },
  play: null,
  error: '',
  busy: false,
  char: { name: '', roleId: '', method: 'standard_array', stats: {}, backstory: '' },
  intent: '',
  sse: null,
  campaigns: [],
  saveName: '',
  confirm: null,
  creator: null,
  sheet: null,
  sheetOptions: null,
  quickCreate: false,
};

const tableView = () => (state.play?.game?.status === 'lobby' ? 'lobby' : 'game');
const inOverlayView = () => state.view === 'creator' || state.view === 'sheet';

async function api(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.body && !(opts.body instanceof FormData)) headers['content-type'] = 'application/json';
  if (opts.token) headers['x-player-token'] = opts.token;
  else if (store.token) headers['x-player-token'] = store.token;
  const res = await fetch(path, { ...opts, headers, body: opts.body && !(opts.body instanceof FormData) ? JSON.stringify(opts.body) : opts.body });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || data?.error?.code || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return data;
}

function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function formatWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function bar(current, max, ok = false) {
  const cap = max ?? Math.max(current, 1);
  const pct = Math.max(0, Math.min(100, (Number(current) / cap) * 100));
  return `<div class="bar ${ok ? 'ok' : ''}"><span style="width:${pct}%"></span></div>`;
}

function resourceLine(actor) {
  const hp = actor.resources?.hp;
  const bits = Object.entries(actor.resources || {})
    .filter(([k]) => k !== 'hp')
    .slice(0, 6)
    .map(([k, v]) => `${k} ${v.current}${v.max != null ? '/' + v.max : ''}`);
  const hpText = hp ? `${hp.current}${hp.max != null ? '/' + hp.max : ''}` : '?';
  return `<div><strong>HP ${escapeHtml(hpText)}</strong> ${bar(hp?.current ?? 0, hp?.max ?? 10)}</div>
    <p class="muted">${escapeHtml(bits.join(' · '))}</p>`;
}

async function loadTemplates() {
  const data = await api('/api/play/templates');
  state.templates = data.templates;
}

async function loadCampaigns() {
  const stored = store.listCampaigns();
  if (!stored.length) {
    state.campaigns = [];
    return;
  }
  try {
    const data = await api('/api/play/continue', {
      method: 'POST',
      body: { campaigns: stored.map((c) => ({ gameId: c.gameId, token: c.token })) },
    });
    state.campaigns = data.campaigns || [];
    const valid = new Set(state.campaigns.map((c) => c.gameId));
    for (const c of stored) {
      if (!valid.has(c.gameId)) store.forgetCampaign(c.gameId);
    }
    for (const c of state.campaigns) {
      const tok = stored.find((s) => s.gameId === c.gameId);
      if (tok) {
        store.rememberCampaign({
          ...tok,
          inviteCode: c.inviteCode,
          worldName: c.worldName,
        });
      }
    }
  } catch {
    state.campaigns = [];
  }
}

function enterGame(data, token) {
  const play = data.state || data;
  if (token) store.token = token;
  store.gameId = (data.game && data.game.id) || play.game.id;
  store.rememberCurrent(play);
  state.play = play;
  state.view = play.game.status === 'lobby' ? 'lobby' : 'game';
  connectStream();
}

function leaveTable() {
  if (state.sse) { state.sse.close(); state.sse = null; }
  store.rememberCurrent(state.play);
  store.token = '';
  store.gameId = '';
  state.play = null;
  state.confirm = null;
  state.view = 'home';
  state.error = '';
  loadCampaigns().then(render);
}

function connectStream() {
  if (state.sse) { state.sse.close(); state.sse = null; }
  if (!store.gameId || !store.token) return;
  const url = `/api/play/games/${store.gameId}/stream?token=${encodeURIComponent(store.token)}`;
  const es = new EventSource(url);
  state.sse = es;
  es.addEventListener('state', async (ev) => {
    try {
      state.play = JSON.parse(ev.data);
      if (!inOverlayView()) {
        state.view = tableView();
        state.error = '';
      } else if (state.view === 'creator' || state.creator) {
        return; // don't re-render mid-form; the next local action re-renders
      } else {
        await refreshOpenSheet();
      }
      store.rememberCurrent(state.play);
      render({ fromSse: true });
    } catch { /* ignore malformed */ }
  });
  es.addEventListener('roll', (ev) => {
    try { onRemoteRoll(JSON.parse(ev.data)); } catch { /* ignore */ }
  });
  es.onerror = () => {
    es.close();
    state.sse = null;
    setTimeout(async () => {
      if (!store.gameId || !store.token) return;
      try {
        state.play = await api(`/api/play/games/${store.gameId}`);
        if (!inOverlayView()) state.view = tableView();
        store.rememberCurrent(state.play);
        if (state.view !== 'creator') render();
      } catch { /* stay */ }
      connectStream();
    }, 1200);
  };
}

function scrollStory() {
  const box = $('.story');
  if (box) box.scrollTop = box.scrollHeight;
}

function titleForView() {
  if (state.view === 'lobby') return state.play?.game?.worldName || 'Lobby';
  if (state.view === 'game') return state.play?.game?.worldName || 'At the table';
  if (state.view === 'create') return 'Host a game';
  if (state.view === 'join') return 'Join a table';
  if (state.view === 'creator') return 'Create your character';
  if (state.view === 'sheet') return state.sheet?.data?.identity?.name || 'Character sheet';
  return 'Gather your table';
}

function viewConfirm() {
  const c = state.confirm;
  if (!c) return '';
  return `<div class="modal-backdrop" id="confirm-modal">
    <div class="panel modal" role="dialog" aria-modal="true">
      <h2>${escapeHtml(c.title)}</h2>
      <p>${escapeHtml(c.body)}</p>
      <div class="row">
        <button type="button" id="confirm-yes">${escapeHtml(c.okLabel || 'Load save')}</button>
        <button type="button" class="secondary" id="confirm-no">Cancel</button>
      </div>
    </div>
  </div>`;
}

function syncLiveInputs() {
  const intentEl = $('#intent-form textarea[name="intent"]');
  if (intentEl) state.intent = intentEl.value;
  const saveEl = $('#save-form input[name="name"]');
  if (saveEl) state.saveName = saveEl.value;
  const charNameEl = $('#char-form input[name="name"]');
  if (charNameEl) state.char.name = charNameEl.value;
  const charBackstoryEl = $('#char-form textarea[name="backstory"]');
  if (charBackstoryEl) state.char.backstory = charBackstoryEl.value;
  const charRoleEl = $('#char-form select[name="roleId"]');
  if (charRoleEl) state.char.roleId = charRoleEl.value;
  const charMethodEl = $('#char-form select[name="method"]');
  if (charMethodEl) state.char.method = charMethodEl.value;
  document.querySelectorAll('#char-form [data-stat]').forEach((inp) => {
    const key = inp.getAttribute('data-stat');
    if (key) state.char.stats[key] = inp.value === '' ? '' : Number(inp.value);
  });
  const hostNameEl = $('#create-form input[name="hostName"]');
  if (hostNameEl) state.draft.hostName = hostNameEl.value;
  const conceptEl = $('#create-form textarea[name="concept"]');
  if (conceptEl) state.draft.concept = conceptEl.value;
}

function captureFocusState() {
  const active = document.activeElement;
  const view = $('#view');
  let focus = null;
  if (active && view && view.contains(active) && (active.tagName === 'TEXTAREA' || active.tagName === 'INPUT' || active.tagName === 'SELECT')) {
    const form = active.closest('form');
    const name = active.getAttribute('name');
    const dataStat = active.getAttribute('data-stat');
    const dataField = active.getAttribute('data-field');
    let selector = null;
    if (form?.id && name) selector = `#${form.id} ${active.tagName.toLowerCase()}[name="${CSS.escape(name)}"]`;
    else if (form?.id && dataStat) selector = `#${form.id} [data-stat="${CSS.escape(dataStat)}"]`;
    else if (dataField) selector = `[data-field="${CSS.escape(dataField)}"]`;
    if (selector) {
      focus = {
        selector,
        selectionStart: typeof active.selectionStart === 'number' ? active.selectionStart : null,
        selectionEnd: typeof active.selectionEnd === 'number' ? active.selectionEnd : null,
        scrollTop: active.scrollTop || 0,
      };
    }
  }
  const storyBox = $('.story');
  const storyScroll = storyBox
    ? {
        scrollTop: storyBox.scrollTop,
        wasAtBottom: storyBox.scrollHeight - storyBox.scrollTop - storyBox.clientHeight < 48,
      }
    : null;
  return { focus, storyScroll };
}

function restoreFocusState(snap, fromSse) {
  if (snap.storyScroll) {
    const storyBox = $('.story');
    if (storyBox) {
      if (snap.storyScroll.wasAtBottom) storyBox.scrollTop = storyBox.scrollHeight;
      else storyBox.scrollTop = snap.storyScroll.scrollTop;
    }
  } else if (fromSse) {
    scrollStory();
  }
  if (snap.focus) {
    const target = $(snap.focus.selector);
    if (target && !target.disabled) {
      try { target.focus({ preventScroll: true }); } catch { target.focus(); }
      if (snap.focus.selectionStart != null && typeof target.setSelectionRange === 'function') {
        const len = target.value.length;
        try {
          target.setSelectionRange(
            Math.min(snap.focus.selectionStart, len),
            Math.min(snap.focus.selectionEnd ?? snap.focus.selectionStart, len),
          );
        } catch { /* non-text input */ }
      }
      target.scrollTop = snap.focus.scrollTop;
    }
  }
}

function render(opts = {}) {
  syncLiveInputs();
  const snap = captureFocusState();
  $('#title').textContent = titleForView();
  const meta = $('#top-meta');
  if (state.play) {
    meta.classList.remove('hidden');
    const live = !!state.sse && state.sse.readyState !== 2;
    meta.innerHTML = `<div><span class="status-dot ${live ? '' : 'off'}"></span>${escapeHtml(state.play.game.status)} · code <strong>${escapeHtml(state.play.game.inviteCode)}</strong></div>
      <div class="muted">round ${escapeHtml(state.play.game.turnRound)} · ${escapeHtml(state.play.you.displayName)}</div>
      <div class="row" style="justify-content:flex-end;margin-top:6px"><button type="button" class="ghost" id="leave-btn">Leave table</button></div>`;
  } else {
    meta.classList.add('hidden');
    meta.innerHTML = '';
  }
  const v = $('#view');
  if (state.view === 'create') v.innerHTML = viewCreate();
  else if (state.view === 'join') v.innerHTML = viewJoin();
  else if (state.view === 'lobby') v.innerHTML = viewLobby();
  else if (state.view === 'game') v.innerHTML = viewGame();
  else if (state.view === 'creator' && state.play) v.innerHTML = viewCreator();
  else if (state.view === 'sheet' && state.play) v.innerHTML = viewSheet();
  else v.innerHTML = viewHome();
  if (state.confirm) v.insertAdjacentHTML('beforeend', viewConfirm());
  bind();
  bindCreator();
  bindSheet();
  restoreFocusState(snap, !!opts.fromSse);
}

function viewContinue() {
  const rows = state.campaigns || [];
  if (!rows.length) return '';
  return `<section class="panel" id="continue-panel">
    <h2>Continue campaign</h2>
    <p class="muted">Games this browser has joined, with the latest save when one exists.</p>
    <ul class="saves">${rows.map((c) => `
      <li>
        <div>
          <strong>${escapeHtml(c.worldName)}</strong>
          <div class="muted">${escapeHtml(c.status)} · code ${escapeHtml(c.inviteCode)}${c.you?.displayName ? ' · ' + escapeHtml(c.you.displayName) : ''}
            ${c.latestSave
              ? `<br>Latest save: ${escapeHtml(c.latestSave.name)} · ${escapeHtml(formatWhen(c.latestSave.createdAt))}`
              : '<br>No named saves yet — you can still pick up the live game.'}
          </div>
        </div>
        <button type="button" data-continue="${escapeHtml(c.gameId)}">Continue</button>
      </li>`).join('')}
    </ul>
  </section>`;
}

function viewHome() {
  return `<div class="grid two">
    <section class="panel">
      <h2>Host a game</h2>
      <p class="muted">Pick a genre, type a campaign idea, and share a short invite code with 2–6 players.</p>
      <div class="row" style="margin-top:16px">
        <button data-go="create">Create a game</button>
      </div>
    </section>
    <section class="panel">
      <h2>Join a table</h2>
      <p class="muted">Enter the host’s invite code and a display name. No account required.</p>
      <div class="row" style="margin-top:16px">
        <button class="secondary" data-go="join">Join with a code</button>
      </div>
    </section>
  </div>
  ${viewContinue()}`;
}

function viewCreate() {
  const cards = state.templates.map((t) => `
    <div class="genre ${state.selectedTemplate === t.id ? 'selected' : ''}" data-template="${escapeHtml(t.id)}">
      <h3>${escapeHtml(t.name)}</h3>
      <p>${escapeHtml(t.description)}</p>
    </div>`).join('');
  return `<form class="panel grid" id="create-form">
    <label>Your name<input name="hostName" required value="${escapeHtml(state.draft.hostName)}" placeholder="Alex" /></label>
    <div>
      <label>Genre</label>
      <div class="genres">${cards || '<p class="muted">Loading genres…</p>'}</div>
    </div>
    <label>Campaign concept
      <textarea name="concept" required placeholder="A James Bond-style infiltration of a Monte Carlo arms auction.">${escapeHtml(state.draft.concept)}</textarea>
    </label>
    <label>Content rating
      <select name="rating">
        <option value="teen" ${state.draft.rating === 'teen' ? 'selected' : ''}>Teen — tense, not graphic</option>
        <option value="mature" ${state.draft.rating === 'mature' ? 'selected' : ''}>Mature — grittier</option>
      </select>
    </label>
    <div class="row">
      <button type="submit" ${state.busy ? 'disabled' : ''}>${state.busy ? 'Generating…' : 'Generate world'}</button>
      <button type="button" class="secondary" data-go="home">Back</button>
    </div>
    ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ''}
  </form>`;
}

function viewJoin() {
  return `<form class="panel grid" id="join-form" style="max-width:520px">
    <label>Invite code<input name="code" required value="${escapeHtml(state.draft.joinCode)}" placeholder="AB34KX" style="text-transform:uppercase;letter-spacing:.12em" /></label>
    <label>Your name<input name="name" required value="${escapeHtml(state.draft.joinName)}" placeholder="Sam" /></label>
    <div class="row">
      <button type="submit" ${state.busy ? 'disabled' : ''}>Join</button>
      <button type="button" class="secondary" data-go="home">Back</button>
    </div>
    ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ''}
  </form>
  ${viewContinue()}`;
}

function memberList(play) {
  return `<ul class="members">${play.members.map((m) => `<li>
    <span>${escapeHtml(m.displayName)}${m.isHost ? ' <span class="muted">(host)</span>' : ''}</span>
    <span class="muted">${m.characterName ? escapeHtml(m.characterName) : 'choosing a character…'}${m.submitted ? ' · ready' : ''}</span>
  </li>`).join('')}</ul>`;
}

function viewSavesPanel(play) {
  const list = play.saves || [];
  const canLoad = !!play.you?.isHost;
  const items = list.length
    ? list.map((s) => `
      <li>
        <div>
          <strong>${escapeHtml(s.name)}</strong>
          <div class="muted">${escapeHtml(formatWhen(s.createdAt))}${s.createdBy ? ' · ' + escapeHtml(s.createdBy) : ''}${s.kind === 'auto' ? ' · auto' : ''}</div>
        </div>
        ${canLoad
          ? `<button type="button" class="secondary" data-load="${escapeHtml(s.id)}" ${state.busy ? 'disabled' : ''}>Load</button>`
          : `<span class="muted">Host can load</span>`}
      </li>`).join('')
    : '<li class="muted">No saves yet. Make one before a risky moment.</li>';
  return `<section class="panel" id="saves-panel">
    <h2>Saves</h2>
    <form id="save-form" class="grid">
      <label>Save name
        <input name="name" value="${escapeHtml(state.saveName)}" placeholder="Before the vault heist" />
      </label>
      <div class="row">
        <button type="submit" ${state.busy ? 'disabled' : ''}>Save game</button>
      </div>
    </form>
    <ul class="saves">${items}</ul>
    <p class="muted">${canLoad
      ? 'Loading a save rewinds the story, stats, and inventory for everyone at the table.'
      : 'Anyone can save. Only the host can load a save for the whole table.'}</p>
  </section>`;
}

function viewLobby() {
  const play = state.play;
  const you = play.you;
  const tpl = play.template;
  const roles = tpl?.roles || [];
  if (!state.char.roleId && roles[0]) {
    state.char.roleId = roles[0].id;
    applyRoleDefaults(tpl, roles[0]);
  }
  const role = roles.find((r) => r.id === state.char.roleId);
  const stats = (tpl?.stats || []).map((s) => `<label>${escapeHtml(s.name)}
    <input type="number" data-stat="${escapeHtml(s.id)}" value="${escapeHtml(state.char.stats[s.id] ?? s.default)}" min="${escapeHtml(s.min)}" max="${escapeHtml(s.max)}" />
  </label>`).join('');
  const charForm = you.character
    ? `<div class="card yours"><h3>${escapeHtml(you.character.name)}</h3><p class="muted">${escapeHtml(you.sheet ? sheetTagline(you.sheet) : you.character.concept)}</p>${resourceLine(you.character)}
        ${you.sheet ? `<div class="row"><button type="button" data-sheet="${escapeHtml(you.actorId)}">Open character sheet</button></div>` : ''}</div>`
    : !state.quickCreate
    ? `<div class="grid">
        <p class="muted">Build a full character: pick an origin and a class, roll or assign ability scores, choose skills and gear. The engine applies the SRD 5e rules for your class automatically.</p>
        <div class="row"><button type="button" id="open-creator">Create character (step by step)</button>
        <button type="button" class="ghost" id="quick-create">Quick create</button></div>
      </div>`
    : `<form id="char-form" class="grid">
        <p class="muted">Quick create uses the genre's simple stat block (no class sheet). <a href="#" id="full-create">Use the full creator instead</a>.</p>
        <label>Character name<input name="name" required value="${escapeHtml(state.char.name)}" placeholder="Your operative" /></label>
        <label>Role
          <select name="roleId">${roles.map((r) => `<option value="${escapeHtml(r.id)}" ${r.id === state.char.roleId ? 'selected' : ''}>${escapeHtml(r.name)}</option>`).join('')}</select>
        </label>
        <p class="muted">${escapeHtml(role?.description || '')}</p>
        <label>Stats
          <select name="method">
            <option value="standard_array" ${state.char.method === 'standard_array' ? 'selected' : ''}>Standard array ${tpl?.creation?.standardArray ? '(' + tpl.creation.standardArray.join(', ') + ')' : ''}</option>
            <option value="point_buy" ${state.char.method === 'point_buy' ? 'selected' : ''}>Point-buy (budget ${tpl?.creation?.pointBuyBudget ?? 20})</option>
          </select>
        </label>
        <div class="grid two">${stats}</div>
        <label>Backstory (optional)<textarea name="backstory" placeholder="A sentence or two the narrator can use.">${escapeHtml(state.char.backstory)}</textarea></label>
        <button type="submit" ${state.busy ? 'disabled' : ''}>Create character</button>
      </form>`;
  return `<div class="grid game">
    <section class="panel">
      <p class="muted">Share this code</p>
      <div class="invite">${escapeHtml(play.game.inviteCode)}</div>
      <p class="muted">${escapeHtml(play.game.settingSummary || '')}</p>
      <h3 style="margin:16px 0 8px">Players</h3>
      ${memberList(play)}
      ${you.isHost ? `<div class="row" style="margin-top:16px"><button id="start-btn" ${state.busy ? 'disabled' : ''}>Start the game</button></div>` : `<p class="muted" style="margin-top:16px">Waiting for the host to start.</p>`}
      ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ''}
    </section>
    <div class="grid">
      <section class="panel">
        <h2>Your character</h2>
        ${charForm}
      </section>
      ${viewSavesPanel(play)}
    </div>
  </div>`;
}

function viewGame() {
  const play = state.play;
  const story = (play.story || []).map((b) => `<article class="beat ${escapeHtml(b.kind)}">
    <div class="who">${escapeHtml(b.speaker || b.kind)}</div>
    <div>${escapeHtml(b.text)}</div>
  </article>`).join('') || '<p class="muted">The story will appear here.</p>';
  const party = (play.party || []).map((a) => `<div class="card ${a.id === play.you.actorId ? 'yours' : ''}">
    <div class="row" style="justify-content:space-between"><strong>${escapeHtml(a.name)}</strong>${play.sheets?.[a.id] ? `<button type="button" class="ghost small-btn" data-sheet="${escapeHtml(a.id)}">Sheet</button>` : ''}</div>
    <div class="muted">${play.sheets?.[a.id] ? escapeHtml(`Level ${play.sheets[a.id].level} ${play.sheets[a.id].race} ${play.sheets[a.id].archetype} · AC ${play.sheets[a.id].armorClass}`) : escapeHtml(a.concept || a.kind)}</div>
    ${resourceLine(a)}
    <div class="muted">${(a.conditions || []).map((c) => escapeHtml(c.conditionId)).join(', ')}</div>
  </div>`).join('');
  const foes = (play.opponents || []).map((a) => `<div class="card">
    <strong>${escapeHtml(a.name)}</strong>
    ${resourceLine(a)}
    <div class="muted">${(a.conditions || []).map((c) => escapeHtml(c.conditionId)).join(', ') || 'visible in this scene'}</div>
  </div>`).join('') || '<p class="muted">No opponents in the open yet.</p>';
  const you = play.you.character;
  const inv = (you?.inventory || []).map((i) => `${i.quantity > 1 ? escapeHtml(i.quantity) + '× ' : ''}${escapeHtml(i.item.name)}${i.equipped ? ' (equipped)' : ''}`).join('<br>') || 'Empty pockets.';
  const rolls = (play.rolls || []).slice(-12).map((r) => `<div class="beat roll">${escapeHtml(r.summary)}</div>`).join('') || '<p class="muted">Rolls will land here.</p>';
  const waiting = play.waitingOn?.length ? `Waiting on ${play.waitingOn.join(', ')}` : 'Everyone has submitted.';
  return `<div class="grid game">
    <section class="panel">
      <h2>Story</h2>
      <div class="story">${story}</div>
      <form id="intent-form" class="grid" style="margin-top:12px">
        <label>What does ${escapeHtml(you?.name || 'your character')} do?
          <textarea name="intent" ${you ? '' : 'disabled'} placeholder="I take the side door and watch the balcony.">${escapeHtml(state.intent)}</textarea>
        </label>
        <div class="row">
          <button type="submit" ${state.busy || !you ? 'disabled' : ''}>Submit action</button>
          ${play.you.isHost ? `<button type="button" class="secondary" id="resolve-btn" ${state.busy ? 'disabled' : ''}>Resolve turn</button>` : ''}
        </div>
        <p class="muted">${escapeHtml(waiting)}</p>
        ${state.error ? `<p class="error">${escapeHtml(state.error)}</p>` : ''}
      </form>
    </section>
    <div class="grid">
      <section class="panel"><h2>Party</h2><div class="grid">${party}</div></section>
      <section class="panel"><h2>Opponents</h2><div class="grid">${foes}</div></section>
      <section class="panel">
        <h2>Your sheet</h2>
        ${you && play.you.sheet ? miniSheet(play.you.sheet, you) : ''}
        ${you && !play.you.sheet ? `<div class="card yours"><strong>${escapeHtml(you.name)}</strong>
          <p class="muted">${escapeHtml(Object.entries(you.stats).map(([k,v]) => k + ' ' + v).join(' · '))}</p>
          ${resourceLine(you)}
          <h3 style="margin:10px 0 6px">Inventory</h3>
          <div>${inv}</div>
        </div>` : ''}
        ${!you ? `<p class="muted">No character yet.</p><div class="row"><button type="button" id="open-creator">Create character</button></div>` : ''}
      </section>
      ${viewSavesPanel(play)}
      <section class="panel"><h2>Dice</h2>${rolls}</section>
    </div>
  </div>`;
}

function sheetTagline(sh) {
  const id = sh.identity;
  return `Level ${id.level} ${id.subrace || id.race} ${id.archetype}${id.archetype !== id.className ? ' (' + id.className + ')' : ''} · AC ${sh.armorClass} · HP ${sh.maxHp}`;
}

function miniSheet(sh, actor) {
  const top = sh.skills.filter((k) => k.proficient).slice(0, 6).map((k) => `${k.label} ${k.modifier >= 0 ? '+' : ''}${k.modifier}`).join(' · ');
  const atk = sh.attacks[0];
  return `<div class="card yours"><div class="row" style="justify-content:space-between"><strong>${escapeHtml(actor.name)}</strong><button type="button" class="small-btn" data-sheet="${escapeHtml(actor.id)}">Full sheet</button></div>
    <p class="muted">${escapeHtml(sheetTagline(sh))}</p>
    ${resourceLine(actor)}
    <div class="mini-abil">${['str','dex','con','int','wis','cha'].map((a) => `<div><span>${escapeHtml(sh.abilities[a].label.slice(0, 3).toUpperCase())}</span><strong>${sh.abilities[a].modifier >= 0 ? '+' : ''}${sh.abilities[a].modifier}</strong></div>`).join('')}</div>
    <p class="muted small">${escapeHtml(top)}</p>
    ${atk ? `<p class="small">${escapeHtml(atk.name)}: ${atk.toHit >= 0 ? '+' : ''}${atk.toHit} to hit, ${escapeHtml(atk.damage)} ${escapeHtml(atk.damageType || '')}</p>` : ''}
  </div>`;
}

function applyRoleDefaults(tpl, role) {
  if (!tpl || !role) return;
  if (state.char.method === 'standard_array' && role.recommendedStats) {
    state.char.stats = { ...role.recommendedStats };
  } else if (!Object.keys(state.char.stats).length) {
    state.char.stats = Object.fromEntries((tpl.stats || []).map((s) => [s.id, s.default]));
  }
}

function bind() {
  document.querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
    state.error = '';
    state.view = b.getAttribute('data-go');
    render();
  }));
  document.querySelectorAll('[data-template]').forEach((el) => el.addEventListener('click', () => {
    state.selectedTemplate = el.getAttribute('data-template');
    render();
  }));
  $('#leave-btn')?.addEventListener('click', leaveTable);
  document.querySelectorAll('#open-creator').forEach((b) => b.addEventListener('click', openCreator));
  $('#quick-create')?.addEventListener('click', () => { state.quickCreate = true; render(); });
  $('#full-create')?.addEventListener('click', (e) => { e.preventDefault(); state.quickCreate = false; render(); });
  document.querySelectorAll('[data-sheet]').forEach((b) => b.addEventListener('click', () => openSheet(b.getAttribute('data-sheet'))));
  document.querySelectorAll('[data-continue]').forEach((btn) => btn.addEventListener('click', async () => {
    const gameId = btn.getAttribute('data-continue');
    const remembered = store.listCampaigns().find((c) => c.gameId === gameId);
    if (!remembered) return;
    state.busy = true; state.error = ''; render();
    try {
      const playState = await api(`/api/play/games/${gameId}`, { token: remembered.token });
      enterGame({ state: playState, game: playState.game }, remembered.token);
    } catch (err) {
      state.error = err.message;
      store.forgetCampaign(gameId);
      await loadCampaigns();
    } finally { state.busy = false; render(); }
  }));
  const saveForm = $('#save-form');
  if (saveForm) {
    saveForm.querySelector('input[name="name"]')?.addEventListener('input', (e) => {
      state.saveName = e.target.value;
    });
    saveForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = String(new FormData(saveForm).get('name') || '');
    state.saveName = name;
    state.busy = true; state.error = ''; render();
    try {
      const data = await api(`/api/play/games/${store.gameId}/saves`, { method: 'POST', body: { name } });
      state.play = data.state;
      state.saveName = '';
    } catch (err) { state.error = err.message; }
    finally { state.busy = false; render(); }
    });
  }
  document.querySelectorAll('[data-load]').forEach((btn) => btn.addEventListener('click', () => {
    const saveId = btn.getAttribute('data-load');
    const save = (state.play?.saves || []).find((s) => s.id === saveId);
    state.confirm = {
      saveId,
      title: `Load “${save?.name || 'this save'}”?`,
      body: 'This rewinds the story, everyone’s stats, and inventory back to that point. You can still load a later save afterward.',
      okLabel: 'Load save',
    };
    render();
  }));
  $('#confirm-no')?.addEventListener('click', () => { state.confirm = null; render(); });
  $('#confirm-yes')?.addEventListener('click', async () => {
    const saveId = state.confirm?.saveId;
    state.confirm = null;
    if (!saveId) { render(); return; }
    state.busy = true; state.error = ''; render();
    try {
      const data = await api(`/api/play/games/${store.gameId}/saves/${saveId}/restore`, { method: 'POST', body: {} });
      state.play = data.state;
      state.view = state.play.game.status === 'lobby' ? 'lobby' : 'game';
    } catch (err) { state.error = err.message; }
    finally { state.busy = false; render(); scrollStory(); }
  });
  const create = $('#create-form');
  if (create) create.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(create);
    state.draft.hostName = fd.get('hostName');
    state.draft.concept = fd.get('concept');
    state.draft.rating = fd.get('rating');
    state.busy = true; state.error = ''; render();
    try {
      const data = await api('/api/play/games', {
        method: 'POST',
        body: {
          templateId: state.selectedTemplate,
          concept: state.draft.concept,
          hostName: state.draft.hostName,
          contentRating: state.draft.rating,
        },
      });
      enterGame(data, data.token);
    } catch (err) {
      state.error = err.message;
    } finally { state.busy = false; render(); }
  });
  const join = $('#join-form');
  if (join) join.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(join);
    state.busy = true; state.error = ''; render();
    try {
      const data = await api('/api/play/games/join', {
        method: 'POST',
        body: { inviteCode: String(fd.get('code') || '').toUpperCase(), displayName: fd.get('name') },
      });
      enterGame(data, data.token);
    } catch (err) {
      state.error = err.message;
    } finally { state.busy = false; render(); }
  });
  const charForm = $('#char-form');
  if (charForm) {
    charForm.querySelector('input[name="name"]')?.addEventListener('input', (e) => { state.char.name = e.target.value; });
    charForm.querySelector('textarea[name="backstory"]')?.addEventListener('input', (e) => { state.char.backstory = e.target.value; });
    charForm.querySelectorAll('[data-stat]').forEach((inp) => {
      const syncStat = () => {
        const key = inp.getAttribute('data-stat');
        if (key) state.char.stats[key] = inp.value === '' ? '' : Number(inp.value);
      };
      inp.addEventListener('input', syncStat);
      inp.addEventListener('change', syncStat);
    });
    charForm.querySelector('[name=roleId]')?.addEventListener('change', (e) => {
      state.char.roleId = e.target.value;
      const role = state.play.template.roles.find((r) => r.id === state.char.roleId);
      applyRoleDefaults(state.play.template, role);
      render();
    });
    charForm.querySelector('[name=method]')?.addEventListener('change', (e) => {
      state.char.method = e.target.value;
    });
    charForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(charForm);
      state.char.name = fd.get('name');
      state.char.roleId = fd.get('roleId');
      state.char.method = fd.get('method');
      state.char.backstory = fd.get('backstory');
      charForm.querySelectorAll('[data-stat]').forEach((inp) => {
        state.char.stats[inp.getAttribute('data-stat')] = Number(inp.value);
      });
      state.busy = true; state.error = ''; render();
      try {
        const data = await api(`/api/play/games/${store.gameId}/character`, {
          method: 'POST',
          body: state.char,
        });
        state.play = data.state;
        store.rememberCurrent(state.play);
      } catch (err) {
        state.error = err.message;
      } finally { state.busy = false; render(); }
    });
  }
  $('#start-btn')?.addEventListener('click', async () => {
    state.busy = true; state.error = ''; render();
    try {
      const data = await api(`/api/play/games/${store.gameId}/start`, { method: 'POST', body: {} });
      state.play = data.state;
      state.view = 'game';
    } catch (err) { state.error = err.message; }
    finally { state.busy = false; render(); scrollStory(); }
  });
  const intent = $('#intent-form');
  if (intent) {
    intent.querySelector('textarea[name="intent"]')?.addEventListener('input', (e) => {
      state.intent = e.target.value;
    });
    intent.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = new FormData(intent).get('intent');
    state.intent = text;
    state.busy = true; state.error = ''; render();
    try {
      const data = await api(`/api/play/games/${store.gameId}/intent`, { method: 'POST', body: { text } });
      state.play = data.state;
      state.intent = '';
    } catch (err) { state.error = err.message; }
    finally { state.busy = false; render(); scrollStory(); }
    });
  }
  $('#resolve-btn')?.addEventListener('click', async () => {
    state.busy = true; state.error = ''; render();
    try {
      const data = await api(`/api/play/games/${store.gameId}/resolve`, { method: 'POST', body: {} });
      state.play = data.state;
    } catch (err) { state.error = err.message; }
    finally { state.busy = false; render(); scrollStory(); }
  });
}

async function boot() {
  try { await loadTemplates(); } catch (err) { state.error = err.message; }
  await loadCampaigns();
  if (store.token && store.gameId) {
    try {
      state.play = await api(`/api/play/games/${store.gameId}`);
      state.view = state.play.game.status === 'lobby' ? 'lobby' : 'game';
      store.rememberCurrent(state.play);
      connectStream();
    } catch {
      store.token = '';
      store.gameId = '';
    }
  }
  render();
}

boot();
