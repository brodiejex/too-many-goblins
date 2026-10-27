// Too Many Goblins — game rules.
// This file knows nothing about screens or buttons. It only holds the game
// state and the rules for changing it, so the same code runs on the host for
// online play and in the rules checks.

(function (root) {
  'use strict';

  // ---------- The kingdom ----------

  // Regions go clockwise from the top of the map.
  const REGIONS = {
    peaks: { name: 'Ironpeaks', icon: '🏔️', color: '#8fa3b8' },
    wood:  { name: 'Thornwood', icon: '🌲', color: '#5fae5a' },
    fen:   { name: 'Fenmarsh',  icon: '🐸', color: '#5f9e8f' },
    hills: { name: 'Greyhills', icon: '🐑', color: '#b48ac9' },
  };
  const REGION_ORDER = ['peaks', 'wood', 'fen', 'hills'];

  // Every region has the same shape: I touches the Capital, W is the warren
  // on the far edge, and A and C have villages. Positions are for the north
  // region; the others are the same shape turned a quarter at a time.
  const SHAPE = {
    I: { x: 0,   y: -15 },
    A: { x: -14, y: -26 },
    B: { x: 14,  y: -26 },
    C: { x: -2,  y: -36 },
    W: { x: 13,  y: -43 },
  };
  const SHAPE_ROADS = [['I', 'A'], ['I', 'B'], ['A', 'C'], ['B', 'C'], ['C', 'W'], ['B', 'W']];

  const NAMES = {
    peaks: { I: 'Stonegate',     A: 'Anvil Pass',  B: 'Frostholm',   C: 'Craghollow', W: 'Snotrot Warren' },
    wood:  { I: 'Briarwatch',    A: 'Mossfield',   B: 'Hollow Oak',  C: 'Thistledown', W: 'The Gobble Hole' },
    fen:   { I: 'Reedford',      A: 'Mirewick',    B: 'Bogsend',     C: 'Croakmoor',  W: 'Muckpit Warren' },
    hills: { I: "Shepherd's Rest", A: 'Millbrook', B: 'Barrowdown',  C: 'Windy Tor',  W: 'Grub Hollow' },
  };

  function buildMap() {
    const map = {
      capital: { id: 'capital', name: 'Kingsmeet', region: null, x: 50, y: 50, village: false, warren: false, neighbors: [] },
    };
    const road = (a, b) => { map[a].neighbors.push(b); map[b].neighbors.push(a); };
    REGION_ORDER.forEach((region, turn) => {
      for (const [key, p] of Object.entries(SHAPE)) {
        // Turn the north shape clockwise a quarter at a time.
        let { x, y } = p;
        for (let i = 0; i < turn; i++) [x, y] = [-y, x];
        map[`${region}-${key}`] = {
          id: `${region}-${key}`, name: NAMES[region][key], region,
          x: 50 + x, y: 50 + y,
          village: key === 'A' || key === 'C', warren: key === 'W', neighbors: [],
        };
      }
    });
    REGION_ORDER.forEach((region, i) => {
      road('capital', `${region}-I`);
      for (const [a, b] of SHAPE_ROADS) road(`${region}-${a}`, `${region}-${b}`);
      // Each region's B touches the next region's A, making a ring.
      road(`${region}-B`, `${REGION_ORDER[(i + 1) % 4]}-A`);
    });
    return map;
  }

  const MAP = buildMap();
  const TERRITORY_IDS = Object.keys(MAP);

  // Steps between every pair of territories along roads.
  const DIST = {};
  for (const from of TERRITORY_IDS) {
    DIST[from] = { [from]: 0 };
    const queue = [from];
    while (queue.length) {
      const at = queue.shift();
      for (const n of MAP[at].neighbors) {
        if (DIST[from][n] === undefined) { DIST[from][n] = DIST[from][at] + 1; queue.push(n); }
      }
    }
  }
  const distance = (a, b) => DIST[a][b];

  // The first road out of `from` that leads one step closer to `to`.
  function stepToward(from, to) {
    if (from === to) return from;
    return MAP[from].neighbors.find((n) => DIST[n][to] === DIST[from][to] - 1);
  }

  // ---------- Heroes ----------

  const HEROES = {
    knight: { name: 'Knight', icon: '🛡️', power: 'Bonks 2 goblins at a time, and beats a Goblin Mob with 1 action instead of 2.' },
    wizard: { name: 'Wizard', icon: '🧙', power: 'One Bonk clears every goblin in the territory.' },
    ranger: { name: 'Ranger', icon: '🏹', power: 'Moves up to 2 territories with one Move.' },
    smith:  { name: 'Smith',  icon: '🔨', power: 'Builds palisades for free.' },
    bard:   { name: 'Bard',   icon: '🎻', power: 'Gathers 2 supplies instead of 1. Villagers love a song.' },
    cleric: { name: 'Cleric', icon: '✨', power: 'Rebuilds burned villages for free.' },
  };

  const ACTIONS_PER_TURN = 4;
  const MAX_GOBLINS = 3;        // a 4th goblin makes a territory Rampage
  const SUPPLY_LIMIT = 6;       // most supplies one hero can carry
  const START_SUPPLIES = 2;
  const PALISADES = 6;
  const GATE_STRENGTH = 3;
  const COLLAPSE_COST = 3;
  const FORTIFY_COST = 1;
  const REBUILD_COST = 2;
  const MOB_COST = 2;           // actions to beat a Goblin Mob
  const RAID_RATES = [1, 2, 2, 2, 3, 3, 3]; // raid cards per goblin turn; each War Horn moves one step

  // ---------- The War Horn deck ----------

  // One War Horn card is turned over after every hero's turn. When the deck is
  // empty and another card is needed, the Goblin King arrives and you lose.
  const HORN_CARDS = {
    horn:    { name: 'WAR HORN!',      icon: '📯', text: 'More goblins come raiding from now on, and a Goblin Mob marches out of a warren.' },
    quiet:   { name: 'All Quiet',      icon: '🌙', text: 'Nothing extra happens.' },
    feast:   { name: 'Goblin Feast',   icon: '🍗', text: 'The goblins stop to eat. No raids this time.' },
    wagon:   { name: 'Supply Wagon',   icon: '🛒', text: 'Every hero gets 1 supply.' },
    mud:     { name: 'Muddy Roads',    icon: '🌧️', text: 'Goblin Mobs are stuck in the mud and don\'t march.' },
    sneaky:  { name: 'Sneaky Goblins', icon: '🤫', text: 'One extra raid this time.' },
    rumble:  { name: 'Tunnel Rumble',  icon: '🕳️', text: '1 goblin pops out of every open warren.' },
  };

  // horns: War Horns in the deck for 1, 2, 3 or 4 heroes. Bigger teams split
  // their supplies more ways, so they face fewer War Horns.
  // rampages: the Rampage that loses the game.
  const DIFFICULTY = {
    easy:   { name: 'Easy',   horns: [6, 5, 3, 2], rampages: 8 },
    normal: { name: 'Normal', horns: [8, 6, 4, 3], rampages: 7 },
    hard:   { name: 'Hard',   horns: [9, 7, 5, 4], rampages: 6 },
  };

  // Not counting War Horns. Every game uses this same deck plus its War Horns.
  const HORN_DECK = { quiet: 5, feast: 2, wagon: 3, mud: 2, sneaky: 3, rumble: 2 };

  function hornCount(difficulty, heroes) {
    return DIFFICULTY[difficulty].horns[heroes - 1];
  }

  function shuffle(cards, random = Math.random) {
    const a = cards.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // Deal the event cards into one pile per War Horn, shuffle a War Horn into
  // each pile, and stack the piles, so the horns are spread through the game.
  // The top of the deck is the end of the array.
  function buildHornDeck(horns, random) {
    const events = [];
    for (const [type, count] of Object.entries(HORN_DECK)) {
      for (let i = 0; i < count; i++) events.push({ id: `${type}-${i}`, type });
    }
    const shuffled = shuffle(events, random);
    const piles = Array.from({ length: horns }, () => []);
    shuffled.forEach((card, i) => piles[i % horns].push(card));
    return piles.flatMap((pile, i) => shuffle([...pile, { id: `horn-${i}`, type: 'horn' }], random));
  }

  // ---------- Game setup ----------

  function createGame({ players, difficulty = 'normal', random = Math.random }) {
    if (players.length < 1 || players.length > 4) throw new Error('Too Many Goblins needs 1 to 4 heroes.');
    if (!DIFFICULTY[difficulty]) throw new Error('Unknown difficulty.');
    const heroKeys = players.map((p) => p.hero);
    if (heroKeys.some((h) => !HEROES[h])) throw new Error('Every player needs a hero.');
    if (new Set(heroKeys).size !== heroKeys.length) throw new Error('Each hero can only be picked once.');

    const territories = {};
    for (const id of TERRITORY_IDS) {
      territories[id] = { goblins: 0, palisade: false, burned: false, collapsed: false };
    }
    const state = {
      players: players.map((p, i) => ({
        id: i, name: p.name, isBot: !!p.isBot, hero: p.hero, at: 'capital', supplies: START_SUPPLIES,
      })),
      difficulty,
      territories,
      mobs: [],
      mobCount: 0,
      raidDeck: shuffle(TERRITORY_IDS.filter((id) => id !== 'capital'), random),
      raidDiscard: [],
      hornDeck: buildHornDeck(hornCount(difficulty, players.length), random),
      hornDiscard: [],
      rateIndex: 0,
      rampages: 0,
      rampageLimit: DIFFICULTY[difficulty].rampages,
      gate: GATE_STRENGTH,
      palisadesLeft: PALISADES,
      turn: 0,
      turnNumber: 1,
      actionsLeft: ACTIONS_PER_TURN,
      phase: 'actions',
      result: null,
      actionLog: [],
      lastGoblinTurn: null,
      random,
    };

    // Starting goblins: 2 territories get 3, two get 2, two get 1.
    const setup = [];
    for (const count of [3, 3, 2, 2, 1, 1]) {
      const id = drawRaid(state);
      state.territories[id].goblins = count;
      setup.push({ at: id, count });
    }
    state.setup = setup;
    return state;
  }

  function drawRaid(state) {
    if (!state.raidDeck.length) {
      state.raidDeck = shuffle(state.raidDiscard, state.random);
      state.raidDiscard = [];
    }
    const id = state.raidDeck.pop();
    state.raidDiscard.push(id);
    return id;
  }

  // ---------- Goblins arriving ----------

  // Add one goblin to a territory. A 4th goblin causes a Rampage instead:
  // the village there burns and a goblin spills into every neighbor, which can
  // set off more Rampages. Each territory rampages at most once per chain, and
  // palisades stop goblins spilling in. `events` collects what happened.
  function addGoblin(state, id, events, chain = new Set()) {
    if (state.phase === 'gameOver') return;
    const t = state.territories[id];
    if (t.goblins < MAX_GOBLINS) {
      t.goblins += 1;
      events.push({ type: 'goblin', at: id });
      return;
    }
    if (id === 'capital') {
      damageGate(state, events, 'Goblins spilled over the Capital walls');
      return;
    }
    if (chain.has(id)) return;
    chain.add(id);
    state.rampages += 1;
    events.push({ type: 'rampage', at: id, count: state.rampages });
    if (MAP[id].village && !t.burned) {
      t.burned = true;
      events.push({ type: 'burned', at: id });
      if (allVillagesBurned(state)) return endGame(state, false, 'Every village has burned down.');
    }
    if (state.rampages >= state.rampageLimit) return endGame(state, false, `${state.rampageLimit} Rampages: the kingdom has Too Many Goblins!`);
    for (const n of MAP[id].neighbors) {
      if (state.territories[n].palisade) {
        events.push({ type: 'blocked', at: n });
        continue;
      }
      addGoblin(state, n, events, chain);
    }
  }

  function damageGate(state, events, why) {
    state.gate -= 1;
    events.push({ type: 'gate', gate: state.gate, why });
    if (state.gate <= 0) endGame(state, false, 'The Capital gate has fallen.');
  }

  function allVillagesBurned(state) {
    return TERRITORY_IDS.every((id) => !MAP[id].village || state.territories[id].burned);
  }

  function endGame(state, won, reason) {
    if (state.phase === 'gameOver') return;
    state.phase = 'gameOver';
    state.result = { won, reason };
  }

  // ---------- Hero actions ----------

  const hero = (state) => state.players[state.turn];
  const heroType = (state) => hero(state).hero;

  function mobCost(state) {
    return heroType(state) === 'knight' ? 1 : MOB_COST;
  }

  // Where the current hero can go with one Move.
  function moveTargets(state) {
    const at = hero(state).at;
    const reach = heroType(state) === 'ranger' ? 2 : 1;
    return TERRITORY_IDS.filter((id) => id !== at && distance(at, id) <= reach);
  }

  // Every kind of action the current hero has, each with whether it can be
  // done right now and, if not, why. Moves and gifts come as one entry each.
  function availableActions(state) {
    if (state.phase !== 'actions') return [];
    const p = hero(state);
    const here = state.territories[p.at];
    const place = MAP[p.at];
    const type = p.hero;
    const list = [];
    const add = (action, label, reason) => list.push({ action, label, ok: !reason, reason: reason || null });

    for (const to of moveTargets(state)) add({ type: 'move', to }, `Move to ${MAP[to].name}`);

    add({ type: 'bonk' }, 'Bonk goblins', here.goblins ? null : 'There are no goblins here.');

    for (const mob of state.mobs.filter((m) => m.at === p.at)) {
      const cost = mobCost(state);
      add({ type: 'bonkMob', mob: mob.id }, `Beat the Goblin Mob (${cost} action${cost > 1 ? 's' : ''})`,
        state.actionsLeft < cost ? `Beating a Goblin Mob takes ${cost} actions.` : null);
    }

    if (place.village) {
      const gain = type === 'bard' ? 2 : 1;
      add({ type: 'gather' }, `Gather ${gain} suppl${gain > 1 ? 'ies' : 'y'}`,
        here.burned ? 'This village has burned down. Rebuild it first.'
          : here.goblins ? 'Bonk the goblins here before the villagers will trade.'
          : p.supplies >= SUPPLY_LIMIT ? `You can carry at most ${SUPPLY_LIMIT} supplies.` : null);
    }

    if (place.village && here.burned) {
      const cost = type === 'cleric' ? 0 : REBUILD_COST;
      add({ type: 'rebuild' }, `Rebuild the village (${cost} suppl${cost === 1 ? 'y' : 'ies'})`,
        here.goblins ? 'Bonk the goblins here first.'
          : p.supplies < cost ? `Rebuilding takes ${cost} supplies.` : null);
    }

    if (p.at !== 'capital') {
      const cost = type === 'smith' ? 0 : FORTIFY_COST;
      add({ type: 'fortify' }, `Build a palisade (${cost} suppl${cost === 1 ? 'y' : 'ies'})`,
        here.palisade ? 'There is already a palisade here.'
          : state.palisadesLeft <= 0 ? 'All the palisades are built.'
          : p.supplies < cost ? `A palisade takes ${cost} supply.` : null);
    }

    if (place.warren && !here.collapsed) {
      add({ type: 'collapse' }, `Collapse the warren (${COLLAPSE_COST} supplies)`,
        here.goblins ? 'Bonk every goblin here first.'
          : state.mobs.some((m) => m.at === p.at) ? 'Beat the Goblin Mob here first.'
          : p.supplies < COLLAPSE_COST ? `Collapsing a warren takes ${COLLAPSE_COST} supplies.` : null);
    }

    for (const other of state.players) {
      if (other.id === p.id || other.at !== p.at) continue;
      add({ type: 'give', to: other.id }, `Give 1 supply to ${other.name}`,
        !p.supplies ? 'You have no supplies to give.'
          : other.supplies >= SUPPLY_LIMIT ? `${other.name} can't carry any more.` : null);
    }
    return list;
  }

  function sameAction(a, b) {
    return a.type === b.type && a.to === b.to && a.mob === b.mob;
  }

  // Do one action for the current hero. The turn ends by itself when the
  // hero runs out of actions, or with { type: 'endTurn' }.
  function act(state, action) {
    if (state.phase !== 'actions') throw new Error('It is not time for hero actions.');
    if (!action) throw new Error('Missing action.');
    const p = hero(state);
    if (action.type === 'endTurn') {
      state.actionLog.push({ turn: state.turnNumber, player: p.id, type: 'endTurn' });
      return goblinTurn(state);
    }
    const option = availableActions(state).find((o) => sameAction(o.action, action));
    if (!option) throw new Error('That action is not possible here.');
    if (!option.ok) throw new Error(option.reason);

    const here = state.territories[p.at];
    let cost = 1;
    let note = {};
    switch (action.type) {
      case 'move':
        note = { from: p.at };
        p.at = action.to;
        break;
      case 'bonk': {
        const hit = p.hero === 'wizard' ? here.goblins : p.hero === 'knight' ? 2 : 1;
        const removed = Math.min(hit, here.goblins);
        here.goblins -= removed;
        note = { removed };
        break;
      }
      case 'bonkMob':
        cost = mobCost(state);
        state.mobs = state.mobs.filter((m) => m.id !== action.mob);
        break;
      case 'gather': {
        const gain = Math.min(p.hero === 'bard' ? 2 : 1, SUPPLY_LIMIT - p.supplies);
        p.supplies += gain;
        note = { gain };
        break;
      }
      case 'rebuild':
        p.supplies -= p.hero === 'cleric' ? 0 : REBUILD_COST;
        here.burned = false;
        break;
      case 'fortify':
        p.supplies -= p.hero === 'smith' ? 0 : FORTIFY_COST;
        here.palisade = true;
        state.palisadesLeft -= 1;
        break;
      case 'collapse':
        p.supplies -= COLLAPSE_COST;
        here.collapsed = true;
        break;
      case 'give':
        p.supplies -= 1;
        state.players[action.to].supplies += 1;
        break;
    }
    state.actionsLeft -= cost;
    state.actionLog.push({ turn: state.turnNumber, player: p.id, ...action, at: p.at, ...note });

    if (action.type === 'collapse' && openWarrens(state).length === 0) {
      return endGame(state, true, 'Every warren has collapsed. The goblins have nowhere left to come from!');
    }
    if (state.actionsLeft <= 0) goblinTurn(state);
  }

  function openWarrens(state) {
    return TERRITORY_IDS.filter((id) => MAP[id].warren && !state.territories[id].collapsed);
  }

  // ---------- The goblins' turn ----------

  // Runs after every hero's turn: turn over a War Horn card, raid, then the
  // Goblin Mobs march. What happened is kept in state.lastGoblinTurn.
  function goblinTurn(state) {
    const report = { after: state.turn, horn: null, events: [] };
    state.lastGoblinTurn = report;
    const events = report.events;

    if (!state.hornDeck.length) {
      return endGame(state, false, 'The War Horn deck ran out. The Goblin King has arrived!');
    }
    const card = state.hornDeck.pop();
    state.hornDiscard.push(card);
    report.horn = card.type;

    let raids = RAID_RATES[state.rateIndex];
    let march = true;
    switch (card.type) {
      case 'horn': {
        state.rateIndex = Math.min(state.rateIndex + 1, RAID_RATES.length - 1);
        raids = RAID_RATES[state.rateIndex];
        const open = openWarrens(state);
        if (open.length) {
          const from = open[Math.floor(state.random() * open.length)];
          state.mobCount += 1;
          state.mobs.push({ id: `mob-${state.mobCount}`, at: from, fresh: true });
          events.push({ type: 'mob', at: from });
        }
        break;
      }
      case 'feast': raids = 0; break;
      case 'wagon':
        for (const p of state.players) p.supplies = Math.min(SUPPLY_LIMIT, p.supplies + 1);
        events.push({ type: 'wagon' });
        break;
      case 'mud': march = false; break;
      case 'sneaky': raids += 1; break;
      case 'rumble':
        for (const id of openWarrens(state)) addGoblin(state, id, events);
        break;
    }

    for (let i = 0; i < raids && state.phase !== 'gameOver'; i++) {
      const id = drawRaid(state);
      if (state.territories[id].collapsed) {
        events.push({ type: 'quietWarren', at: id });
        continue;
      }
      events.push({ type: 'raid', at: id });
      addGoblin(state, id, events);
    }

    if (march) marchMobs(state, events);
    if (state.phase === 'gameOver') return;

    state.turn = (state.turn + 1) % state.players.length;
    state.turnNumber += 1;
    state.actionsLeft = ACTIONS_PER_TURN;
  }

  // Each Goblin Mob takes one step toward the Capital and leaves a goblin
  // where it lands. A palisade in the way gets smashed instead, and a Mob that
  // reaches the Capital batters the gate. A Mob that only just came out of
  // its warren waits until next time.
  function marchMobs(state, events) {
    for (const mob of state.mobs.slice()) {
      if (state.phase === 'gameOver') return;
      if (mob.fresh) { delete mob.fresh; continue; }
      const next = stepToward(mob.at, 'capital');
      if (next === 'capital') {
        state.mobs = state.mobs.filter((m) => m !== mob);
        events.push({ type: 'mobAtGate', from: mob.at });
        damageGate(state, events, 'A Goblin Mob battered the Capital gate');
        continue;
      }
      const t = state.territories[next];
      if (t.palisade) {
        t.palisade = false;
        state.palisadesLeft += 1;
        events.push({ type: 'smashed', at: next, from: mob.at });
        continue;
      }
      events.push({ type: 'march', from: mob.at, at: next });
      mob.at = next;
      addGoblin(state, next, events);
    }
  }

  // ---------- Online play ----------

  // Everything is on the table in this game, except the order of the decks.
  function viewFor(state) {
    const { random, ...rest } = state;
    const view = JSON.parse(JSON.stringify(rest));
    view.raidDeck = state.raidDeck.map(() => null);
    view.hornDeck = state.hornDeck.map(() => null);
    return view;
  }

  // A move sent by a player: any action from availableActions, or endTurn.
  function applyAction(state, player, action) {
    if (player !== state.turn) throw new Error('Not your turn.');
    return act(state, action);
  }

  const TMG = {
    REGIONS, REGION_ORDER, MAP, TERRITORY_IDS, HEROES, HORN_CARDS, DIFFICULTY, RAID_RATES,
    ACTIONS_PER_TURN, MAX_GOBLINS, SUPPLY_LIMIT, PALISADES, GATE_STRENGTH,
    COLLAPSE_COST, FORTIFY_COST, REBUILD_COST, MOB_COST,
    distance, stepToward, shuffle, buildHornDeck, hornCount,
    createGame, availableActions, moveTargets, act, addGoblin, goblinTurn, openWarrens,
    viewFor, applyAction,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = TMG;
  else root.TMG = TMG;
})(typeof window !== 'undefined' ? window : globalThis);
