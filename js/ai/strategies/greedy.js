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

  function chooseSupportTarget(source, faction) {
    let best = null;
    let bestScore = -Infinity;

    for (const target of A.ownedCastles(faction)) {
      if (target === source || !NW.canAttack(source, target)) continue;
      const front = A.adjacentHostileCount(target, faction);
      if (front === 0 && target.troops >= target.maxTroops * 0.9) continue;
      const room = Math.max(0, target.maxTroops - target.troops);
      const overStack = Math.max(0, target.troops - target.maxTroops);
      const score = front * 80 + room - Math.min(36, overStack * 0.14) - A.routeDistance(source, target) * 0.03;
      if (score > bestScore) {
        bestScore = score;
        best = target;
      }
    }

    return bestScore > -10 ? best : null;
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
      const capped = castle.troops >= castle.maxTroops * 0.94;
      if (!target) {
        if (capped) {
          const support = chooseSupportTarget(castle, faction);
          if (support && NW.sendArmy(castle, support, Math.min(0.55, Math.max(0.38, params.ratio)))) orders++;
        }
        continue;
      }

      const sendRatio = capped ? Math.max(params.ratio, 0.72) : params.ratio;
      const sendForce = Math.floor(castle.troops * sendRatio);
      const capturable = force > A.effectiveDefense(target, faction);
      const cappedPressure = capped && sendForce > A.effectiveDefense(target, faction) * 0.54;
      if (capturable || cappedPressure || target.owner === "neutral" || capped || game.simRng() < params.aggression) {
        if (NW.sendArmy(castle, target, sendRatio)) orders++;
      }
    }
    return orders;
  }

  NW.ai.greedy = {
    run: runGreedyAI,
    chooseTarget,
    chooseSupportTarget,
    scoreTarget,
  };
})();
