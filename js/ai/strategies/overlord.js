(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;
  const game = NW.game;
  const A = NW.ai.common;
  let passCache = null;

  function finiteOr(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
  }

  function clamp(v, lo, hi, fallback) {
    const value = finiteOr(v, fallback !== undefined ? fallback : lo);
    return Math.max(lo, Math.min(hi, value));
  }

  function safeRatio(numerator, denominator, fallback) {
    const fb = finiteOr(fallback, 0);
    return Number.isFinite(numerator) && Number.isFinite(denominator) && denominator > 0 ? numerator / denominator : fb;
  }

  function paramsWithOverdrive(params) {
    const p = params || (NW.aiDifficultyParams ? NW.aiDifficultyParams() : {});
    return {
      threshold: Math.max(0, finiteOr(p.threshold, 20) * 0.54),
      minInterval: Math.max(0.1, finiteOr(p.minInterval, 2.9)),
      maxInterval: Math.max(0.1, finiteOr(p.maxInterval, 5.6)),
      ratio: clamp(Math.max(finiteOr(p.ratio, 0.5), 0.72), 0.01, 0.97, 0.72),
      aggression: clamp(Math.max(finiteOr(p.aggression, 0.28), 0.84), 0, 1, 0.84),
    };
  }

  function beginPass() {
    passCache = {
      distance: new Map(),
      frontDepth: new Map(),
      sourceInfos: new Map(),
      plans: new Map(),
    };
  }

  function endPass() {
    passCache = null;
  }

  function owned(faction) {
    return A.ownedCastles(faction);
  }

  function sameTeamIncoming(castle, faction) {
    let troops = 0;
    for (const f of NW.activeFactions()) {
      if (NW.sameTeam(f, faction)) troops += finiteOr(NW.incomingTroops(castle, f), 0);
    }
    return troops;
  }

  function hostileIncoming(castle, faction) {
    let troops = 0;
    for (const f of NW.activeFactions()) {
      if (!NW.sameTeam(f, faction)) troops += finiteOr(NW.incomingTroops(castle, f), 0);
    }
    return troops;
  }

  function defenseOf(target, faction) {
    const troops = finiteOr(target.troops, 0);
    const friendly = sameTeamIncoming(target, target.owner);
    const attack = sameTeamIncoming(target, faction);
    const site = target.special ? CONFIG.specialSites[target.special] : null;
    const defenseBoost = site && site.defense ? 1 + site.defense * 0.8 : 1;
    if (NW.sameTeam(target.owner, faction)) return Math.max(0, troops + friendly - hostileIncoming(target, faction));
    return Math.max(0, (troops + friendly * 0.62) * defenseBoost - attack * 0.86);
  }

  function adjacentCounts(castle, faction) {
    let friendly = 0;
    let enemy = 0;
    let neutral = 0;
    for (const id of castle.adj) {
      const c = game.castles[id];
      if (!c) continue;
      if (c.owner === "neutral") neutral++;
      else if (NW.sameTeam(c.owner, faction)) friendly++;
      else enemy++;
    }
    return { friendly, enemy, neutral };
  }

  function distance(source, target) {
    const key = source && target ? source.id + ">" + target.id : "";
    if (passCache && passCache.distance.has(key)) return passCache.distance.get(key);
    const path = NW.deployPath ? NW.deployPath(source, target) : NW.findRoadPath(source, target);
    if (!path || path.length < 2) {
      if (passCache) passCache.distance.set(key, 9999);
      return 9999;
    }
    const points = NW.buildPathPoints(path);
    let d = 0;
    for (let i = 1; i < points.length; i++) d += finiteOr(NW.dist(points[i - 1], points[i]), 9999);
    d = finiteOr(d, 9999);
    if (passCache) passCache.distance.set(key, d);
    return d;
  }

  function siteValue(castle) {
    if (!castle.special) return 0;
    const site = CONFIG.specialSites[castle.special] || {};
    return 42 + (site.production || 0) * 90 + (site.deploy || 0) * 78 +
      (site.defense || 0) * 58 + (site.capacity || 0) * 1.8 +
      (site.aura || 0) * 50 + (site.sight || 0) * 22;
  }

  function neutralRatio() {
    return game.castles.filter((c) => c.owner === "neutral").length / Math.max(1, game.castles.length);
  }

  function shouldSweepNeutral(faction) {
    const ratio = neutralRatio();
    if (ratio <= 0.42) return true;
    if (game.elapsed >= 58 && ratio <= 0.72) return true;
    return owned(faction).length >= Math.max(14, game.castles.length * 0.14) && ratio <= 0.66;
  }

  function isPureCommanderOpening() {
    return game.elapsed < 52 && neutralRatio() > 0.38;
  }

  function ownerPower(owner) {
    if (!owner || owner === "neutral") return 0;
    const t = NW.factionTotals(owner);
    return t.castles * 145 + t.troops;
  }

  function ownerPriority(owner, faction) {
    if (!owner || owner === "neutral" || NW.sameTeam(owner, faction)) return 0;
    const powers = NW.activeFactions().filter((f) => !NW.sameTeam(f, faction)).map(ownerPower);
    return ownerPower(owner) / Math.max(1, ...powers);
  }

  function preyPriority(owner, faction) {
    if (!owner || owner === "neutral" || NW.sameTeam(owner, faction)) return 0;
    const enemies = NW.activeFactions().filter((f) => !NW.sameTeam(f, faction));
    if (enemies.length <= 1) return 1;
    return clamp(1.22 - ownerPriority(owner, faction), 0.28, 1.18, 1);
  }

  function frontDepth(start, faction) {
    const cacheKey = faction + ":" + start.id;
    if (passCache && passCache.frontDepth.has(cacheKey)) return passCache.frontDepth.get(cacheKey);
    let result = 99;
    if (A.adjacentHostileCount(start, faction) > 0) {
      if (passCache) passCache.frontDepth.set(cacheKey, 0);
      return 0;
    }
    const queue = [{ castle: start, depth: 0 }];
    const seen = new Set([start.id]);
    for (let qi = 0; qi < queue.length; qi++) {
      const item = queue[qi];
      if (item.depth >= 8) continue;
      for (const id of item.castle.adj) {
        if (seen.has(id)) continue;
        const next = game.castles[id];
        if (!next || !NW.sameTeam(next.owner, faction)) continue;
        if (A.adjacentHostileCount(next, faction) > 0) {
          result = item.depth + 1;
          if (passCache) passCache.frontDepth.set(cacheKey, result);
          return result;
        }
        seen.add(id);
        queue.push({ castle: next, depth: item.depth + 1 });
      }
    }
    if (passCache) passCache.frontDepth.set(cacheKey, result);
    return result;
  }

  function pressure(castle, faction) {
    return A.adjacentHostileCount(castle, faction) * 10 +
      hostileIncoming(castle, faction) * 0.85 -
      sameTeamIncoming(castle, faction) * 0.38;
  }

  function reserve(castle, faction, params) {
    const depth = frontDepth(castle, faction);
    const cap = Math.max(1, finiteOr(castle.maxTroops, 40));
    const p = Math.max(0, pressure(castle, faction));
    if (depth === 0) return clamp(params.threshold * 0.62 + p * 0.28, 4, cap * 0.48, 5);
    if (depth <= 2) return clamp(params.threshold * 0.30 + p * 0.14, 1.5, cap * 0.28, 2.5);
    return clamp(params.threshold * 0.08, 0.25, cap * 0.12, 0.5);
  }

  function available(castle, faction, params) {
    return Math.max(0, finiteOr(castle.troops, 0) - reserve(castle, faction, params));
  }

  function capPressure(castle) {
    const cap = Math.max(1, finiteOr(castle.maxTroops, 40));
    const troops = finiteOr(castle.troops, 0);
    const soon = troops + finiteOr(castle.production, 0) * 5;
    return Math.max(troops / cap - 0.72, soon / cap - 0.94, 0);
  }

  function memoryFor(faction) {
    const memory = A.memoryFor(faction);
    memory.overlordReservations = memory.overlordReservations || {};
    return memory;
  }

  function prune(memory) {
    const reservations = memory.overlordReservations || {};
    Object.keys(reservations).forEach((id) => {
      if (reservations[id].until < game.elapsed) delete reservations[id];
    });
  }

  function reserved(memory, targetId) {
    const item = memory.overlordReservations[targetId];
    return item && item.until >= game.elapsed ? finiteOr(item.amount, 0) : 0;
  }

  function focusKey(focus) {
    return focus && focus.key ? focus.key : null;
  }

  function planMatchesFocus(plan, focus) {
    const key = focusKey(focus);
    return !key || (plan && plan.frontKey === key);
  }

  function reserveTarget(memory, target, amount, travelDistance) {
    if (!target || !Number.isFinite(amount) || amount <= 0) return;
    const current = memory.overlordReservations[target.id];
    const existing = current && current.until >= game.elapsed ? finiteOr(current.amount, 0) : 0;
    memory.overlordReservations[target.id] = {
      amount: existing + amount,
      until: game.elapsed + Math.max(2.5, safeRatio(travelDistance, CONFIG.armySpeed, 3) + 2.2),
    };
  }

  function sourceInfos(faction, params) {
    const cacheKey = faction + ":" + params.threshold.toFixed(2);
    if (passCache && passCache.sourceInfos.has(cacheKey)) return passCache.sourceInfos.get(cacheKey);
    const result = owned(faction)
      .map((castle) => ({
        castle,
        troops: finiteOr(castle.troops, 0),
        available: available(castle, faction, params),
        depth: frontDepth(castle, faction),
        cap: capPressure(castle),
      }))
      .filter((s) => s.troops >= 1)
      .sort((a, b) => b.cap - a.cap || b.available - a.available || b.depth - a.depth);
    if (passCache) passCache.sourceInfos.set(cacheKey, result);
    return result;
  }

  function targetValue(target, faction) {
    const adj = adjacentCounts(target, faction);
    let value = target.level * 48 + target.adj.size * 15 + siteValue(target) +
      finiteOr(target.production, 0) * 20 + finiteOr(target.maxTroops, 40) * 0.28;
    if (target.owner === "neutral") {
      value += 140 + neutralRatio() * 160 + adj.friendly * 82 + adj.neutral * 11;
      if (finiteOr(target.troops, 0) <= 12) value += 72;
    } else {
      value += 112 + preyPriority(target.owner, faction) * 135 + ownerPriority(target.owner, faction) * 32 + adj.friendly * 78 + adj.enemy * 24;
      if (adj.friendly >= 2) value += 54;
    }
    if (adj.friendly === 0) value -= target.owner === "neutral" ? 20 : 56;
    return value;
  }

  function frontKey(target, faction) {
    if (target.owner !== "neutral" && !NW.sameTeam(target.owner, faction)) return "owner:" + target.owner;
    const bx = Math.floor(target.x / 240);
    const by = Math.floor(target.y / 180);
    let nearest = "neutral";
    let best = Infinity;
    for (const c of game.castles) {
      if (c.owner === "neutral" || NW.sameTeam(c.owner, faction)) continue;
      const d = NW.roadDistance(target, c);
      if (d < best) {
        best = d;
        nearest = c.owner;
      }
    }
    return "neutral:" + nearest + ":" + bx + ":" + by;
  }

  function buildPlans(faction, params, memory, wantNeutralOnly) {
    const planCacheKey = faction + ":" + (wantNeutralOnly ? "neutral" : "all");
    if (passCache && passCache.plans.has(planCacheKey)) return passCache.plans.get(planCacheKey);
    const byId = new Map();
    for (const sourceInfo of sourceInfos(faction, params)) {
      const source = sourceInfo.castle;
      if (sourceInfo.available < 1 && sourceInfo.cap <= 0) continue;
      for (const target of A.reachableTargets(source, faction)) {
        if (NW.sameTeam(target.owner, faction)) continue;
        if (wantNeutralOnly && target.owner !== "neutral") continue;
        const d = distance(source, target);
        if (!Number.isFinite(d) || d >= 9999) continue;
        let plan = byId.get(target.id);
        if (!plan) {
          const defense = defenseOf(target, faction);
          const committed = sameTeamIncoming(target, faction) + reserved(memory, target.id);
          const neutral = target.owner === "neutral";
          plan = {
            target,
            defense,
            committed,
            needed: defense * (neutral ? 1.03 : 1.16) + (neutral ? 3 : 7),
            sources: [],
            total: 0,
            nearest: d,
            frontKey: frontKey(target, faction),
          };
          byId.set(target.id, plan);
        }
        const live = Math.max(0, finiteOr(source.troops, 0) - reserve(source, faction, params));
        const usable = Math.max(live, sourceInfo.cap > 0 ? finiteOr(source.troops, 0) * 0.34 : 0);
        if (usable < 1) continue;
        plan.sources.push({ source, available: usable, distance: d, depth: sourceInfo.depth, cap: sourceInfo.cap });
        plan.total += usable;
        plan.nearest = Math.min(plan.nearest, d);
      }
    }

    const plans = [];
    byId.forEach((plan) => {
      if (!plan.sources.length) return;
      plan.sources.sort((a, b) => a.distance - b.distance || b.available - a.available);
      const forceRatio = safeRatio(plan.total + plan.committed, Math.max(1, plan.needed), 0);
      const feasible = forceRatio >= 1 ? 120 + Math.min(100, (forceRatio - 1) * 70) : -Math.pow(1 - forceRatio, 2) * 170;
      const overCommit = plan.committed > plan.needed * (plan.target.owner === "neutral" ? 1.28 : 1.55) ? 180 : 0;
      plan.score = targetValue(plan.target, faction) + feasible +
        Math.min(70, plan.sources.length * 14) -
        plan.defense * (plan.target.owner === "neutral" ? 1.25 : 1.65) -
        plan.nearest * (plan.target.owner === "neutral" ? 0.085 : 0.055) -
        overCommit;
      plan.forceRatio = forceRatio;
      plans.push(plan);
    });
    plans.sort((a, b) => b.score - a.score);
    if (passCache) passCache.plans.set(planCacheKey, plans);
    return plans;
  }

  function chooseAssaultFocus(faction, params, memory) {
    const plans = buildPlans(faction, params, memory, false)
      .filter((p) => p.target.owner !== "neutral" && p.committed < p.needed * 1.62 && p.score > -150);
    if (!plans.length) {
      memory.overlordFocus = null;
      return null;
    }

    const grouped = new Map();
    for (const plan of plans) {
      const key = plan.frontKey;
      let group = grouped.get(key);
      const pressureScore = enemySupportCount(plan.target, faction) * -18 + adjacentCounts(plan.target, faction).friendly * 28;
      const score = plan.score + Math.min(140, plan.forceRatio * 95) + pressureScore - plan.nearest * 0.04;
      if (!group) {
        group = { key, score: 0, best: plan, bestScore: -Infinity, count: 0 };
        grouped.set(key, group);
      }
      group.count++;
      group.score += score * (group.count === 1 ? 1 : 0.34);
      if (score > group.bestScore) {
        group.best = plan;
        group.bestScore = score;
      }
    }

    const groups = Array.from(grouped.values()).sort((a, b) => b.score - a.score);
    const best = groups[0];
    const current = memory.overlordFocus;
    if (current && current.until > game.elapsed) {
      const existing = grouped.get(current.key);
      if (existing && existing.score >= best.score - 130) {
        memory.overlordFocus = {
          key: existing.key,
          until: Math.max(current.until, game.elapsed + 8),
          score: existing.score,
          targetId: existing.best.target.id,
        };
        return memory.overlordFocus;
      }
    }

    memory.overlordFocus = {
      key: best.key,
      until: game.elapsed + 18,
      score: best.score,
      targetId: best.best.target.id,
    };
    return memory.overlordFocus;
  }

  function enemySupportCount(target, faction) {
    let count = 0;
    for (const id of target.adj) {
      const c = game.castles[id];
      if (c && c.owner !== "neutral" && !NW.sameTeam(c.owner, faction)) count++;
    }
    return count;
  }

  function localFrontSources(target, faction, params) {
    const maxTravel = CONFIG.armySpeed * 5.6;
    const items = [];
    for (const source of owned(faction)) {
      const d = distance(source, target);
      if (!Number.isFinite(d) || d >= 9999 || d > maxTravel) continue;
      const depth = frontDepth(source, faction);
      if (depth > 2 && d > CONFIG.armySpeed * 3.2) continue;
      const live = Math.max(0, finiteOr(source.troops, 0) - reserve(source, faction, params));
      const urgentDrain = capPressure(source) > 0 ? finiteOr(source.troops, 0) * clamp(0.36 + capPressure(source), 0.36, 0.82, 0.36) : 0;
      const usable = Math.max(live, urgentDrain);
      if (usable < 1) continue;
      items.push({ source, available: usable, distance: d, depth, cap: capPressure(source) });
    }
    return items.sort((a, b) => a.distance - b.distance || a.depth - b.depth || b.available - a.available);
  }

  function weakPointPlans(faction, params, memory) {
    const plans = [];
    for (const target of game.castles) {
      if (NW.sameTeam(target.owner, faction) || target.owner === "neutral") continue;
      const adj = adjacentCounts(target, faction);
      if (adj.friendly <= 0) continue;
      const sources = localFrontSources(target, faction, params);
      if (!sources.length) continue;
      const defense = defenseOf(target, faction);
      const committed = sameTeamIncoming(target, faction) + reserved(memory, target.id);
      const needed = defense * 1.08 + 6;
      const total = sources.reduce((sum, s) => sum + s.available, 0);
      const nearest = sources[0].distance;
      const support = enemySupportCount(target, faction);
      const forceRatio = safeRatio(total + committed, Math.max(1, needed), 0);
      const fastKill = nearest <= CONFIG.armySpeed * 2.2 ? 90 : nearest <= CONFIG.armySpeed * 3.5 ? 45 : 0;
      const score =
        adj.friendly * 135 +
        fastKill +
        preyPriority(target.owner, faction) * 92 +
        ownerPriority(target.owner, faction) * 18 +
        siteValue(target) * 0.45 +
        target.level * 22 +
        Math.min(130, forceRatio * 92) -
        defense * 3.1 -
        support * 48 -
        nearest * 0.32 -
        (committed > needed * 1.5 ? 160 : 0);
      plans.push({
        target,
        frontKey: frontKey(target, faction),
        sources,
        defense,
        committed,
        needed,
        total,
        nearest,
        forceRatio,
        score,
      });
    }
    return plans.sort((a, b) => b.score - a.score);
  }

  function sendExact(source, target, desired, minRatio, maxRatio, memory, travelDistance) {
    const troops = finiteOr(source.troops, 0);
    if (troops < 1 || desired <= 0) return 0;
    const ratio = clamp(safeRatio(desired, troops, minRatio), minRatio, maxRatio, minRatio);
    const count = Math.floor(troops * ratio);
    if (count < 1) return 0;
    if (!NW.sendArmy(source, target, ratio)) return 0;
    if (memory) reserveTarget(memory, target, count, travelDistance);
    return count;
  }

  function executePlan(plan, faction, params, memory, ordersLeft, neutralBlitz) {
    let orders = 0;
    let assigned = finiteOr(plan.committed, 0);
    const targetNeed = plan.needed * (plan.target.owner === "neutral" ? 1.06 : 1.22);
    const sources = plan.sources.slice().sort((a, b) => {
      if (neutralBlitz) return a.distance - b.distance || b.available - a.available;
      return a.distance - b.distance || a.depth - b.depth || b.available - a.available;
    });

    for (const item of sources) {
      if (orders >= ordersLeft || assigned >= targetNeed) break;
      const source = item.source;
      const troops = finiteOr(source.troops, 0);
      if (troops < 1) continue;
      const liveAvail = Math.max(0, troops - reserve(source, faction, params));
      const capDrain = item.cap > 0 ? troops * clamp(0.38 + item.cap, 0.38, 0.86, 0.38) : 0;
      const usable = Math.max(liveAvail, capDrain);
      if (usable < 1) continue;
      const gap = Math.max(1, targetNeed - assigned);
      const decisive = neutralBlitz ? Math.max(gap, Math.min(usable, troops * 0.64)) : gap;
      const desired = Math.min(usable, decisive);
      const minRatio = neutralBlitz ? 0.46 : item.cap > 0 ? 0.42 : 0.28;
      const maxRatio = neutralBlitz ? 0.99 : item.cap > 0 ? 0.94 : 0.82;
      const sent = sendExact(source, plan.target, desired, minRatio, maxRatio, memory, item.distance);
      if (!sent) continue;
      assigned += sent;
      orders++;
    }

    return orders;
  }

  function runWeakPointAssaults(faction, params, memory, ordersLeft, focus) {
    if (ordersLeft <= 0) return 0;
    const key = focusKey(focus);
    const plans = weakPointPlans(faction, params, memory)
      .filter((p) => (!key || p.frontKey === key) && p.score > -65 && p.committed < p.needed * 1.55 && p.total + p.committed >= p.needed * 0.62);
    let orders = 0;
    const used = new Set();

    for (const plan of plans) {
      if (orders >= ordersLeft) break;
      if (used.has(plan.target.id)) continue;
      let assigned = finiteOr(plan.committed, 0);
      const targetNeed = plan.needed * 1.18;
      for (const item of plan.sources) {
        if (orders >= ordersLeft || assigned >= targetNeed) break;
        const source = item.source;
        const troops = finiteOr(source.troops, 0);
        if (troops < 1) continue;
        const live = Math.max(0, troops - reserve(source, faction, params));
        const usable = Math.max(live, item.cap > 0 ? troops * clamp(0.38 + item.cap, 0.38, 0.84, 0.38) : 0);
        if (usable < 1) continue;
        const gap = Math.max(1, targetNeed - assigned);
        const desired = Math.min(usable, gap);
        const minRatio = item.cap > 0 ? 0.4 : item.distance <= CONFIG.armySpeed * 2.4 ? 0.3 : 0.22;
        const sent = sendExact(source, plan.target, desired, minRatio, item.cap > 0 ? 0.92 : 0.78, memory, item.distance);
        if (!sent) continue;
        assigned += sent;
        orders++;
      }
      used.add(plan.target.id);
    }

    return orders;
  }

  function runNeutralBlitz(faction, params, memory, ordersLeft) {
    if (ordersLeft <= 0) return 0;
    const plans = buildPlans(faction, params, memory, true)
      .filter((p) => p.target.owner === "neutral" && p.score > -110 && p.committed < p.needed * 1.25);
    let orders = 0;
    const usedTargets = new Set();
    for (const plan of plans) {
      if (orders >= ordersLeft) break;
      if (usedTargets.has(plan.target.id)) continue;
      const potential = plan.total + plan.committed;
      if (potential < plan.needed * (neutralRatio() > 0.45 ? 0.72 : 0.86)) continue;
      orders += executePlan(plan, faction, params, memory, ordersLeft - orders, true);
      usedTargets.add(plan.target.id);
    }
    return orders;
  }

  function neutralSweepCandidates(faction, params, memory) {
    const items = [];
    for (const sourceInfo of sourceInfos(faction, params)) {
      const source = sourceInfo.castle;
      const troops = finiteOr(source.troops, 0);
      const usable = Math.max(0, troops - Math.min(reserve(source, faction, params), troops * 0.35));
      if (usable < 1) continue;

      for (const target of A.reachableTargets(source, faction)) {
        if (!target || target.owner !== "neutral") continue;
        const d = distance(source, target);
        if (!Number.isFinite(d) || d >= 9999) continue;
        const defense = defenseOf(target, faction);
        const committed = sameTeamIncoming(target, faction) + reserved(memory, target.id);
        const needed = defense * 1.03 + 3;
        if (committed >= needed * 1.12) continue;
        const adj = adjacentCounts(target, faction);
        const sourceBackBonus = sourceInfo.depth >= 2 ? 55 : sourceInfo.depth === 1 ? 22 : 0;
        const score =
          sourceBackBonus +
          adj.friendly * 44 +
          (finiteOr(target.troops, 0) <= 12 ? 34 : 0) +
          siteValue(target) * 0.18 -
          defense * 2.4 -
          d * 0.22 -
          sourceInfo.cap * 18;
        items.push({ source, target, usable, defense, committed, needed, distance: d, score });
      }
    }
    return items.sort((a, b) => b.score - a.score);
  }

  function runNeutralSweep(faction, params, memory, ordersLeft) {
    if (ordersLeft <= 0) return 0;
    let orders = 0;
    const usedSources = new Set();
    const usedTargets = new Set();
    const candidates = neutralSweepCandidates(faction, params, memory);

    for (const item of candidates) {
      if (orders >= ordersLeft) break;
      if (usedSources.has(item.source.id) || usedTargets.has(item.target.id)) continue;
      const troops = finiteOr(item.source.troops, 0);
      if (troops < 1) continue;
      const gap = Math.max(1, item.needed * 1.08 - item.committed);
      const desired = Math.min(item.usable, Math.max(gap, Math.min(item.usable, troops * 0.5)));
      const sent = sendExact(item.source, item.target, desired, 0.26, 0.88, memory, item.distance);
      if (!sent) continue;
      usedSources.add(item.source.id);
      usedTargets.add(item.target.id);
      orders++;
    }

    return orders;
  }

  function chooseStagingTarget(source, faction) {
    const sourceDepth = frontDepth(source, faction);
    let best = null;
    let bestScore = -Infinity;
    for (const target of owned(faction)) {
      if (target === source || !NW.canAttack(source, target)) continue;
      const targetDepth = frontDepth(target, faction);
      const forward = sourceDepth - targetDepth;
      const targetPressure = pressure(target, faction);
      const front = A.adjacentHostileCount(target, faction);
      const room = Math.max(0, finiteOr(target.maxTroops, 40) * 1.35 - finiteOr(target.troops, 0));
      if (forward <= 0 && front === 0 && targetPressure <= 0) continue;
      const score = forward * 105 + front * 96 + targetPressure * 4.5 + room * 0.22 - distance(source, target) * 0.035;
      if (score > bestScore) {
        bestScore = score;
        best = target;
      }
    }
    return bestScore > 0 ? best : null;
  }

  function chooseFocusStagingTarget(source, faction, focus) {
    const key = focusKey(focus);
    if (!key) return chooseStagingTarget(source, faction);
    const sourceDepth = frontDepth(source, faction);
    let best = null;
    let bestScore = -Infinity;
    for (const target of owned(faction)) {
      if (target === source || !NW.canAttack(source, target)) continue;
      const targetDepth = frontDepth(target, faction);
      const forward = sourceDepth - targetDepth;
      let focusFront = 0;
      let hostileFront = 0;
      for (const id of target.adj) {
        const adj = game.castles[id];
        if (!adj || adj.owner === "neutral" || NW.sameTeam(adj.owner, faction)) continue;
        hostileFront++;
        if (frontKey(adj, faction) === key) focusFront++;
      }
      if (focusFront <= 0 && forward <= 0) continue;
      const room = Math.max(0, finiteOr(target.maxTroops, 40) * 1.45 - finiteOr(target.troops, 0));
      const score = focusFront * 180 + hostileFront * 38 + forward * 86 + room * 0.18 - distance(source, target) * 0.04;
      if (score > bestScore) {
        bestScore = score;
        best = target;
      }
    }
    return bestScore > 10 ? best : chooseStagingTarget(source, faction);
  }

  function runOverflowAndStaging(faction, params, memory, ordersLeft, focus) {
    let orders = 0;
    const key = focusKey(focus);
    const allPlans = buildPlans(faction, params, memory, false);
    const sources = sourceInfos(faction, params)
      .filter((s) => s.cap > 0 || (s.depth >= 2 && s.available >= 3))
      .sort((a, b) => b.cap - a.cap || b.depth - a.depth || b.available - a.available);

    for (const info of sources) {
      if (orders >= ordersLeft) break;
      const source = info.castle;
      if (finiteOr(source.troops, 0) <= reserve(source, faction, params) + 0.5 && info.cap <= 0) continue;
      upgradeBeforeForwarding(source, faction, params, info.depth);
      if (finiteOr(source.troops, 0) <= reserve(source, faction, params) + 0.5 && info.cap <= 0) continue;
      const attack = allPlans
        .filter((p) => p.sources.some((s) => s.source === source))
        .filter((p) => p.target.owner === "neutral" || !key || p.frontKey === key)
        .sort((a, b) => b.score - a.score)[0];
      if (attack && (info.cap > 0 || attack.forceRatio >= 0.78 || attack.target.owner === "neutral")) {
        const targetNeed = Math.max(2, attack.needed * 1.05 - attack.committed);
        const d = distance(source, attack.target);
        const desired = info.cap > 0 ? Math.max(targetNeed, finiteOr(source.troops, 0) * clamp(0.42 + info.cap, 0.42, 0.86, 0.42)) : targetNeed;
        const sent = sendExact(source, attack.target, desired, info.cap > 0 ? 0.34 : 0.22, info.cap > 0 ? 0.88 : 0.7, memory, d);
        if (sent) {
          orders++;
          continue;
        }
      }

      const staging = chooseFocusStagingTarget(source, faction, focus);
      if (!staging) continue;
      const troops = finiteOr(source.troops, 0);
      const liveAvailable = Math.max(0, troops - reserve(source, faction, params));
      const drain = info.cap > 0 ? troops * clamp(0.44 + info.cap, 0.44, 0.86, 0.44) : Math.min(liveAvailable, troops * 0.72);
      if (sendExact(source, staging, drain, 0.28, info.depth >= 3 ? 0.92 : 0.68, null, distance(source, staging))) orders++;
    }

    return orders;
  }

  function runAssaults(faction, params, memory, ordersLeft, focus) {
    if (ordersLeft <= 0) return 0;
    const key = focusKey(focus);
    const plans = buildPlans(faction, params, memory, false)
      .filter((p) => p.target.owner !== "neutral" && (!key || p.frontKey === key) && p.score > -125 && p.committed < p.needed * 1.62);
    const selected = [];
    const fronts = new Set();
    const maxFronts = key ? 1 : (CONFIG.aiOverlordFronts || 5);

    for (const plan of plans) {
      if (selected.length >= maxFronts) break;
      if (fronts.has(plan.frontKey)) continue;
      if (plan.forceRatio < 0.58 && plan.score < plans[0].score - 145) continue;
      selected.push(plan);
      fronts.add(plan.frontKey);
    }
    if (!selected.length && plans[0]) selected.push(plans[0]);

    let orders = 0;
    for (let i = 0; i < selected.length && orders < ordersLeft; i++) {
      const remaining = selected.length - i;
      const budget = Math.max(1, Math.ceil((ordersLeft - orders) / remaining));
      orders += executePlan(selected[i], faction, params, memory, Math.min(CONFIG.aiOverlordOrdersPerFront || 4, budget), false);
    }
    return orders;
  }

  function defenseRequests(faction, params) {
    const requests = [];
    for (const target of owned(faction)) {
      const adjacentHostiles = A.adjacentHostileCount(target, faction);
      const need = hostileIncoming(target, faction) + adjacentHostiles * 6.5 +
        Math.max(0, pressure(target, faction)) * 0.35 -
        finiteOr(target.troops, 0) - sameTeamIncoming(target, faction) * 0.72;
      if (need <= 3) continue;
      const depth = frontDepth(target, faction);
      const urgency = need * 9 + target.level * 18 + adjacentHostiles * 34 + (depth === 0 ? 28 : 0);
      requests.push({ target, need, urgency });
    }
    return requests.sort((a, b) => b.urgency - a.urgency);
  }

  function runDefenseBatch(faction, params, ordersLeft, maxTargets) {
    if (ordersLeft <= 0) return 0;
    let orders = 0;
    const usedSources = new Set();
    const requests = defenseRequests(faction, params).slice(0, Math.max(1, maxTargets || 3));

    for (const request of requests) {
      if (orders >= ordersLeft) break;
      const target = request.target;
      let assigned = sameTeamIncoming(target, faction);
      const sources = owned(faction)
        .filter((source) => source !== target && !usedSources.has(source.id) && NW.canAttack(source, target))
        .map((source) => ({
          source,
          surplus: Math.max(0, finiteOr(source.troops, 0) - reserve(source, faction, params)),
          distance: distance(source, target),
          depth: frontDepth(source, faction),
        }))
        .filter((item) => item.surplus >= 2 && Number.isFinite(item.distance))
        .sort((a, b) => a.distance - b.distance || b.surplus - a.surplus);

      for (const item of sources) {
        if (orders >= ordersLeft || assigned >= request.need + 5) break;
        const desired = Math.min(item.surplus, Math.max(2, request.need + 5 - assigned));
        const maxRatio = item.depth >= 2 ? 0.76 : 0.58;
        const sent = sendExact(item.source, target, desired, 0.25, maxRatio, null, item.distance);
        if (!sent) continue;
        usedSources.add(item.source.id);
        assigned += sent;
        orders++;
      }
    }

    return orders;
  }

  function runPinningAttacks(faction, params, memory, ordersLeft, focus) {
    if (ordersLeft <= 0) return 0;
    const key = focusKey(focus);
    if (!key) return 0;
    const plans = weakPointPlans(faction, params, memory)
      .filter((p) => p.frontKey !== key && p.score > -40 && p.committed < p.needed * 1.25 && p.forceRatio >= 0.9)
      .sort((a, b) => b.forceRatio - a.forceRatio || b.score - a.score);
    let orders = 0;
    const usedSources = new Set();
    const usedTargets = new Set();

    for (const plan of plans) {
      if (orders >= ordersLeft) break;
      if (usedTargets.has(plan.target.id)) continue;
      let assigned = finiteOr(plan.committed, 0);
      const targetNeed = plan.needed * 1.02;
      for (const item of plan.sources) {
        if (orders >= ordersLeft || assigned >= targetNeed) break;
        if (usedSources.has(item.source.id)) continue;
        if (item.distance > CONFIG.armySpeed * 3.2) continue;
        const troops = finiteOr(item.source.troops, 0);
        const live = Math.max(0, troops - reserve(item.source, faction, params));
        const usable = Math.min(live, troops * 0.46);
        if (usable < 2) continue;
        const sent = sendExact(item.source, plan.target, Math.min(usable, targetNeed - assigned), 0.18, 0.48, memory, item.distance);
        if (!sent) continue;
        assigned += sent;
        usedSources.add(item.source.id);
        orders++;
      }
      usedTargets.add(plan.target.id);
    }

    return orders;
  }

  function upgradeScore(castle, faction, params) {
    const adj = adjacentCounts(castle, faction);
    const site = castle.special ? CONFIG.specialSites[castle.special] : null;
    const depth = frontDepth(castle, faction);
    const front = A.adjacentHostileCount(castle, faction);
    return castle.level * -18 +
      castle.adj.size * 16 +
      front * 46 +
      (depth <= 1 ? 30 : depth >= 3 ? 34 : 0) +
      adj.friendly * 10 +
      siteValue(castle) * 0.75 +
      finiteOr(castle.production, 0) * 24 +
      finiteOr(castle.maxTroops, 40) * 0.22 +
      (site && site.deploy ? 48 : 0) +
      (site && site.production ? 42 : 0) +
      (site && site.defense ? 34 : 0) -
      pressure(castle, faction) * 0.35;
  }

  function upgradeBeforeForwarding(castle, faction, params, depth) {
    void params;
    if (!castle || castle.owner !== faction || castle.level >= (CONFIG.maxCastleLevel || 4)) return false;
    if (depth < 2) return false;
    return NW.canUpgradeCastle(castle, faction) && NW.upgradeCastle(castle, faction);
  }

  function configureProduction(faction) {
    for (const castle of owned(faction)) {
      castle.productionMix = NW.normalizeMix({ cavalry: 1 });
    }
  }

  function runPriorityUpgrades(faction, params, limit) {
    let upgraded = 0;
    const candidates = owned(faction)
      .filter((c) => c.level < (CONFIG.maxCastleLevel || 4))
      .map((castle) => ({ castle, score: upgradeScore(castle, faction, params) }))
      .sort((a, b) => b.score - a.score);

    for (const item of candidates) {
      if (upgraded >= limit) break;
      const castle = item.castle;
      if (NW.canUpgradeCastle(castle, faction) && NW.upgradeCastle(castle, faction)) upgraded++;
    }

    return upgraded;
  }

  function runOverlordAI(faction, rawParams) {
    if (isPureCommanderOpening()) {
      beginPass();
      configureProduction(faction);
      endPass();
      return NW.ai.commander && NW.ai.commander.run ? finiteOr(NW.ai.commander.run(faction, rawParams), 0) : 0;
    }
    const params = paramsWithOverdrive(rawParams);
    beginPass();
    const memory = memoryFor(faction);
    prune(memory);
    configureProduction(faction);
    const urgent = owned(faction).filter((c) => capPressure(c) > 0).length;
    const orderLimit = Math.max(CONFIG.aiOverlordMaxOrders || 18, urgent + 6, Math.ceil(owned(faction).length * 0.14));
    let orders = 0;
    const expansionPhase = neutralRatio() > 0.28;
    const focus = neutralRatio() <= 0.68 ? chooseAssaultFocus(faction, params, memory) : null;

    runPriorityUpgrades(faction, params, expansionPhase ? 2 : 3);
    orders += runDefenseBatch(faction, params, Math.min(6, orderLimit - orders), expansionPhase ? 3 : 5);
    if (expansionPhase && orders < orderLimit && NW.ai.commander && NW.ai.commander.run) {
      orders += finiteOr(NW.ai.commander.run(faction, params), 0);
      if (shouldSweepNeutral(faction)) {
        orders += runNeutralSweep(faction, params, memory, Math.min(8, Math.max(0, orderLimit - orders)));
      }
      if (orders < orderLimit && focus) {
        orders += runPinningAttacks(faction, params, memory, Math.min(3, orderLimit - orders), focus);
      }
      if (orders < orderLimit && neutralRatio() <= 0.58) {
        orders += runWeakPointAssaults(faction, params, memory, Math.min(5, orderLimit - orders), focus);
      }
      if (orders < orderLimit) {
        orders += runOverflowAndStaging(faction, params, memory, Math.min(6, orderLimit - orders), focus);
      }
      if (neutralRatio() > 0.58 || orders >= orderLimit) {
        endPass();
        return orders;
      }
    }
    if (!expansionPhase && orders < orderLimit) orders += runWeakPointAssaults(faction, params, memory, orderLimit - orders, focus);
    if (!expansionPhase && orders < orderLimit) orders += runAssaults(faction, params, memory, orderLimit - orders, focus);
    if (orders < orderLimit && focus) orders += runPinningAttacks(faction, params, memory, Math.min(4, orderLimit - orders), focus);
    orders += runOverflowAndStaging(faction, params, memory, orderLimit - orders, focus);
    if (orders < orderLimit) orders += runNeutralSweep(faction, params, memory, Math.min(6, orderLimit - orders));
    if (orders < orderLimit) orders += runNeutralBlitz(faction, params, memory, orderLimit - orders);
    if (!expansionPhase && orders < orderLimit && NW.ai.commander && NW.ai.commander.run) {
      orders += finiteOr(NW.ai.commander.run(faction, params), 0);
    }
    if (orders < orderLimit) orders += runNeutralBlitz(faction, params, memory, orderLimit - orders);
    if (orders < orderLimit) orders += runOverflowAndStaging(faction, params, memory, orderLimit - orders, focus);

    endPass();
    return orders;
  }

  function runFast(faction, rawParams) {
    const memory = memoryFor(faction);
    if (isPureCommanderOpening()) {
      beginPass();
      configureProduction(faction);
      endPass();
      let orders = 0;
      if (NW.runCommanderExpansion) orders += finiteOr(NW.runCommanderExpansion(faction, rawParams), 0);
      if (NW.runCommanderOverflow) orders += finiteOr(NW.runCommanderOverflow(faction, rawParams), 0);
      return orders;
    }
    const params = paramsWithOverdrive(rawParams);
    if (memory.overlordFastAt && game.elapsed - memory.overlordFastAt < (CONFIG.aiOverlordFastInterval || 1.2)) return 0;
    memory.overlordFastAt = game.elapsed;
    beginPass();
    prune(memory);
    configureProduction(faction);
    const focus = neutralRatio() <= 0.68 ? chooseAssaultFocus(faction, params, memory) : null;
    runPriorityUpgrades(faction, params, 2);
    const urgent = owned(faction).filter((c) => capPressure(c) > 0 || (frontDepth(c, faction) >= 2 && available(c, faction, params) >= 4)).length;
    const orders = Math.max(2, Math.min(CONFIG.aiOverlordFastOrders || 10, urgent + 3));
    let used = 0;
    used += runDefenseBatch(faction, params, Math.min(4, orders), 3);
    if (neutralRatio() > 0.28 && NW.runCommanderExpansion) used += finiteOr(NW.runCommanderExpansion(faction, params), 0);
    if (neutralRatio() > 0.28 && !shouldSweepNeutral(faction)) {
      endPass();
      return used;
    }
    if (used < orders && shouldSweepNeutral(faction)) used += runNeutralSweep(faction, params, memory, Math.min(6, orders - used));
    if (used < orders && focus) used += runPinningAttacks(faction, params, memory, Math.min(2, orders - used), focus);
    if (neutralRatio() <= 0.48) used += runWeakPointAssaults(faction, params, memory, orders - used, focus);
    if (used < orders && neutralRatio() <= 0.28) used += runAssaults(faction, params, memory, orders - used, focus);
    if (used >= orders) {
      endPass();
      return used;
    }
    used += runNeutralBlitz(faction, params, memory, orders - used);
    if (used < orders) used += runOverflowAndStaging(faction, params, memory, orders - used, focus);
    if (used < orders && NW.runCommanderOverflow) used += finiteOr(NW.runCommanderOverflow(faction, params), 0);
    endPass();
    return used;
  }

  NW.ai.overlord = {
    run: runOverlordAI,
    fastRun: runFast,
    buildPlans,
    chooseStagingTarget,
    frontDepth,
  };
})();
