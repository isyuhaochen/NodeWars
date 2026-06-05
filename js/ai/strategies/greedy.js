(function () {
  "use strict";

  const NW = window.NodeWars;
  const game = NW.game;
  const A = NW.ai.common;

  function scoreTarget(source, target, force) {
    const road = A.routeDistance(source, target);
    let score = road + A.effectiveDefense(target, source.owner) * 8;

    if (force <= target.troops) score += 600;
    if (target.owner === "neutral") score -= 130;
    if (NW.isHumanFaction(target.owner)) score += 55;

    return score;
  }

  function chooseTarget(source, force, faction) {
    const candidates = A.reachableTargets(source, faction);
    if (!candidates.length) return null;

    let best = null;
    let bestScore = Infinity;

    for (const target of candidates) {
      const score = scoreTarget(source, target, force);
      if (score < bestScore) {
        bestScore = score;
        best = target;
      }
    }

    return best;
  }

  function runGreedyAI(faction, params) {
    const owned = A.ownedCastles(faction);
    if (!owned.length) return 0;

    let orders = 0;
    for (const castle of owned) {
      if (orders >= NW.CONFIG.aiMaxOrdersPerTick) break;
      if (Math.floor(castle.troops) <= params.threshold) continue;

      const force = Math.floor(castle.troops * params.ratio);
      if (force < 1) continue;

      const target = chooseTarget(castle, force, faction);
      if (!target) continue;

      const capturable = force > A.effectiveDefense(target, faction);
      if (capturable || target.owner === "neutral" || game.simRng() < params.aggression) {
        if (NW.sendArmy(castle, target, params.ratio)) orders++;
      }
    }
    return orders;
  }

  NW.ai.greedy = {
    run: runGreedyAI,
    chooseTarget,
    scoreTarget,
  };
})();
