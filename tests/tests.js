// Rules checks. Open tests/tests.html in a browser to run them.

(function () {
  'use strict';
  const results = [];
  function test(name, fn) {
    try { fn(); results.push({ name, ok: true }); }
    catch (e) { results.push({ name, ok: false, error: e.message }); }
  }
  function eq(actual, expected, msg) {
    if (JSON.stringify(actual) !== JSON.stringify(expected)) {
      throw new Error(`${msg || 'Expected'} ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
    }
  }
  function throws(fn, msg) {
    let threw = false;
    try { fn(); } catch (e) { threw = true; }
    if (!threw) throw new Error(msg || 'Expected an error');
  }

  // A 2-hero game with an empty board, so each check sets up only what it needs.
  function game(heroes = ['knight', 'bard'], difficulty = 'normal') {
    const s = TMG.createGame({ players: heroes.map((hero, i) => ({ name: 'P' + i, hero })), difficulty });
    for (const id of TMG.TERRITORY_IDS) s.territories[id].goblins = 0;
    return s;
  }
  const quietHorn = (s) => { s.hornDeck.push({ id: 'test-quiet', type: 'quiet' }); };
  const can = (s, type, extra = {}) => {
    const o = TMG.availableActions(s).find((x) => x.action.type === type &&
      Object.entries(extra).every(([k, v]) => x.action[k] === v));
    return o ? o.ok : null;
  };

  // ---------- Map ----------

  test('Map has the Capital, 4 regions of 5, 8 villages and 4 warrens', () => {
    eq(TMG.TERRITORY_IDS.length, 21);
    eq(TMG.TERRITORY_IDS.filter((id) => TMG.MAP[id].village).length, 8);
    eq(TMG.TERRITORY_IDS.filter((id) => TMG.MAP[id].warren).length, 4);
  });
  test('Roads go both ways', () => {
    for (const id of TMG.TERRITORY_IDS) {
      for (const n of TMG.MAP[id].neighbors) eq(TMG.MAP[n].neighbors.includes(id), true, `${n} back to ${id}`);
    }
  });
  test('Every warren is 3 steps from the Capital', () => {
    for (const id of TMG.TERRITORY_IDS.filter((t) => TMG.MAP[t].warren)) eq(TMG.distance(id, 'capital'), 3, id);
  });
  test('Map positions fit on the board', () => {
    for (const id of TMG.TERRITORY_IDS) {
      const { x, y } = TMG.MAP[id];
      eq(x >= 0 && x <= 100 && y >= 0 && y <= 100, true, `${id} at ${x},${y}`);
    }
  });

  // ---------- Setup ----------

  test('Setup places 12 goblins and puts heroes in the Capital', () => {
    const s = TMG.createGame({ players: [{ name: 'A', hero: 'knight' }, { name: 'B', hero: 'bard' }] });
    eq(TMG.TERRITORY_IDS.reduce((sum, id) => sum + s.territories[id].goblins, 0), 12);
    eq(s.players.map((p) => p.at), ['capital', 'capital']);
    eq(s.players.map((p) => p.supplies), [2, 2]);
  });
  test('The same hero cannot be picked twice', () => {
    throws(() => TMG.createGame({ players: [{ name: 'A', hero: 'knight' }, { name: 'B', hero: 'knight' }] }));
  });
  test('War Horns scale with team size', () => {
    eq([1, 2, 3, 4].map((n) => TMG.hornCount('normal', n)), [8, 6, 4, 3]);
    eq(TMG.hornCount('easy', 4), 2);
  });
  test('Horn deck spreads War Horns out, one per pile', () => {
    const deck = TMG.buildHornDeck(5);
    eq(deck.filter((c) => c.type === 'horn').length, 5);
    eq(deck.length, 22);
    const pileSizes = [5, 5, 4, 4, 4]; // 17 events dealt into 5 piles, plus a horn each
    let start = 0;
    for (const size of pileSizes) {
      eq(deck.slice(start, start + size).filter((c) => c.type === 'horn').length, 1, 'Horns in pile');
      start += size;
    }
  });

  // ---------- Hero actions ----------

  test('Move goes along roads only', () => {
    const s = game();
    eq(TMG.moveTargets(s).sort(), ['fen-I', 'hills-I', 'peaks-I', 'wood-I']);
    TMG.act(s, { type: 'move', to: 'peaks-I' });
    eq(s.players[0].at, 'peaks-I');
    eq(s.actionsLeft, 3);
    throws(() => TMG.act(s, { type: 'move', to: 'peaks-W' }), 'Too far');
  });
  test('Ranger moves up to 2 territories', () => {
    const s = game(['ranger', 'bard']);
    eq(TMG.moveTargets(s).includes('peaks-A'), true);
    eq(TMG.moveTargets(s).includes('peaks-C'), false);
  });
  test('Bonk: normal heroes 1, Knight 2, Wizard all', () => {
    for (const [hero, left] of [['bard', 2], ['knight', 1], ['wizard', 0]]) {
      const s = game([hero, hero === 'bard' ? 'knight' : 'bard']);
      s.territories['peaks-I'].goblins = 3;
      s.players[0].at = 'peaks-I';
      TMG.act(s, { type: 'bonk' });
      eq(s.territories['peaks-I'].goblins, left, hero);
    }
  });
  test('Gather needs a village with no goblins; Bard gets 2', () => {
    const s = game(['bard', 'knight']);
    s.players[0].at = 'peaks-A';
    s.territories['peaks-A'].goblins = 1;
    eq(can(s, 'gather'), false);
    TMG.act(s, { type: 'bonk' });
    TMG.act(s, { type: 'gather' });
    eq(s.players[0].supplies, 4);
  });
  test('Cannot gather past the supply limit', () => {
    const s = game();
    s.players[0].at = 'peaks-A';
    s.players[0].supplies = TMG.SUPPLY_LIMIT;
    eq(can(s, 'gather'), false);
  });
  test('Burned village must be rebuilt; Cleric does it for free', () => {
    const s = game(['cleric', 'bard']);
    s.players[0].at = 'peaks-A';
    s.territories['peaks-A'].burned = true;
    eq(can(s, 'gather'), false);
    TMG.act(s, { type: 'rebuild' });
    eq(s.players[0].supplies, 2, 'Free for the Cleric');
    eq(can(s, 'gather'), true);
  });
  test('Palisade costs 1 supply, Smith builds free, none in the Capital', () => {
    const s = game(['smith', 'bard']);
    eq(can(s, 'fortify'), null, 'No palisades in the Capital');
    s.players[0].at = 'peaks-I';
    TMG.act(s, { type: 'fortify' });
    eq(s.players[0].supplies, 2);
    eq(s.palisadesLeft, TMG.PALISADES - 1);
    eq(can(s, 'fortify'), false, 'Already one here');
  });
  test('Collapse needs a clear warren and 3 supplies', () => {
    const s = game();
    const p = s.players[0];
    p.at = 'peaks-W';
    s.territories['peaks-W'].goblins = 1;
    p.supplies = 3;
    eq(can(s, 'collapse'), false, 'Goblins in the way');
    TMG.act(s, { type: 'bonk' });
    TMG.act(s, { type: 'collapse' });
    eq(s.territories['peaks-W'].collapsed, true);
    eq(p.supplies, 0);
  });
  test('Collapsing the last warren wins', () => {
    const s = game();
    for (const id of ['wood-W', 'fen-W', 'hills-W']) s.territories[id].collapsed = true;
    s.players[0].at = 'peaks-W';
    s.players[0].supplies = 3;
    TMG.act(s, { type: 'collapse' });
    eq(s.phase, 'gameOver');
    eq(s.result.won, true);
  });
  test('Give 1 supply to a hero in the same place', () => {
    const s = game();
    TMG.act(s, { type: 'give', to: 1 });
    eq(s.players.map((p) => p.supplies), [1, 3]);
    s.players[1].at = 'peaks-I';
    eq(can(s, 'give', { to: 1 }), null, 'Not in the same place');
  });
  test('Beating a Goblin Mob takes 2 actions, or 1 for the Knight', () => {
    for (const [hero, left] of [['bard', 2], ['knight', 3]]) {
      const s = game([hero, hero === 'bard' ? 'knight' : 'bard']);
      s.mobs.push({ id: 'mob-x', at: 'capital' });
      TMG.act(s, { type: 'bonkMob', mob: 'mob-x' });
      eq(s.mobs.length, 0);
      eq(s.actionsLeft, left, hero);
    }
  });
  test('A Goblin Mob needs 2 actions left', () => {
    const s = game();
    s.players[0].hero = 'bard';
    s.mobs.push({ id: 'mob-x', at: 'capital' });
    s.actionsLeft = 1;
    eq(can(s, 'bonkMob', { mob: 'mob-x' }), false);
  });

  // ---------- Goblins ----------

  test('4th goblin Rampages: village burns, neighbors get a goblin', () => {
    const s = game();
    s.territories['peaks-A'].goblins = 3;
    const events = [];
    TMG.addGoblin(s, 'peaks-A', events);
    eq(s.rampages, 1);
    eq(s.territories['peaks-A'].goblins, 3);
    eq(s.territories['peaks-A'].burned, true);
    for (const n of TMG.MAP['peaks-A'].neighbors) eq(s.territories[n].goblins, 1, n);
  });
  test('Rampages chain, but each territory only once', () => {
    const s = game();
    s.territories['peaks-A'].goblins = 3;
    s.territories['peaks-C'].goblins = 3;
    TMG.addGoblin(s, 'peaks-A', []);
    eq(s.rampages, 2);
    eq(s.territories['peaks-W'].goblins, 1, 'Spilled from Craghollow');
  });
  test('Palisades stop spilling goblins', () => {
    const s = game();
    s.territories['peaks-A'].goblins = 3;
    s.territories['peaks-I'].palisade = true;
    TMG.addGoblin(s, 'peaks-A', []);
    eq(s.territories['peaks-I'].goblins, 0);
  });
  test('Goblins spilling into a full Capital hit the gate', () => {
    const s = game();
    s.territories.capital.goblins = 3;
    s.territories['peaks-I'].goblins = 3;
    TMG.addGoblin(s, 'peaks-I', []);
    eq(s.gate, TMG.GATE_STRENGTH - 1);
  });
  test('Reaching the Rampage limit loses', () => {
    const s = game();
    s.rampages = s.rampageLimit - 1;
    s.territories['peaks-I'].goblins = 3;
    TMG.addGoblin(s, 'peaks-I', []);
    eq(s.phase, 'gameOver');
    eq(s.result.won, false);
  });
  test('Ending a turn raids, then passes to the next hero', () => {
    const s = game();
    quietHorn(s);
    s.raidDeck.push('peaks-C');
    TMG.act(s, { type: 'endTurn' });
    eq(s.territories['peaks-C'].goblins, 1);
    eq(s.lastGoblinTurn.horn, 'quiet');
    eq(s.turn, 1);
    eq(s.actionsLeft, TMG.ACTIONS_PER_TURN);
  });
  test('Running out of actions ends the turn', () => {
    const s = game();
    quietHorn(s);
    for (let i = 0; i < 4; i++) TMG.act(s, { type: 'move', to: i % 2 ? 'capital' : 'peaks-I' });
    eq(s.turn, 1);
  });
  test('Collapsed warrens stay quiet when raided', () => {
    const s = game();
    quietHorn(s);
    s.territories['peaks-W'].collapsed = true;
    s.raidDeck.push('peaks-W');
    TMG.act(s, { type: 'endTurn' });
    eq(s.territories['peaks-W'].goblins, 0);
  });
  test('War Horn speeds up raids and sends out a Goblin Mob', () => {
    const s = game();
    s.hornDeck.push({ id: 'test-horn', type: 'horn' });
    TMG.act(s, { type: 'endTurn' });
    eq(s.rateIndex, 1);
    eq(s.mobs.length, 1);
    eq(TMG.MAP[s.mobs[0].at].warren, true);
  });
  test('Goblin Mobs march toward the Capital and leave a goblin', () => {
    const s = game();
    quietHorn(s);
    s.mobs.push({ id: 'mob-x', at: 'peaks-W' });
    s.raidDeck.push('fen-C');
    TMG.act(s, { type: 'endTurn' });
    eq(TMG.distance(s.mobs[0].at, 'capital'), 2);
    eq(s.territories[s.mobs[0].at].goblins, 1);
  });
  test('A palisade in the way gets smashed instead', () => {
    const s = game();
    quietHorn(s);
    s.mobs.push({ id: 'mob-x', at: 'peaks-I' });
    s.territories['peaks-A'].palisade = true;
    s.mobs[0].at = 'peaks-C';
    const next = TMG.stepToward('peaks-C', 'capital');
    s.territories[next].palisade = true;
    s.palisadesLeft -= 1;
    s.raidDeck.push('fen-C');
    TMG.act(s, { type: 'endTurn' });
    eq(s.mobs[0].at, 'peaks-C', 'Mob stays put');
    eq(s.territories[next].palisade, false);
  });
  test('A Goblin Mob reaching the Capital hits the gate', () => {
    const s = game();
    quietHorn(s);
    s.mobs.push({ id: 'mob-x', at: 'peaks-I' });
    s.raidDeck.push('fen-C');
    TMG.act(s, { type: 'endTurn' });
    eq(s.mobs.length, 0);
    eq(s.gate, TMG.GATE_STRENGTH - 1);
  });
  test('Empty War Horn deck loses', () => {
    const s = game();
    s.hornDeck = [];
    TMG.act(s, { type: 'endTurn' });
    eq(s.phase, 'gameOver');
    eq(s.result.won, false);
  });

  // ---------- Whole games and online play ----------

  test('Computer heroes finish games for every team size and difficulty', () => {
    for (let heroes = 1; heroes <= 4; heroes++) {
      for (const difficulty of Object.keys(TMG.DIFFICULTY)) {
        for (let g = 0; g < 5; g++) {
          const s = TMG.createGame({
            players: Bots.PICK_ORDER.slice(0, heroes).map((hero, i) => ({ name: 'Bot' + i, hero, isBot: true })),
            difficulty,
          });
          let guard = 0;
          while (s.phase !== 'gameOver' && guard++ < 2000) TMG.act(s, Bots.chooseAction(s));
          eq(s.phase, 'gameOver', `${heroes} heroes, ${difficulty}`);
          for (const p of s.players) eq(p.supplies >= 0 && p.supplies <= TMG.SUPPLY_LIMIT, true, 'Supplies in range');
          for (const id of TMG.TERRITORY_IDS) eq(s.territories[id].goblins <= TMG.MAX_GOBLINS, true, 'Goblins in range');
        }
      }
    }
  });
  test('Online view hides the deck order and sends no functions', () => {
    const s = game();
    const view = TMG.viewFor(s);
    eq(view.hornDeck.length, s.hornDeck.length);
    eq(view.hornDeck.every((c) => c === null), true);
    eq(view.raidDeck.every((c) => c === null), true);
    eq('random' in view, false);
  });
  test('Actions from the wrong player are rejected', () => {
    const s = game();
    throws(() => TMG.applyAction(s, 1, { type: 'endTurn' }));
    TMG.applyAction(s, 0, { type: 'move', to: 'peaks-I' });
    eq(s.players[0].at, 'peaks-I');
  });

  // Show results.
  const passed = results.filter((r) => r.ok).length;
  const out = document.getElementById('results');
  out.innerHTML = `<h2 class="${passed === results.length ? 'ok' : 'bad'}">${passed} of ${results.length} checks passed</h2>` +
    results.map((r) => `<div class="${r.ok ? 'ok' : 'bad'}">${r.ok ? '✔' : '✘'} ${r.name}${r.ok ? '' : ' — ' + r.error}</div>`).join('');
  window.testResults = { passed, total: results.length, failed: results.filter((r) => !r.ok) };
})();
