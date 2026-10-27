// Computer heroes: a simple, readable strategy. Each action, pick the most
// pressing place to be, go there, and deal with it. They are not perfect,
// so a team of people should do better.

(function (root) {
  'use strict';
  const TMG = root.TMG || (typeof require !== 'undefined' ? require('./rules.js') : null);

  // How much the hero wants to be in each territory right now. Bigger is more
  // urgent; every step away makes it a bit less worth it.
  function pickGoal(state, p) {
    const want = {};
    const bump = (id, value) => { want[id] = Math.max(want[id] || -Infinity, value); };
    const collapsing = p.supplies >= TMG.COLLAPSE_COST;

    for (const id of TMG.TERRITORY_IDS) {
      const place = TMG.MAP[id];
      const t = state.territories[id];
      if (t.goblins === TMG.MAX_GOBLINS) bump(id, place.village && !t.burned ? 11 : 9);
      if (place.warren && !t.collapsed && collapsing) bump(id, 10);
      if (place.village && !t.burned && !collapsing) bump(id, 7 - t.goblins);
      if (place.village && t.burned && (p.hero === 'cleric' || p.supplies >= TMG.REBUILD_COST + 1)) bump(id, 6);
    }
    for (const mob of state.mobs) {
      bump(mob.at, 14 - 3 * TMG.distance(mob.at, 'capital'));
    }

    let best = p.at;
    let bestScore = -Infinity;
    for (const [id, value] of Object.entries(want)) {
      const steps = TMG.distance(p.at, id);
      const score = value - 2 * (p.hero === 'ranger' ? Math.ceil(steps / 2) : steps);
      if (score > bestScore) { best = id; bestScore = score; }
    }
    return best;
  }

  function chooseAction(state) {
    const p = state.players[state.turn];
    const options = TMG.availableActions(state).filter((o) => o.ok);
    const find = (type) => options.find((o) => o.action.type === type);
    const here = state.territories[p.at];
    const place = TMG.MAP[p.at];

    if (find('collapse')) return find('collapse').action;
    if (find('bonkMob')) return find('bonkMob').action;
    if (find('rebuild') && (p.hero === 'cleric' || p.supplies > TMG.REBUILD_COST)) return find('rebuild').action;

    // Clear the way at a warren we're about to collapse, or a village we want to use.
    const wantHere = here.goblins >= 2 ||
      (here.goblins && (place.warren || place.village));
    if (wantHere && find('bonk')) return find('bonk').action;

    // A teammate at this warren who could collapse it with one more supply.
    const give = place.warren && options.find((o) => o.action.type === 'give' &&
      state.players[o.action.to].supplies === TMG.COLLAPSE_COST - 1 && p.supplies < TMG.COLLAPSE_COST);
    if (give) return give.action;

    // The Smith blocks a Goblin Mob's road toward the Capital.
    if (p.hero === 'smith' && find('fortify') &&
        state.mobs.some((m) => TMG.stepToward(m.at, 'capital') === p.at)) return find('fortify').action;

    if (find('gather') && p.supplies < TMG.COLLAPSE_COST + 1) return find('gather').action;

    const goal = pickGoal(state, p);
    if (goal === p.at) {
      if (find('bonk')) return find('bonk').action;
      if (find('gather')) return find('gather').action;
      return { type: 'endTurn' };
    }
    let move = null;
    for (const o of options) {
      if (o.action.type !== 'move') continue;
      if (!move || TMG.distance(o.action.to, goal) < TMG.distance(move.to, goal)) move = o.action;
    }
    return move || { type: 'endTurn' };
  }

  // Heroes that work well together, for filling empty seats.
  const PICK_ORDER = ['knight', 'bard', 'wizard', 'ranger', 'cleric', 'smith'];

  root.Bots = { chooseAction, pickGoal, PICK_ORDER };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Bots;
})(typeof window !== 'undefined' ? window : globalThis);
