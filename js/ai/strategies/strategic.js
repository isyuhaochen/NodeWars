(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;
  const game = NW.game;
  const A = NW.ai.common;

  function threatScore(castle, faction) {
    const hostileIncoming = A.hostileIncoming(castle, faction);
    const border = A.adjacentHostileCount(castle, faction);
    const friendlyIncoming = A.friendlyIncoming(castle, faction);
    return hostileIncoming * CONFIG.aiThreatWeight + border * 9 - friendlyIncoming * 0.35;
  }

  function chooseReinforcementTarget(faction) {
    let best = null;
    let bestScore = 0;

    for (const castle of A.ownedCastles(faction)) {
      const pressure = threatScore(castle, faction);
      const reserve = castle.troops + A.friendlyIncoming(castle, faction);
      const need = pressure - reserve + CONFIG.aiReinforceMargin;
      const score = need + A.castleValue(castle) * 0.08;
      if (need > 0 && score > bestScore) {
        bestScore = score;
        best = castle;
      }
    }

    return best;
  }

  function chooseReinforcementSource(faction, target, params) {
    let best = null;
    let bestScore = Infinity;

    for (const source of A.ownedCastles(faction)) {
      if (source === target || !NW.canAttack(source, target)) continue;
      const surplus = source.troops - params.threshold - threatScore(source, faction) * 0.4;
      if (surplus <= 4) continue;

      const score = A.routeDistance(source, target) - surplus * 8;
      if (score < bestScore) {
        bestScore = score;
        best = source;
      }
    }

    return best;
  }

  function targetScore(source, target, faction, force, focusId) {
    const defense = A.effectiveDefense(target, faction);
    const committed = A.friendlyIncoming(target, faction);
    let score = A.routeDistance(source, target);

    score += defense * 7.6;
    score -= A.castleValue(target);
    score -= A.adjacentFriendlyCount(target, faction) * 34;
    score += A.adjacentHostileCount(source, faction) * 8;

    if (target.owner === "neutral") score -= 150;
    if (target.id === focusId) score -= 95;
    if (force + committed <= defense * 0.72) score += 260;
    if (committed > defense * 1.5 && target.owner !== "neutral") score += 180;

    return score;
  }

  function chooseFocusTarget(faction, params) {
    const memory = A.memoryFor(faction);
    const current = game.castles[memory.focusTargetId];
    if (current && !NW.sameTeam(current.owner, faction) && game.simRng() < CONFIG.aiFocusRetain) return current;

    let best = null;
    let bestScore = Infinity;

    for (const source of A.ownedCastles(faction)) {
      if (source.troops <= params.threshold) continue;
      const force = Math.floor(source.troops * params.ratio);
      for (const target of A.reachableTargets(source, faction)) {
        const score = targetScore(source, target, faction, force, -1);
        if (score < bestScore) {
          bestScore = score;
          best = target;
        }
      }
    }

    memory.focusTargetId = best ? best.id : null;
    return best;
  }

  function chooseAttackTarget(source, faction, params, focus) {
    const force = Math.floor(source.troops * params.ratio);
    let best = null;
    let bestScore = Infinity;
    const focusId = focus ? focus.id : -1;

    for (const target of A.reachableTargets(source, faction)) {
      const score = targetScore(source, target, faction, force, focusId);
      if (score < bestScore) {
        bestScore = score;
        best = target;
      }
    }

    return best;
  }

  function frontSteps(start, faction) {
    if (A.adjacentHostileCount(start, faction) > 0) return 0;
    const queue = [{ castle: start, steps: 0 }];
    const seen = new Set([start.id]);

    for (let qi = 0; qi < queue.length; qi++) {
      const item = queue[qi];
      if (item.steps >= 5) continue;
      for (const id of item.castle.adj) {
        if (seen.has(id)) continue;
        const next = game.castles[id];
        if (!next || !NW.sameTeam(next.owner, faction)) continue;
        if (A.adjacentHostileCount(next, faction) > 0) return item.steps + 1;
        seen.add(id);
        queue.push({ castle: next, steps: item.steps + 1 });
      }
    }

    return 99;
  }

  function chooseSupportTarget(source, faction) {
    let best = null;
    let bestScore = -Infinity;
    const sourceFront = frontSteps(source, faction);

    for (const target of A.ownedCastles(faction)) {
      if (target === source || !NW.canAttack(source, target)) continue;

      const targetFront = frontSteps(target, faction);
      const movesForward = targetFront < sourceFront;
      const pressure = threatScore(target, faction);
      const front = A.adjacentHostileCount(target, faction);
      if (!movesForward && front === 0 && pressure <= 0 && target.troops >= target.maxTroops * 0.9) continue;

      const room = Math.max(0, target.maxTroops - target.troops);
      const overStack = Math.max(0, target.troops - target.maxTroops);
      const stackPenalty = Math.min(42, overStack * 0.16);
      const score = (sourceFront - targetFront) * 80 + front * 70 + pressure * 5 + room * 0.6 - stackPenalty - A.routeDistance(source, target) * 0.025;
      if (score > bestScore) {
        bestScore = score;
        best = target;
      }
    }

    return bestScore > 0 ? best : null;
  }

  function runStrategicAI(faction, params) {
    const owned = A.ownedCastles(faction).sort((a, b) => b.troops - a.troops);
    if (!owned.length) return 0;

    let orders = 0;
    const reinforceTarget = chooseReinforcementTarget(faction);
    if (reinforceTarget) {
      const source = chooseReinforcementSource(faction, reinforceTarget, params);
      if (source && NW.sendArmy(source, reinforceTarget, Math.min(0.45, params.ratio))) orders++;
    }

    const focus = chooseFocusTarget(faction, params);

    for (const source of owned) {
      if (orders >= CONFIG.aiMaxOrdersPerTick) break;
      if (source === reinforceTarget) continue;
      if (Math.floor(source.troops) <= params.threshold) continue;

      const force = Math.floor(source.troops * params.ratio);
      if (force < 1) continue;

      const target = chooseAttackTarget(source, faction, params, focus);
      const capped = source.troops >= source.maxTroops * 0.94;
      if (!target) {
        if (capped) {
          const support = chooseSupportTarget(source, faction);
          if (support && NW.sendArmy(source, support, Math.min(0.55, Math.max(0.38, params.ratio)))) orders++;
        }
        continue;
      }

      const defense = A.effectiveDefense(target, faction);
      const committed = A.friendlyIncoming(target, faction);
      const sendRatio = capped ? Math.max(params.ratio, 0.72) : params.ratio;
      const sendForce = Math.floor(source.troops * sendRatio);
      const canPressure = force + committed > defense * 0.72;
      const cappedPressure = capped && sendForce + committed > defense * 0.54;
      if (canPressure || cappedPressure || target.owner === "neutral" || capped || game.simRng() < params.aggression) {
        if (NW.sendArmy(source, target, sendRatio)) orders++;
      }
    }

    return orders;
  }

  NW.ai.strategic = {
    run: runStrategicAI,
    chooseFocusTarget,
    chooseReinforcementTarget,
    chooseSupportTarget,
    frontSteps,
    threatScore,
    targetScore,
  };
})();
