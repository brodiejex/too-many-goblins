// Too Many Goblins — screens for playing on one device or online.
// The rules live in rules.js, the computer heroes in bots.js and the
// connections in online.js; this file draws the game and reacts to clicks.
//
// Modes:
//   local  — everyone shares this device
//   host   — this browser runs the real game and sends everyone the board
//   client — this browser shows the board the host sends and sends back moves
//
// Nothing in this game is secret, so every device sees the whole board. Only
// the hero whose turn it is can act, from the device that plays them.

(function () {
  'use strict';

  const app = document.getElementById('app');
  const overlay = document.getElementById('overlay');
  const rulesLayer = document.getElementById('rules-layer');
  const BOT_DELAY = 1600;           // ms between a computer hero's actions, slow enough to follow
  const MAX_SEATS = 4;
  const BOT_NAMES = ['Grimbold', 'Elowen', 'Thrak', 'Pip', 'Morwen', 'Bramble'];
  const MAP = TMG.MAP;
  const HEROES = TMG.HEROES;

  let mode = 'local';
  let game = null;     // local/host: the real game state; client: the host's copy of it
  let ui = {};         // what this screen is showing
  let botTimer = null;
  let undoStack = [];  // local/host: snapshots from earlier in the current hero's turn
  let difficulty = storageGet('goblins.difficulty') || 'normal';

  // Online only
  let net = null;      // connection from online.js
  let me = null;       // this device's seat number
  let roomCode = '';
  let lobby = [];      // host: seats with connections; client: public seat list from the host
  let lastJoin = null;
  let hostUndo = false; // client: whether the host says the current turn can be undone

  // ---------- Small helpers ----------

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const place = (id) => esc(MAP[id].name);
  const nameOf = (i) => esc(game.players[i].name);
  const heroOf = (i) => HEROES[game.players[i].hero];
  const isHost = () => mode === 'host';
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const stopTimers = () => { clearTimeout(botTimer); };

  function storageGet(key) {
    try { return localStorage.getItem(key); } catch (e) { return null; }
  }
  function storageSet(key, value) {
    try { localStorage.setItem(key, value); } catch (e) { /* storage unavailable */ }
  }

  // Lets the host recognize this browser when it reconnects to a room.
  function deviceId() {
    let id = storageGet('goblins.deviceId');
    if (!id) {
      id = Math.random().toString(36).slice(2, 12);
      storageSet('goblins.deviceId', id);
    }
    return id;
  }

  // Can this device take actions for seat i?
  function controls(i) {
    if (!game || game.players[i].isBot) return false;
    if (mode === 'local') return true;
    return i === me;
  }

  function showOverlay(html) {
    overlay.innerHTML = `<div class="panel">${html}</div>`;
    overlay.classList.remove('hidden');
  }
  function hideOverlay() {
    ui.reportOpen = false;
    overlay.classList.add('hidden');
    overlay.innerHTML = '';
  }

  // Redraw the current screen for whichever mode we're in.
  function rerender() {
    if (mode === 'local') update();
    else if (isHost()) hostTick();
    else renderOnline();
  }

  // ---------- Doing actions (and undoing them) ----------

  function snapshot() {
    const { random, ...rest } = game;
    return JSON.stringify(rest);
  }
  function restore(saved) {
    const random = game.random;
    game = Object.assign(JSON.parse(saved), { random });
  }

  // Apply a move for a seat on the real game (local or host). Hero actions
  // never reveal anything hidden, so they can be undone until the turn ends.
  function runAction(seat, action) {
    if (action.type === 'undo') {
      if (seat !== game.turn || !undoStack.length) throw new Error('Nothing to undo.');
      restore(undoStack.pop());
      return;
    }
    const before = snapshot();
    const turnBefore = game.turnNumber;
    TMG.applyAction(game, seat, action);
    if (game.phase === 'actions' && game.turnNumber === turnBefore) undoStack.push(before);
    else undoStack = [];
  }

  // A click on this device. Local and host apply it here; a client sends it to the host.
  function act(action) {
    ui.message = '';
    if (mode === 'client') return net.send({ t: 'action', action });
    try {
      runAction(game.turn, action);
    } catch (e) {
      ui.message = e.message;
    }
    rerender();
  }

  const canUndo = () => (mode === 'client' ? hostUndo : undoStack.length > 0);

  // Computer heroes take one action at a time so people can follow along.
  // They wait while the goblins' report is open on this device.
  function scheduleBot() {
    clearTimeout(botTimer);
    if (!game || game.phase !== 'actions' || !game.players[game.turn].isBot || ui.reportOpen) return;
    botTimer = setTimeout(() => {
      try {
        runAction(game.turn, Bots.chooseAction(game));
      } catch (e) {
        runAction(game.turn, { type: 'endTurn' });
      }
      rerender();
    }, BOT_DELAY);
  }

  // ---------- Title ----------

  function renderTitle(note = '') {
    leaveOnline();
    hideOverlay();
    app.innerHTML = `
      <div class="setup">
        <div class="logo-art">👺👺👺</div>
        <h1 class="logo">Too Many Goblins</h1>
        <p class="tagline">Goblins are pouring out of four warrens. Team up, bonk them back, and collapse every warren before the kingdom is overrun.</p>
        ${note ? `<p class="error">${esc(note)}</p>` : ''}
        <div class="menu">
          <button class="primary big" id="m-local">🎲 Play on this device</button>
          <button class="secondary big" id="m-host">🏰 Host an online game</button>
          <button class="secondary big" id="m-join">🚪 Join an online game</button>
        </div>
        <button class="link" data-rules>How to play</button>
        <a class="home-link" href="https://brodiegames.netlify.app/">🌙 Back to Game Night</a>
      </div>`;
    document.getElementById('m-local').addEventListener('click', () => renderSetup());
    document.getElementById('m-host').addEventListener('click', () => renderHostStart());
    document.getElementById('m-join').addEventListener('click', () => renderJoin());
    app.querySelector('[data-rules]').addEventListener('click', showRules);
  }

  // ---------- Choosing heroes (shared by local setup and the online room) ----------

  // A dropdown of heroes; ones another seat already has are greyed out.
  function heroSelect(attr, chosen, taken, disabled = false) {
    return `<select ${attr} ${disabled ? 'disabled' : ''} aria-label="Hero">
      ${Object.entries(HEROES).map(([key, h]) => `
        <option value="${key}" ${key === chosen ? 'selected' : ''} ${key !== chosen && taken.includes(key) ? 'disabled' : ''}>
          ${h.icon} ${h.name}</option>`).join('')}
    </select>`;
  }
  const heroPower = (key) => `<div class="power">${HEROES[key].icon} <b>${HEROES[key].name}:</b> ${esc(HEROES[key].power)}</div>`;

  function freeHero(list) {
    const used = list.map((s) => s.hero);
    return Bots.PICK_ORDER.find((h) => !used.includes(h));
  }
  function freeBotName(list) {
    const used = new Set(list.map((s) => s.name));
    return BOT_NAMES.find((n) => !used.has(n)) || 'Bot';
  }

  function difficultyPicker(disabled = false) {
    return `<div><div class="difficulty">
      ${Object.entries(TMG.DIFFICULTY).map(([key, d]) => `
        <button class="${key === difficulty ? 'chosen' : ''}" data-diff="${key}" ${disabled ? 'disabled' : ''}>${d.name}</button>`).join('')}
    </div></div>`;
  }

  // ---------- Local setup ----------

  function loadSeats() {
    try {
      const saved = JSON.parse(storageGet('goblins.seats'));
      if (Array.isArray(saved) && saved.length >= 1 && saved.length <= MAX_SEATS &&
          saved.every((s) => HEROES[s.hero])) return saved;
    } catch (e) { /* ignore */ }
    return [{ name: 'Player 1', isBot: false, hero: 'knight' }, { name: 'Player 2', isBot: false, hero: 'bard' }];
  }

  let seats = loadSeats();

  function renderSetup(error = '') {
    stopTimers();
    hideOverlay();
    mode = 'local';
    game = null;
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">👺 Too Many Goblins</h1>
        <h2>Play on this device</h2>
        <div class="row">
          <button class="secondary" id="solo">🧍 Solo: play 2 heroes yourself</button>
        </div>
        <div class="seats">
          ${seats.map((s, i) => `
            <div class="seat-card">
              <div class="seat">
                <input data-name="${i}" value="${esc(s.name)}" maxlength="16" aria-label="Player ${i + 1} name">
                <button class="toggle ${s.isBot ? 'bot' : ''}" data-toggle="${i}" title="Click to change">${s.isBot ? '🤖 Computer' : '🙂 Person'}</button>
                <button class="icon-btn" data-remove="${i}" ${seats.length <= 1 ? 'disabled' : ''} aria-label="Remove">✕</button>
              </div>
              <div class="seat">
                ${heroSelect(`data-hero="${i}"`, s.hero, seats.filter((o) => o !== s).map((o) => o.hero))}
              </div>
              ${heroPower(s.hero)}
            </div>`).join('')}
        </div>
        <div class="row">
          <button class="secondary" data-add="human" ${seats.length >= MAX_SEATS ? 'disabled' : ''}>+ Person</button>
          <button class="secondary" data-add="bot" ${seats.length >= MAX_SEATS ? 'disabled' : ''}>+ Computer</button>
        </div>
        <p class="small">1 to 4 heroes. Playing alone? Take 2 heroes and play both.</p>
        <h3>Difficulty</h3>
        ${difficultyPicker()}
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
        <button class="primary big" id="start">Defend the Kingdom!</button>
        <button class="link" id="back">← Back</button>
      </div>`;

    app.querySelectorAll('[data-name]').forEach((el) => el.addEventListener('input', () => { seats[+el.dataset.name].name = el.value; }));
    app.querySelectorAll('[data-toggle]').forEach((el) => el.addEventListener('click', () => {
      const s = seats[+el.dataset.toggle];
      s.isBot = !s.isBot;
      if (s.isBot && /^Player \d$/.test(s.name)) s.name = freeBotName(seats);
      renderSetup();
    }));
    app.querySelectorAll('[data-hero]').forEach((el) => el.addEventListener('change', () => {
      seats[+el.dataset.hero].hero = el.value;
      renderSetup();
    }));
    app.querySelectorAll('[data-remove]').forEach((el) => el.addEventListener('click', () => { seats.splice(+el.dataset.remove, 1); renderSetup(); }));
    app.querySelectorAll('[data-add]').forEach((el) => el.addEventListener('click', () => {
      const bot = el.dataset.add === 'bot';
      seats.push({ name: bot ? freeBotName(seats) : `Player ${seats.length + 1}`, isBot: bot, hero: freeHero(seats) });
      renderSetup();
    }));
    app.querySelectorAll('[data-diff]').forEach((el) => el.addEventListener('click', () => {
      difficulty = el.dataset.diff;
      storageSet('goblins.difficulty', difficulty);
      renderSetup();
    }));
    document.getElementById('solo').addEventListener('click', () => {
      const name = (seats.find((s) => !s.isBot) || {}).name || 'You';
      seats = [{ name, isBot: false, hero: 'knight' }, { name, isBot: false, hero: 'bard' }];
      renderSetup();
    });
    document.getElementById('start').addEventListener('click', startLocalGame);
    document.getElementById('back').addEventListener('click', () => renderTitle());
  }

  function startLocalGame() {
    seats.forEach((s, i) => { s.name = s.name.trim() || (s.isBot ? 'Bot' : `Player ${i + 1}`); });
    if (!seats.some((s) => !s.isBot)) return renderSetup('At least one person needs to play.');
    storageSet('goblins.seats', JSON.stringify(seats));
    mode = 'local';
    try {
      game = TMG.createGame({ players: seats, difficulty });
    } catch (e) {
      return renderSetup(e.message);
    }
    newGameUi();
    update();
  }

  function newGameUi() {
    hideOverlay();
    undoStack = [];
    ui = { message: '', reportSeen: -1, reports: [], selected: null, reportOpen: false };
  }

  function update() {
    renderGame();
    scheduleBot();
  }

  // ---------- The board ----------

  function renderGame() {
    if (!game) return;
    const p = game.players[game.turn];
    const mine = game.phase === 'actions' && controls(game.turn);
    const targets = mine ? TMG.moveTargets(game) : [];
    app.innerHTML = `
      <div class="game">
        ${topBar()}
        <div class="board">
          <div class="map-wrap">
            ${mapSvg(targets)}
            ${territoryInfo()}
          </div>
          <aside class="side">
            ${turnPanel(p, mine, targets)}
            ${heroesPanel()}
            ${recentPanel()}
          </aside>
        </div>
      </div>`;

    app.querySelectorAll('[data-terr]').forEach((el) => el.addEventListener('click', () => {
      const id = el.dataset.terr;
      if (targets.includes(id)) return act({ type: 'move', to: id });
      ui.selected = ui.selected === id ? null : id;
      renderGame();
    }));
    app.querySelectorAll('[data-act]').forEach((el) => el.addEventListener('click', () => act(JSON.parse(el.dataset.act))));
    app.querySelectorAll('[data-rules]').forEach((el) => el.addEventListener('click', showRules));
    app.querySelectorAll('[data-results]').forEach((el) => el.addEventListener('click', () => { ui.lookingAtBoard = false; renderGameOver(); }));
    app.querySelectorAll('[data-takeover]').forEach((el) => el.addEventListener('click', () => takeOver(+el.dataset.takeover)));
    app.querySelectorAll('[data-giveback]').forEach((el) => el.addEventListener('click', () => giveBack(+el.dataset.giveback)));
    document.getElementById('quit').addEventListener('click', () => {
      if (game.phase === 'gameOver' || confirm('Leave this game?')) {
        if (mode === 'local') renderSetup();
        else renderTitle();
      }
    });

    maybeShowReport();
  }

  function topBar() {
    const d = TMG.DIFFICULTY[game.difficulty];
    const hearts = Array.from({ length: TMG.GATE_STRENGTH }, (_, i) => (i < game.gate ? '❤️' : '🖤')).join('');
    const open = TMG.openWarrens(game).length;
    const rate = TMG.RAID_RATES[game.rateIndex];
    const danger = game.rampageLimit - game.rampages <= 2 ? 'danger' : '';
    return `
      <div class="topbar">
        <div class="brand">👺 Too Many Goblins <span class="small">${d.name}</span></div>
        <div class="meters">
          <span class="meter ${danger}" title="Rampages so far. Reaching ${game.rampageLimit} loses the game.">💥 Rampages <b>${game.rampages}/${game.rampageLimit}</b></span>
          <span class="meter" title="The Capital gate. If it is battered ${TMG.GATE_STRENGTH} times, you lose.">🏰 Gate ${hearts}</span>
          <span class="meter" title="Raid cards turned over on each goblins' turn. Every WAR HORN! makes it go up.">👺 Raids <b>${rate}</b> per turn</span>
          <span class="meter ${game.hornDeck.length <= 3 ? 'danger' : ''}" title="War Horn cards left. When they run out, the Goblin King arrives and you lose.">📯 Horn deck <b>${game.hornDeck.length}</b></span>
          <span class="meter good" title="Collapse all 4 to win.">🕳️ Warrens open <b>${open}/4</b></span>
          <span class="meter" title="Palisades still in the box.">🪵 Palisades <b>${game.palisadesLeft}</b></span>
        </div>
        <div class="top-actions">
          <button class="secondary" data-rules>Rules</button>
          <button class="secondary" id="quit">Quit</button>
        </div>
      </div>`;
  }

  // The kingdom as an SVG. Territories the current hero can move to glow.
  function mapSvg(targets) {
    let roads = '';
    let nodes = '';
    for (const id of TMG.TERRITORY_IDS) {
      const a = MAP[id];
      for (const n of a.neighbors) {
        if (n < id) continue;
        const b = MAP[n];
        roads += `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
      }
    }
    for (const id of TMG.TERRITORY_IDS) nodes += territorySvg(id, targets.includes(id));
    return `
      <svg class="map" viewBox="-4 -3 108 108" role="img" aria-label="Map of the kingdom">
        <g class="roads">${roads}</g>
        ${nodes}
      </svg>`;
  }

  function territorySvg(id, target) {
    const m = MAP[id];
    const t = game.territories[id];
    const capital = id === 'capital';
    const r = capital ? 6.4 : 5;
    const color = capital ? 'var(--gold)' : TMG.REGIONS[m.region].color;
    const icon = capital ? '🏰' : m.warren ? (t.collapsed ? '🪨' : '🕳️') : m.village ? (t.burned ? '🔥' : '🏠') : '';
    const heroes = game.players.filter((p) => p.at === id);
    const mobs = game.mobs.filter((mob) => mob.at === id);
    const cls = ['terr', target ? 'target' : '', t.goblins === TMG.MAX_GOBLINS ? 'full' : '',
      ui.selected === id ? 'selected' : '', t.collapsed ? 'collapsed' : ''].join(' ');

    // Goblins sit in a row inside the circle, under the territory's icon.
    const gy = icon ? m.y + 2 : m.y;
    const goblins = Array.from({ length: t.goblins }, (_, i) =>
      `<text class="gob" x="${m.x + (i - (t.goblins - 1) / 2) * 2.7}" y="${gy}">👺</text>`).join('');
    const heroTokens = heroes.map((p, i) =>
      `<g class="hero-token ${p.id === game.turn ? 'active' : ''}"><circle cx="${m.x + r + 2.2}" cy="${m.y - 2.4 + i * 3.4}" r="1.75"/>
        <text x="${m.x + r + 2.2}" y="${m.y - 2.4 + i * 3.4}">${HEROES[p.hero].icon}</text></g>`).join('');
    const mobTokens = mobs.map((mob, i) =>
      `<text class="mob" x="${m.x - r - 2.4}" y="${m.y - 1.5 + i * 3.6}">🐗</text>`).join('');
    const tip = `${m.name}${m.region ? ` (${TMG.REGIONS[m.region].name})` : ''}: ${plural(t.goblins, 'goblin', 'goblins')}`;

    return `
      <g class="${cls}" data-terr="${id}" style="--rc:${color}" tabindex="0">
        <title>${esc(tip)}</title>
        ${t.palisade ? `<circle class="palisade" cx="${m.x}" cy="${m.y}" r="${r + 1.3}"/>` : ''}
        <circle class="spot" cx="${m.x}" cy="${m.y}" r="${r}"/>
        ${icon ? `<text class="icon" x="${m.x}" y="${icon && t.goblins ? m.y - 1.6 : m.y}">${icon}</text>` : ''}
        ${goblins}
        ${heroTokens}
        ${mobTokens}
        <text class="label" x="${m.x}" y="${m.y + r + 2.6}">${esc(m.name)}</text>
      </g>`;
  }

  // Details about a territory the player tapped, or a legend.
  function territoryInfo() {
    const id = ui.selected;
    if (!id) {
      return `<div class="map-info small">
        🏠 village · 🔥 burned village · 🕳️ warren · 🪨 collapsed warren · 👺 goblin · 🐗 Goblin Mob · <span class="pal-key">◯</span> palisade.
        Tap a territory for details.</div>`;
    }
    const m = MAP[id];
    const t = game.territories[id];
    const bits = [`👺 ${plural(t.goblins, 'goblin', 'goblins')}`];
    if (m.village) bits.push(t.burned ? '🔥 burned village (rebuild it to gather here)' : '🏠 village (gather supplies here)');
    if (m.warren) bits.push(t.collapsed ? '🪨 collapsed warren' : `🕳️ warren (bring ${TMG.COLLAPSE_COST} supplies to collapse it)`);
    if (t.palisade) bits.push('🪵 palisade');
    const mobs = game.mobs.filter((mob) => mob.at === id).length;
    if (mobs) bits.push(`🐗 ${plural(mobs, 'Goblin Mob', 'Goblin Mobs')}, ${plural(TMG.distance(id, 'capital'), 'step', 'steps')} from the Capital`);
    const heroes = game.players.filter((p) => p.at === id).map((p) => `${HEROES[p.hero].icon} ${esc(p.name)}`);
    if (heroes.length) bits.push(heroes.join(', '));
    const region = m.region ? ` <span class="small">${TMG.REGIONS[m.region].icon} ${TMG.REGIONS[m.region].name}</span>` : '';
    return `<div class="map-info"><b>${esc(m.name)}</b>${region}<br>${bits.join(' · ')}</div>`;
  }

  function turnPanel(p, mine, targets) {
    const h = HEROES[p.hero];
    if (game.phase === 'gameOver') {
      return `<div class="turn-panel"><h3>${game.result.won ? '🎉 Victory!' : '💀 Defeat'}</h3><p>${esc(game.result.reason)}</p>
        <button class="primary" data-results>Show results</button></div>`;
    }
    const pips = Array.from({ length: TMG.ACTIONS_PER_TURN }, (_, i) => `<span class="pip ${i < game.actionsLeft ? 'on' : ''}"></span>`).join('');
    const head = `
      <div class="turn-head">
        <span class="turn-icon">${h.icon}</span>
        <div>
          <div class="turn-name">${esc(p.name)}'s turn</div>
          <div class="small">${h.name} in ${place(p.at)} · 📦 ${p.supplies} supplies</div>
        </div>
        <div class="pips" title="${plural(game.actionsLeft, 'action', 'actions')} left">${pips}</div>
      </div>
      <div class="power-line small">${esc(h.power)}</div>`;

    if (!mine) {
      const why = p.isBot ? `🤖 ${esc(p.name)} is thinking…` : `Waiting for ${esc(p.name)}…`;
      const done = game.actionLog.filter((a) => a.turn === game.turnNumber);
      const list = done.length ? `<ol class="doing">${done.map((a) => `<li>${describeAction(a)}</li>`).join('')}</ol>` : '';
      return `<div class="turn-panel">${head}${list}<p class="waiting">${why}</p></div>`;
    }

    const options = TMG.availableActions(game);
    const actionButton = (o) => `
      <button class="action ${o.ok ? '' : 'off'}" ${o.ok ? `data-act='${esc(JSON.stringify(o.action))}'` : 'disabled'}>
        ${actionIcon(o.action)} ${esc(o.label)}
        ${o.ok ? '' : `<span class="why">${esc(o.reason)}</span>`}
      </button>`;
    const others = options.filter((o) => o.action.type !== 'move');
    const moves = targets.map((to) => `<button class="chip" data-act='${esc(JSON.stringify({ type: 'move', to }))}'>${place(to)}</button>`).join('');
    return `
      <div class="turn-panel mine">
        ${head}
        <div class="move-help small">🚶 <b>Move:</b> tap a glowing territory, or:</div>
        <div class="chips">${moves}</div>
        <div class="actions">${others.map(actionButton).join('')}</div>
        ${ui.message ? `<p class="error">${esc(ui.message)}</p>` : ''}
        <div class="row">
          <button class="secondary" data-act='{"type":"undo"}' ${canUndo() ? '' : 'disabled'}>↩️ Undo</button>
          <button class="primary" data-act='{"type":"endTurn"}'>End turn${game.actionsLeft ? ` (skip ${plural(game.actionsLeft, 'action', 'actions')})` : ''}</button>
        </div>
      </div>`;
  }

  function actionIcon(a) {
    return { bonk: '💥', bonkMob: '⚔️', gather: '📦', rebuild: '🏠', fortify: '🪵', collapse: '🕳️', give: '🎁' }[a.type] || '';
  }

  function heroesPanel() {
    const room = isHost() ? publicLobby() : lobby; // who is connected, online
    const chips = game.players.map((p, i) => {
      const seat = room[i];
      const away = mode !== 'local' && seat && !seat.connected && !p.isBot;
      // The host can hand any guest's hero to a computer at any time (a
      // drop-out doesn't always show), and give it back.
      const guest = isHost() && lobby[i] && !lobby[i].isHost && !lobby[i].isBot && game.phase !== 'gameOver';
      let takeover = '';
      if (guest && lobby[i].replaced) takeover = `<button class="tiny" data-giveback="${i}">↩ Back to ${nameOf(i)}</button>`;
      else if (guest) takeover = `<button class="tiny" data-takeover="${i}">🤖 Let a computer play</button>`;
      return `
        <div class="hchip ${i === game.turn && game.phase === 'actions' ? 'active' : ''} ${away ? 'away' : ''}">
          <span class="hicon">${HEROES[p.hero].icon}</span>
          <div>
            <div class="pname">${esc(p.name)}${p.isBot ? ' 🤖' : ''}${away ? ' 📴' : ''}${mode !== 'local' && i === me ? ' <i>(you)</i>' : ''}</div>
            <div class="small">${HEROES[p.hero].name} · ${place(p.at)} · 📦 ${p.supplies}</div>
            ${takeover}
          </div>
        </div>`;
    }).join('');
    return `<div class="heroes">${chips}</div>`;
  }

  // What happened recently: this turn's actions and the goblins' last turn.
  function recentPanel() {
    const recent = game.actionLog.filter((a) => a.turn >= game.turnNumber - 1).slice(-8);
    const report = game.lastGoblinTurn;
    return `
      <div class="recent">
        ${recent.length ? `<h4>Hero actions</h4><ul>${recent.map((a) => `<li>${describeAction(a)}</li>`).join('')}</ul>` : ''}
        ${report && report.horn ? `
          <h4>Last goblins' turn <button class="link" id="again-report">show</button></h4>
          <ul>${reportLines(report).slice(0, 6).map((l) => `<li>${l}</li>`).join('')}</ul>` : ''}
      </div>`;
  }

  function describeAction(a) {
    const who = nameOf(a.player);
    switch (a.type) {
      case 'move': return `🚶 ${who} moved to ${place(a.at)}`;
      case 'bonk': return `💥 ${who} bonked ${plural(a.removed, 'goblin', 'goblins')} in ${place(a.at)}`;
      case 'bonkMob': return `⚔️ ${who} beat a Goblin Mob in ${place(a.at)}`;
      case 'gather': return `📦 ${who} gathered ${plural(a.gain, 'supply', 'supplies')} in ${place(a.at)}`;
      case 'rebuild': return `🏠 ${who} rebuilt the village at ${place(a.at)}`;
      case 'fortify': return `🪵 ${who} built a palisade at ${place(a.at)}`;
      case 'collapse': return `🕳️ ${who} collapsed ${place(a.at)}!`;
      case 'give': return `🎁 ${who} gave a supply to ${nameOf(a.to)}`;
      case 'endTurn': return `⏭️ ${who} ended their turn`;
    }
    return '';
  }

  // ---------- The goblins' report ----------

  // Turn a goblin turn's events into sentences. A raid and the goblin it adds
  // read as one line.
  function reportLines(report) {
    const lines = [];
    const ev = report.events;
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      const next = ev[i + 1];
      switch (e.type) {
        case 'raid':
          if (next && next.type === 'goblin' && next.at === e.at) {
            i++;
            lines.push(`👺 Goblins raid ${place(e.at)}`);
          } else {
            lines.push(`👺 Goblins raid ${place(e.at)}, which already has 3…`);
          }
          break;
        case 'goblin': lines.push(`👺 A goblin spills into ${place(e.at)}`); break;
        case 'rampage': lines.push(`<b class="bad">💥 RAMPAGE in ${place(e.at)}!</b> (${e.count} of ${game.rampageLimit})`); break;
        case 'burned': lines.push(`<b class="bad">🔥 The village at ${place(e.at)} burns down</b>`); break;
        case 'blocked': lines.push(`🪵 The palisade at ${place(e.at)} keeps the goblins out`); break;
        case 'gate': lines.push(`<b class="bad">🏰 ${esc(e.why)}!</b> ${e.gate > 0 ? `${e.gate} left` : 'It breaks!'}`); break;
        case 'mob': lines.push(`<b class="bad">🐗 A Goblin Mob comes out of ${place(e.at)}</b> and will march on the Capital`); break;
        case 'march': lines.push(`🐗 A Goblin Mob marches to ${place(e.at)}, dropping off a goblin`); break;
        case 'smashed': lines.push(`🪓 A Goblin Mob smashes the palisade at ${place(e.at)}`); break;
        case 'mobAtGate': break; // the gate line says it
        case 'quietWarren': lines.push(`🪨 A raid on ${place(e.at)}, but it has collapsed. Nothing happens!`); break;
        case 'wagon': lines.push('🛒 Every hero gets 1 supply'); break;
      }
    }
    if (!lines.length) lines.push('😴 Nothing else happens.');
    return lines;
  }

  function hornCardHtml(type) {
    const c = TMG.HORN_CARDS[type];
    return `<div class="horn-card ${type === 'horn' ? 'war' : ''}">
      <div class="horn-icon">${c.icon}</div>
      <div class="horn-name">${esc(c.name)}</div>
      <div class="horn-text">${esc(c.text)}</div>
    </div>`;
  }

  // Every goblins' turn gets a report that stays up until Continue is
  // pressed. Reports that arrive while one is open wait their turn, so none
  // are missed. Computer heroes on this device wait until they're all read.
  function maybeShowReport() {
    if (game.phase === 'gameOver') {
      if (!ui.reportOpen && !ui.lookingAtBoard) renderGameOver();
      return;
    }
    const key = game.hornDiscard.length;
    if (ui.reportSeen !== key) {
      ui.reportSeen = key;
      ui.reports.push(key === 0 ? { setup: true } : { report: game.lastGoblinTurn, next: game.turn });
    }
    if (ui.reportOpen || !ui.reports.length) return;
    const item = ui.reports.shift();
    if (item.setup) showSetupReport();
    else showGoblinReport(item.report, item.next);
  }

  function openReport(html) {
    ui.reportOpen = true;
    showOverlay(html);
    document.getElementById('report-ok').addEventListener('click', () => {
      hideOverlay();
      if (mode === 'client') renderOnline();
      else rerender();
    });
  }

  function showSetupReport() {
    const lines = game.setup.map((s) => `<li>${'👺'.repeat(s.count)} ${place(s.at)}</li>`).join('');
    openReport(`
      <h2>👺 Goblins have been spotted!</h2>
      <ul class="report">${lines}</ul>
      <div class="goal">
        <b>Your goal:</b> collapse all 4 warrens 🕳️.
        Gather supplies at villages 🏠, carry ${TMG.COLLAPSE_COST} to a warren, bonk every goblin there, and collapse it.
        Don't let territories pile up past 3 goblins, or they <b>Rampage</b>!
      </div>
      <button class="primary big" id="report-ok">Let's go!</button>`);
  }

  function showGoblinReport(report, nextSeat) {
    const next = game.players[nextSeat];
    const more = ui.reports.length;
    openReport(`
      <h2>The goblins' turn</h2>
      ${hornCardHtml(report.horn)}
      <ul class="report">${reportLines(report).map((l) => `<li>${l}</li>`).join('')}</ul>
      <p>Next: ${HEROES[next.hero].icon} <b>${esc(next.name)}</b>${controls(nextSeat) ? ', your turn!' : ''}</p>
      <button class="primary big" id="report-ok">Continue</button>
      ${more ? `<p class="small">${plural(more, "more goblins' turn", "more goblins' turns")} to see after this one.</p>` : ''}`);
  }

  function renderGameOver() {
    const won = game.result.won;
    const report = game.lastGoblinTurn;
    let buttons = '';
    if (mode === 'local') {
      buttons = '<button class="primary big" id="again">Play again</button><button class="secondary big" id="new">New setup</button>';
    } else if (isHost()) {
      buttons = '<button class="primary big" id="again">Play again</button><button class="secondary big" id="lobby">Back to the room</button>';
    } else {
      buttons = '<p>Waiting for the host…</p><button class="secondary big" id="new">Leave</button>';
    }
    const showLast = !won && report && report.horn && report.events.length;
    ui.reportOpen = true;
    showOverlay(`
      <div class="end-art">${won ? '🎉🏰🎉' : '👺👺👺👺👺'}</div>
      <h2>${won ? 'The kingdom is saved!' : 'Too Many Goblins!'}</h2>
      <p class="end-reason">${esc(game.result.reason)}</p>
      ${showLast ? `<details><summary>What the goblins did last</summary><ul class="report">${reportLines(report).map((l) => `<li>${l}</li>`).join('')}</ul></details>` : ''}
      <p class="small">Warrens collapsed: ${4 - TMG.openWarrens(game).length} of 4 · Rampages: ${game.rampages} · Hero turns: ${game.turnNumber}</p>
      <div class="row">${buttons}</div>
      <button class="link" id="look">Look at the board</button>`);
    const on = (id, fn) => { const el = document.getElementById(id); if (el) el.addEventListener('click', fn); };
    on('again', mode === 'local' ? startLocalGame : startOnlineGame);
    on('new', () => (mode === 'local' ? renderSetup() : renderTitle()));
    on('lobby', () => { game = null; hostTick(); });
    on('look', () => { hideOverlay(); ui.lookingAtBoard = true; });
  }

  // ---------- Hosting online ----------

  function renderHostStart(error = '') {
    leaveOnline();
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">👺 Too Many Goblins</h1>
        <h2>Host an online game</h2>
        <p class="small">You'll get a room code to share. Keep this page open while you play: your device runs the game.</p>
        <input id="name" class="wide" maxlength="16" placeholder="Your name" value="${esc(storageGet('goblins.name') || '')}">
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
        <button class="primary big" id="create">Create room</button>
        <button class="link" id="back">← Back</button>
      </div>`;
    document.getElementById('back').addEventListener('click', () => renderTitle());
    document.getElementById('create').addEventListener('click', () => {
      const name = document.getElementById('name').value.trim();
      if (!name) return renderHostStart('Enter your name first.');
      if (!Net.available()) return renderHostStart('Online play could not load. Check your internet connection and reload the page.');
      storageSet('goblins.name', name);
      startHosting(name);
    });
  }

  function startHosting(name) {
    mode = 'host';
    me = 0;
    game = null;
    roomCode = '';
    lobby = [{ name, isHost: true, hero: 'knight' }];
    ui = { message: '' };
    app.innerHTML = '<div class="setup"><h2>Opening a room…</h2></div>';
    net = Net.host({
      onReady: (code) => {
        roomCode = code;
        window.onbeforeunload = () => 'Leaving will end the online game for everyone.';
        hostTick();
      },
      onData: hostReceive,
      onDisconnect: (conn) => {
        const seat = lobby.find((s) => s.conn === conn);
        if (seat) { seat.conn = null; hostTick(); }
      },
      onError: (message) => {
        if (!roomCode) renderHostStart(message);
        else console.warn(message); // players already connected keep playing
      },
    });
  }

  function refuse(conn, message) {
    conn.send({ t: 'refused', message });
    setTimeout(() => conn.close(), 500);
  }

  // Give a seat to a new connection, shutting the old one if it's still hanging on.
  function takeSeat(seat, conn, clientId) {
    const old = seat.conn;
    seat.conn = conn;
    if (clientId) seat.clientId = clientId;
    if (old && old !== conn) {
      try { old.close(); } catch (e) { /* already gone */ }
    }
  }

  function hostReceive(conn, msg) {
    if (!msg || typeof msg !== 'object') return;

    if (msg.t === 'join') {
      const name = String(msg.name || '').trim().slice(0, 16) || 'Hero';
      const clientId = String(msg.clientId || '');
      const same = lobby.find((s) => s.name.toLowerCase() === name.toLowerCase());
      // A phone that drops out (screen lock, app switch, Wi-Fi blip) often
      // leaves its old connection looking open on the host for a long time,
      // so "still connected" can't be what blocks someone from coming back.
      const guestSeat = same && !same.isHost && !(same.isBot && !same.replaced);
      if (!game) {
        const sameDevice = guestSeat && clientId && same.clientId === clientId;
        const droppedOut = guestSeat && !(same.conn && same.conn.open);
        if (sameDevice || droppedOut) takeSeat(same, conn, clientId);
        else if (same) return refuse(conn, 'Someone in this room already has that name. Try another.');
        else if (lobby.length >= MAX_SEATS) return refuse(conn, `This room is full (${MAX_SEATS} heroes).`);
        else lobby.push({ name, conn, clientId, hero: freeHero(lobby) });
      } else {
        // Mid-game, anyone who was playing can come back using the same name.
        if (!guestSeat) {
          return refuse(conn, 'This game has already started. Players who dropped out can rejoin with the same name.');
        }
        takeSeat(same, conn, clientId);
        if (same.replaced) {
          same.replaced = false;
          game.players[lobby.indexOf(same)].isBot = false;
        }
      }
      return hostTick();
    }

    const seat = lobby.findIndex((s) => s.conn === conn);
    if (seat < 0) return;

    if (msg.t === 'hero' && !game) {
      if (HEROES[msg.hero] && !lobby.some((s) => s.hero === msg.hero)) lobby[seat].hero = msg.hero;
      return hostTick();
    }

    if (msg.t === 'action' && game) {
      if (game.players[seat].isBot) return;
      try {
        runAction(seat, msg.action || {});
      } catch (e) {
        conn.send({ t: 'error', message: e.message });
      }
      hostTick();
    }
  }

  function publicLobby() {
    return lobby.map((s) => ({
      name: s.name,
      hero: s.hero,
      isHost: !!s.isHost,
      isBot: !!s.isBot,
      connected: !!s.isHost || !!s.isBot || !!s.replaced || !!(s.conn && s.conn.open),
    }));
  }

  function broadcast() {
    const pub = publicLobby();
    lobby.forEach((s, i) => {
      if (!s.conn || !s.conn.open) return;
      s.conn.send({
        t: 'sync', code: roomCode, you: i, lobby: pub, difficulty,
        canUndo: undoStack.length > 0, view: game ? TMG.viewFor(game) : null,
      });
    });
  }

  // After anything changes on the host: let computers move, send everyone the board, redraw.
  function hostTick() {
    broadcast();
    renderOnline();
    scheduleBot();
  }

  // The host hands a player's hero to a computer until they rejoin.
  function takeOver(i) {
    if (!isHost() || !game) return;
    if (lobby[i].conn && lobby[i].conn.open &&
        !confirm(`Let a computer play for ${game.players[i].name}? They can rejoin to take their hero back.`)) return;
    lobby[i].replaced = true;
    game.players[i].isBot = true;
    hostTick();
  }
  function giveBack(i) {
    if (!isHost() || !game) return;
    lobby[i].replaced = false;
    game.players[i].isBot = false;
    hostTick();
  }

  function startOnlineGame() {
    // Drop anyone who left the room before starting.
    lobby = lobby.filter((s) => s.isHost || s.isBot || (s.conn && s.conn.open));
    try {
      game = TMG.createGame({ players: lobby.map((s) => ({ name: s.name, isBot: !!s.isBot, hero: s.hero })), difficulty });
    } catch (e) {
      ui.message = e.message;
      return hostTick();
    }
    lobby.forEach((s) => { s.replaced = false; });
    newGameUi();
    hostTick();
  }

  // ---------- Joining online ----------

  function renderJoin(error = '', code) {
    leaveOnline();
    const params = new URLSearchParams(location.search);
    const prefill = code || params.get('join') || '';
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">👺 Too Many Goblins</h1>
        <h2>Join an online game</h2>
        <input id="name" class="wide" maxlength="16" placeholder="Your name" value="${esc(storageGet('goblins.name') || '')}">
        <input id="code" class="wide code-input" maxlength="4" placeholder="Room code" value="${esc(prefill.toUpperCase())}" autocapitalize="characters">
        ${error ? `<p class="error">${esc(error)}</p>` : ''}
        <button class="primary big" id="join">Join</button>
        <button class="link" id="back">← Back</button>
      </div>`;
    document.getElementById('back').addEventListener('click', () => renderTitle());
    document.getElementById('join').addEventListener('click', () => {
      const name = document.getElementById('name').value.trim();
      const roomInput = document.getElementById('code').value.trim().toUpperCase();
      if (!name) return renderJoin('Enter your name first.', roomInput);
      if (!/^[A-Z]{4}$/.test(roomInput)) return renderJoin('Room codes are 4 letters.', roomInput);
      if (!Net.available()) return renderJoin('Online play could not load. Check your internet connection and reload the page.', roomInput);
      storageSet('goblins.name', name);
      connectToRoom(name, roomInput);
    });
  }

  function connectToRoom(name, code) {
    leaveOnline();
    mode = 'client';
    lastJoin = { name, code };
    roomCode = code;
    if (!ui || ui.room !== code) ui = { message: '', reportSeen: -1, reports: [], room: code };
    app.innerHTML = `<div class="setup"><h2>Joining room ${esc(code)}…</h2></div>`;
    const conn = Net.join(code, {
      onOpen: () => conn.send({ t: 'join', name, clientId: deviceId() }),
      onData: clientReceive,
      onClose: () => { if (net === conn) renderLost(); },
      onError: (message) => {
        if (net !== conn) return;
        if (!game) renderJoin(message, code);
        else renderLost(message);
      },
    });
    net = conn;
  }

  function clientReceive(msg) {
    if (!msg || typeof msg !== 'object') return;
    if (msg.t === 'sync') {
      roomCode = msg.code;
      me = msg.you;
      lobby = msg.lobby;
      difficulty = msg.difficulty;
      hostUndo = !!msg.canUndo;
      // A new game started (or the room went back to the lobby): show its setup report.
      if (!msg.view || (game && msg.view.hornDiscard.length < game.hornDiscard.length)) {
        hideOverlay();
        ui.reportSeen = -1;
        ui.reports = [];
        ui.lookingAtBoard = false;
      }
      game = msg.view;
      return renderOnline();
    }
    if (msg.t === 'error') {
      ui.message = msg.message;
      return renderOnline();
    }
    if (msg.t === 'refused') return renderJoin(msg.message, roomCode);
    if (msg.t === 'kicked') return renderTitle('The host removed you from the room.');
    if (msg.t === 'ended') return renderTitle('The host ended the game.');
  }

  function renderLost(message = '') {
    stopTimers();
    ui.reportOpen = false;
    showOverlay(`
      <h2>📡 Lost connection to the host</h2>
      <p>${esc(message || 'The connection dropped. You can try to rejoin; your hero is saved.')}</p>
      <div class="row">
        <button class="primary big" id="rejoin">Rejoin</button>
        <button class="secondary big" id="menu">Main menu</button>
      </div>`);
    document.getElementById('rejoin').addEventListener('click', () => connectToRoom(lastJoin.name, lastJoin.code));
    document.getElementById('menu').addEventListener('click', () => renderTitle());
  }

  // Close any online connection. The host tells everyone the game is over first.
  function leaveOnline() {
    stopTimers();
    window.onbeforeunload = null;
    if (net) {
      const old = net;
      net = null;
      if (mode === 'host') {
        lobby.forEach((s) => { if (s.conn && s.conn.open) s.conn.send({ t: 'ended' }); });
        setTimeout(() => old.close(), 300);
      } else {
        old.close();
      }
    }
    mode = 'local';
    game = null;
    lobby = [];
    me = null;
  }

  // ---------- Online room and board ----------

  function renderOnline() {
    if (!game) {
      hideOverlay();
      return renderLobby();
    }
    // Keep an open report on screen; only the board underneath redraws.
    const keep = ui.reportOpen;
    renderGame();
    if (keep) ui.reportOpen = true;
  }

  function renderLobby() {
    const host = isHost();
    const list = host ? publicLobby() : lobby;
    const link = `${location.origin}${location.pathname}?join=${roomCode}`;
    const icon = (s) => (s.isHost ? '👑' : s.isBot ? '🤖' : !s.connected ? '📴' : '🟢');
    const taken = (i) => list.filter((_, j) => j !== i).map((s) => s.hero);
    const canPick = (i, s) => (host ? i === 0 || s.isBot : i === me);
    app.innerHTML = `
      <div class="setup">
        <h1 class="logo small">👺 Too Many Goblins</h1>
        <div class="room-code">Room code <b>${esc(roomCode)}</b></div>
        <p class="small">Others open the game, choose <b>Join an online game</b> and enter this code, or use this link:</p>
        <div class="seat">
          <input class="link-box" readonly value="${esc(link)}" aria-label="Invite link">
          <button class="secondary" id="copy">Copy</button>
        </div>
        <h3>Heroes (${list.length}/${MAX_SEATS})</h3>
        <div class="seats">
          ${list.map((s, i) => `
            <div class="seat-card">
              <div class="seat lobby-seat">
                <span>${icon(s)} ${esc(s.name)}${i === me ? ' <i>(you)</i>' : ''}</span>
                ${heroSelect(`data-hero="${i}"`, s.hero, taken(i), !canPick(i, s))}
                ${host && i > 0 ? `<button class="icon-btn" data-remove="${i}" aria-label="Remove">✕</button>` : ''}
              </div>
              ${heroPower(s.hero)}
            </div>`).join('')}
        </div>
        <h3>Difficulty</h3>
        ${difficultyPicker(!host)}
        ${host ? `
          <div class="row"><button class="secondary" id="add-bot" ${list.length >= MAX_SEATS ? 'disabled' : ''}>+ Computer hero</button></div>
          <button class="primary big" id="start">Defend the Kingdom!</button>`
        : `<p>Waiting for the host to begin…</p>`}
        ${ui.message ? `<p class="error">${esc(ui.message)}</p>` : ''}
        <button class="link" id="leave">Leave room</button>
      </div>`;

    document.getElementById('copy').addEventListener('click', (e) => {
      const selectIt = () => app.querySelector('.link-box').select();
      if (!navigator.clipboard) return selectIt();
      navigator.clipboard.writeText(link).then(() => { e.target.textContent = 'Copied!'; }, selectIt);
    });
    document.getElementById('leave').addEventListener('click', () => renderTitle());
    app.querySelectorAll('[data-hero]').forEach((el) => el.addEventListener('change', () => {
      const i = +el.dataset.hero;
      if (host) {
        lobby[i].hero = el.value;
        hostTick();
      } else {
        net.send({ t: 'hero', hero: el.value });
      }
    }));
    if (!host) return;
    app.querySelectorAll('[data-remove]').forEach((el) => el.addEventListener('click', () => {
      const seat = lobby[+el.dataset.remove];
      if (seat.conn && seat.conn.open) {
        seat.conn.send({ t: 'kicked' });
        const c = seat.conn;
        setTimeout(() => c.close(), 300);
      }
      lobby.splice(+el.dataset.remove, 1);
      hostTick();
    }));
    app.querySelectorAll('[data-diff]').forEach((el) => el.addEventListener('click', () => {
      difficulty = el.dataset.diff;
      storageSet('goblins.difficulty', difficulty);
      hostTick();
    }));
    document.getElementById('add-bot').addEventListener('click', () => {
      lobby.push({ name: freeBotName(lobby), isBot: true, hero: freeHero(lobby) });
      hostTick();
    });
    document.getElementById('start').addEventListener('click', startOnlineGame);
  }

  // ---------- Rules (its own layer, so the game keeps running underneath) ----------

  function showRules() {
    const d = TMG.DIFFICULTY;
    rulesLayer.innerHTML = `
      <div class="panel">
        <h2>How to play Too Many Goblins</h2>
        <div class="rules">
          <p>Everyone is on the same team. <b>Win</b> by collapsing all 4 goblin warrens 🕳️.</p>
          <p><b>On your turn</b> you get ${TMG.ACTIONS_PER_TURN} actions, in any mix:</p>
          <ul>
            <li>🚶 <b>Move</b> along a road to a neighboring territory.</li>
            <li>💥 <b>Bonk</b> 1 goblin in your territory.</li>
            <li>📦 <b>Gather</b> 1 supply in a village 🏠 with no goblins. You can carry ${TMG.SUPPLY_LIMIT}.</li>
            <li>🪵 <b>Build a palisade</b> for ${TMG.FORTIFY_COST} supply. Goblins can't spill into it.</li>
            <li>🏠 <b>Rebuild</b> a burned village 🔥 for ${TMG.REBUILD_COST} supplies.</li>
            <li>🎁 <b>Give</b> 1 supply to a hero in the same territory.</li>
            <li>⚔️ <b>Beat a Goblin Mob</b> 🐗 in your territory. Takes ${TMG.MOB_COST} actions.</li>
            <li>🕳️ <b>Collapse a warren</b> with no goblins in it for ${TMG.COLLAPSE_COST} supplies.</li>
          </ul>
          <p><b>The goblins' turn</b> comes after every hero's turn:</p>
          <ol>
            <li>Turn over a <b>War Horn card</b>. A 📯 WAR HORN! means bigger raids from now on, and a Goblin Mob comes out of a warren.</li>
            <li><b>Raids:</b> goblins appear in random territories (${TMG.RAID_RATES.join(' → ')} per turn as the War Horns sound).</li>
            <li><b>Goblin Mobs</b> 🐗 march one step toward the Capital and drop a goblin where they land.
              A palisade in the way gets smashed instead. A Mob that reaches the Capital batters the gate.</li>
          </ol>
          <p><b>💥 Rampage:</b> a territory with 3 goblins that gets another one Rampages. Its village burns,
            and a goblin spills into every neighbor, which can set off more Rampages.</p>
          <p><b>You lose</b> if the Rampages reach the limit (${d.easy.rampages} Easy, ${d.normal.rampages} Normal, ${d.hard.rampages} Hard),
            the Capital gate is battered ${TMG.GATE_STRENGTH} times, every village burns, or the War Horn deck runs out
            (the Goblin King arrives!).</p>
          <p><b>Heroes:</b></p>
          <ul>${Object.values(HEROES).map((h) => `<li>${h.icon} <b>${h.name}:</b> ${esc(h.power)}</li>`).join('')}</ul>
          <p><b>Tip:</b> made a mistake? ↩️ <b>Undo</b> takes back actions until your turn ends.</p>
        </div>
        <button class="primary" id="close-rules">Close</button>
      </div>`;
    rulesLayer.classList.remove('hidden');
    document.getElementById('close-rules').addEventListener('click', () => {
      rulesLayer.classList.add('hidden');
      rulesLayer.innerHTML = '';
    });
  }

  // Re-open the last goblins' report from the side panel.
  document.addEventListener('click', (e) => {
    if (e.target.id !== 'again-report' || !game || !game.lastGoblinTurn) return;
    ui.reportOpen = false;
    showGoblinReport(game.lastGoblinTurn, game.turn);
  });

  // Start: an invite link or the title screen.
  const params = new URLSearchParams(location.search);
  if (params.get('join')) renderJoin();
  else renderTitle();
})();
