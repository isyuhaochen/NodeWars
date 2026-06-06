(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;
  const game = NW.game;
  const A = NW.ai.common;

  function finiteOr(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
  }

  function clamp(v, lo, hi, fallback) {
    const value = finiteOr(v, fallback !== undefined ? fallback : lo);
    return Math.max(lo, Math.min(hi, value));
  }

  function safeRatio(numerator, denominator, fallback) {
    const safeFallback = finiteOr(fallback, 0);
    if (!Number.isFinite(numerator) || !Number.isFinite(denominator) || denominator <= 0) return safeFallback;
    return numerator / denominator;
  }

  function normalizeParams(params) {
    const fallback = NW.aiDifficultyParams ? NW.aiDifficultyParams() : {
      threshold: 20,
      minInterval: 2.9,
      maxInterval: 5.6,
      ratio: 0.5,
      aggression: 0.28,
    };
    const raw = params || fallback;
    const minInterval = Math.max(0.1, finiteOr(raw.minInterval, fallback.minInterval));
    const maxInterval = Math.max(minInterval, finiteOr(raw.maxInterval, fallback.maxInterval));
    return {
      threshold: Math.max(0, finiteOr(raw.threshold, fallback.threshold)),
      minInterval,
      maxInterval,
      ratio: clamp(finiteOr(raw.ratio, fallback.ratio), 0.01, 1, fallback.ratio),
      aggression: clamp(finiteOr(raw.aggression, fallback.aggression), 0, 1, fallback.aggression),
    };
  }

  function difficultyRatio(params, fallback) {
    return clamp(params && params.ratio, 0.01, 1, fallback);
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

  function borderPressure(castle, faction) {
    return finiteOr(A.adjacentHostileCount(castle, faction), 0) * 11 +
      hostileIncoming(castle, faction) * 0.9 -
      sameTeamIncoming(castle, faction) * 0.32;
  }

  function sourceReserve(castle, faction, params) {
    const front = A.adjacentHostileCount(castle, faction);
    const pressure = borderPressure(castle, faction);
    const cap = Math.max(1, finiteOr(castle.maxTroops, 40));
    const base = finiteOr(params.threshold, 20) * (front ? 0.78 : 0.42);
    return clamp(base + pressure * 0.36, 5, cap * (front ? 0.62 : 0.34), 5);
  }

  function availableForce(castle, faction, params) {
    const reserve = sourceReserve(castle, faction, params);
    return Math.max(0, finiteOr(castle.troops, 0) - reserve);
  }

  function teamDefense(target, attacker) {
    const incomingFriendly = sameTeamIncoming(target, target.owner);
    const incomingAttack = sameTeamIncoming(target, attacker);
    const site = target.special ? CONFIG.specialSites[target.special] : null;
    const defenseBoost = site && site.defense ? 1 + site.defense * 0.85 : 1;
    const troops = finiteOr(target.troops, 0);
    if (NW.sameTeam(target.owner, attacker)) {
      return Math.max(0, troops + incomingFriendly - hostileIncoming(target, attacker));
    }
    return Math.max(0, (troops + incomingFriendly * 0.65) * defenseBoost - incomingAttack * 0.8);
  }

  function siteValue(castle) {
    if (!castle.special) return 0;
    const site = CONFIG.specialSites[castle.special] || {};
    return 34 +
      (site.production || 0) * 70 +
      (site.defense || 0) * 55 +
      (site.deploy || 0) * 52 +
      (site.aura || 0) * 40 +
      (site.sight || 0) * 26;
  }

  function adjacentCounts(castle, faction) {
    let friendly = 0;
    let enemy = 0;
    let neutral = 0;
    for (const id of castle.adj) {
      const owner = game.castles[id].owner;
      if (owner === "neutral") neutral++;
      else if (NW.sameTeam(owner, faction)) friendly++;
      else enemy++;
    }
    return { friendly, enemy, neutral };
  }

  function adjacentEnemyCount(castle, faction) {
    let count = 0;
    for (const id of castle.adj) {
      const owner = game.castles[id].owner;
      if (owner !== "neutral" && !NW.sameTeam(owner, faction)) count++;
    }
    return count;
  }

  function factionPower(faction) {
    if (!faction || faction === "neutral") return 0;
    const totals = NW.factionTotals(faction);
    return totals.castles * 130 + totals.troops;
  }

  function ownerPriority(owner, faction) {
    if (!owner || owner === "neutral" || NW.sameTeam(owner, faction)) return 0;
    const powers = NW.activeFactions()
      .filter((f) => !NW.sameTeam(f, faction))
      .map((f) => factionPower(f));
    const maxPower = Math.max(1, ...powers);
    return factionPower(owner) / maxPower;
  }

  function neutralPhaseBonus() {
    const neutral = game.castles.filter((c) => c.owner === "neutral").length;
    return clamp(neutral / Math.max(1, game.castles.length), 0, 1);
  }

  function openingExpansionIntensity() {
    const neutral = neutralPhaseBonus();
    if (neutral < 0.42) return 0;
    const neutralWeight = clamp((neutral - 0.42) / 0.32, 0, 1);
    const timeWeight = clamp((56 - game.elapsed) / 56, 0, 1);
    return neutralWeight * timeWeight;
  }

  function reachableNeutralCount(source, faction) {
    let count = 0;
    for (const target of A.reachableTargets(source, faction)) {
      if (target.owner === "neutral") count++;
    }
    return count;
  }

  function hasReachableNeutral(faction) {
    return A.ownedCastles(faction).some((castle) => reachableNeutralCount(castle, faction) > 0);
  }

  function openingReserve(source, faction, params, intensity) {
    if (!intensity || adjacentEnemyCount(source, faction)) return null;
    if (!reachableNeutralCount(source, faction)) return null;
    const troops = finiteOr(source.troops, 0);
    return Math.min(1, troops * 0.04);
  }

  function expansionAvailableForce(source, faction, params, intensity) {
    const reserve = openingReserve(source, faction, params, intensity);
    if (reserve !== null) return Math.max(0, source.troops - reserve);
    return availableForce(source, faction, params);
  }

  let structuralCacheSeed = null;
  let structuralCache = new Map();

  function structuralValue(castle) {
    if (structuralCacheSeed !== game._seedInt || structuralCache.size !== game.castles.length) {
      structuralCacheSeed = game._seedInt;
      structuralCache = new Map();
    }
    if (structuralCache.has(castle.id)) return structuralCache.get(castle.id);

    let bridgeRoads = 0;
    for (const id of castle.adj) {
      const edge = game.edgeMap.get(NW.edgeKey(castle.id, id));
      if (edge && edge.bridge) bridgeRoads++;
    }

    let components = 0;
    const seen = new Set([castle.id]);
    for (const id of castle.adj) {
      if (seen.has(id)) continue;
      components++;
      const queue = [id];
      seen.add(id);
      for (let qi = 0; qi < queue.length; qi++) {
        const current = game.castles[queue[qi]];
        for (const nextId of current.adj) {
          if (seen.has(nextId) || nextId === castle.id) continue;
          seen.add(nextId);
          queue.push(nextId);
        }
      }
    }

    const degree = castle.adj.size;
    const split = Math.max(0, components - 1);
    const corridor = degree <= 2 ? 24 : degree === 3 ? 10 : 0;
    const value = split * 46 + bridgeRoads * 24 + corridor;
    structuralCache.set(castle.id, value);
    return value;
  }

  function enemySplitValue(target, faction) {
    if (!target.owner || target.owner === "neutral" || NW.sameTeam(target.owner, faction)) return 0;
    const owner = target.owner;
    const enemyNodes = game.castles.filter((c) => c.owner === owner);
    if (enemyNodes.length < 4) return 0;

    const before = componentCountForOwner(owner, -1);
    const after = componentCountForOwner(owner, target.id);
    const splitGain = Math.max(0, after - before);
    if (!splitGain) return 0;

    const isolatedNeighbors = Array.from(target.adj)
      .map((id) => game.castles[id])
      .filter((c) => c.owner === owner && c.adj.size <= 2).length;

    return splitGain * 92 + isolatedNeighbors * 22;
  }

  function componentCountForOwner(owner, removedId) {
    const seen = new Set();
    let components = 0;

    for (const castle of game.castles) {
      if (castle.id === removedId || castle.owner !== owner || seen.has(castle.id)) continue;
      components++;
      const queue = [castle.id];
      seen.add(castle.id);

      for (let qi = 0; qi < queue.length; qi++) {
        const current = game.castles[queue[qi]];
        for (const id of current.adj) {
          const next = game.castles[id];
          if (id === removedId || !next || next.owner !== owner || seen.has(id)) continue;
          seen.add(id);
          queue.push(id);
        }
      }
    }

    return components;
  }

  function pocketValue(target, faction) {
    if (!target.owner || target.owner === "neutral" || NW.sameTeam(target.owner, faction)) return 0;
    let surrounded = 0;
    let enemySupport = 0;
    for (const id of target.adj) {
      const c = game.castles[id];
      if (NW.sameTeam(c.owner, faction)) surrounded++;
      else if (c.owner === target.owner) enemySupport++;
    }
    const componentSize = ownerComponentSize(target.owner, target.id);
    const smallPocket = componentSize <= 3 ? 82 : componentSize <= 6 ? 42 : 0;
    return surrounded * 34 + smallPocket - enemySupport * 12;
  }

  function ownerComponentSize(owner, startId) {
    const start = game.castles[startId];
    if (!start || start.owner !== owner) return 0;
    const seen = new Set([startId]);
    const queue = [startId];

    for (let qi = 0; qi < queue.length; qi++) {
      const current = game.castles[queue[qi]];
      for (const id of current.adj) {
        const next = game.castles[id];
        if (!next || next.owner !== owner || seen.has(id)) continue;
        seen.add(id);
        queue.push(id);
      }
    }

    return seen.size;
  }

  function targetValue(target, faction) {
    const adj = adjacentCounts(target, faction);
    const phase = neutralPhaseBonus();
    let value = A.castleValue(target) + siteValue(target) + structuralValue(target) +
      finiteOr(target.production, 0) * 14 + finiteOr(target.maxTroops, 40) * 0.22;

    if (target.owner === "neutral") {
      value += 86 + phase * 92;
      value += adj.friendly * 58 + adj.neutral * 14;
    } else {
      value += 70 + ownerPriority(target.owner, faction) * 96;
      value += adj.friendly * 64 + adj.enemy * 20;
      value += Math.min(60, Math.max(0, finiteOr(target.troops, 0) - finiteOr(target.maxTroops, 40)) * 0.18);
      value += enemySplitValue(target, faction) + pocketValue(target, faction);
    }

    if (adj.friendly >= 2) value += 34;
    if (adj.friendly === 0) value -= 36;
    return finiteOr(value, 0);
  }

  function deployDistance(source, target) {
    const path = NW.deployPath ? NW.deployPath(source, target) : NW.findRoadPath(source, target);
    if (!path || path.length < 2) return 9999;
    const points = NW.buildPathPoints(path);
    let distance = 0;
    for (let i = 1; i < points.length; i++) {
      distance += finiteOr(NW.dist(points[i - 1], points[i]), 9999);
    }
    return finiteOr(distance, 9999);
  }

  function buildSources(faction, params) {
    params = normalizeParams(params);
    return A.ownedCastles(faction)
      .map((castle) => ({
        castle,
        available: availableForce(castle, faction, params),
        pressure: borderPressure(castle, faction),
        overflow: overflowPressure(castle),
      }))
      .filter((s) => Number.isFinite(s.available) && Number.isFinite(s.overflow) && s.available >= 2)
      .sort((a, b) => b.overflow - a.overflow || b.available - a.available);
  }

  function overflowPressure(castle) {
    if (castle.owner === "neutral") return 0;
    const cap = Math.max(1, finiteOr(castle.maxTroops, 40));
    const troops = finiteOr(castle.troops, 0);
    const ratio = troops / cap;
    const soon = (troops + finiteOr(castle.production, 0) * 4) / cap;
    const threshold = CONFIG.aiCommanderOverflowRatio || 0.84;
    return Math.max(finiteOr(ratio - threshold, 0), finiteOr(soon - 0.98, 0), 0);
  }

  function isProductionBlocked(castle) {
    return castle.owner !== "neutral" && overflowPressure(castle) > 0;
  }

  function reservedAmount(memory, targetId) {
    const reservations = memory.commanderReservations || {};
    const item = reservations[targetId];
    if (!item || item.until < game.elapsed) return 0;
    return item.amount || 0;
  }

  function reserveTarget(memory, targetId, amount, ttl) {
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(ttl) || ttl <= 0) return;
    memory.commanderReservations = memory.commanderReservations || {};
    const current = memory.commanderReservations[targetId];
    const existing = current && current.until >= game.elapsed ? current.amount || 0 : 0;
    memory.commanderReservations[targetId] = {
      amount: existing + amount,
      until: game.elapsed + ttl,
    };
  }

  function pruneReservations(memory) {
    const reservations = memory.commanderReservations || {};
    Object.keys(reservations).forEach((key) => {
      if (reservations[key].until < game.elapsed) delete reservations[key];
    });
  }

  function candidateTargets(faction, sources, params, memory) {
    params = normalizeParams(params);
    memory = memory || A.memoryFor(faction);
    const byId = new Map();

    for (const source of sources) {
      for (const target of A.reachableTargets(source.castle, faction)) {
        if (NW.sameTeam(target.owner, faction)) continue;
        let entry = byId.get(target.id);
        if (!entry) {
          const defense = teamDefense(target, faction);
          const committed = sameTeamIncoming(target, faction) + reservedAmount(memory, target.id);
          entry = {
            target,
            defense,
            committed,
            sources: [],
            totalAvailable: 0,
            minDistance: Infinity,
          };
          byId.set(target.id, entry);
        }
        const distance = deployDistance(source.castle, target);
        if (!Number.isFinite(distance) || distance >= 9999 || !Number.isFinite(source.available)) continue;
        const available = Math.min(source.available, Math.max(0, finiteOr(source.castle.troops, 0)));
        if (available < 1) continue;
        entry.sources.push({ source: source.castle, available, distance });
        entry.totalAvailable += available;
        entry.minDistance = Math.min(entry.minDistance, distance);
      }
    }

    const plans = [];
    byId.forEach((entry) => {
      if (!entry.sources.length) return;
      entry.sources.sort((a, b) => a.distance - b.distance);
      const needed = entry.target.owner === "neutral"
        ? entry.defense * 1.04 + 4
        : entry.defense * 1.20 + 8;
      const alreadyEnough = entry.committed >= needed * 1.12;
      const forceRatio = safeRatio(entry.totalAvailable + entry.committed, Math.max(1, needed), 0);
      const value = targetValue(entry.target, faction);
      const frontKey = planFrontKey(entry.target, faction);
      const feasible = clamp(forceRatio, 0, 1.45);
      const feasibilityScore = feasible >= 1
        ? 90 + Math.min(70, (feasible - 1) * 80)
        : -Math.pow(1 - feasible, 2) * (entry.target.owner === "neutral" ? 120 : 210);
      const pressureBonus = entry.target.owner === "neutral" ? neutralPhaseBonus() * 36 : 58;
      const sourceBonus = Math.min(58, entry.sources.length * 13);
      const overCommitPenalty = entry.committed > needed * 1.55 ? 120 : 0;
      const score = value + pressureBonus + sourceBonus + feasibilityScore -
        entry.minDistance * 0.055 -
        entry.defense * 1.55 -
        overCommitPenalty -
        (alreadyEnough ? 170 : 0);

      if (![needed, forceRatio, score, entry.minDistance, entry.defense, entry.committed].every(Number.isFinite)) return;
      plans.push({ ...entry, needed, forceRatio, score, frontKey });
    });

    return plans.sort((a, b) => b.score - a.score);
  }

  function planFrontKey(target, faction) {
    if (target.owner && target.owner !== "neutral" && !NW.sameTeam(target.owner, faction)) {
      return "owner:" + target.owner;
    }

    let nearestOwner = "neutral";
    let nearestDistance = Infinity;
    for (const c of game.castles) {
      if (c.owner === "neutral" || NW.sameTeam(c.owner, faction)) continue;
      const d = NW.roadDistance(target, c);
      if (d < nearestDistance) {
        nearestDistance = d;
        nearestOwner = c.owner;
      }
    }

    const bx = Math.floor(target.x / 240);
    const by = Math.floor(target.y / 180);
    return "neutral:" + nearestOwner + ":" + bx + ":" + by;
  }

  function selectMultiFrontPlans(plans, memory) {
    const limit = CONFIG.aiCommanderFronts || 3;
    const selected = [];
    const usedFronts = new Set();
    const rememberedIds = (memory.commanderTargetIds || []).filter((id) =>
      plans.some((p) => p.target.id === id)
    );

    for (const id of rememberedIds) {
      if (selected.length >= limit) break;
      const plan = plans.find((p) => p.target.id === id);
      if (!plan || usedFronts.has(plan.frontKey)) continue;
      const best = plans[0];
      if (best && plan.score < best.score - 85) continue;
      selected.push(plan);
      usedFronts.add(plan.frontKey);
    }

    for (const plan of plans) {
      if (selected.length >= limit) break;
      if (usedFronts.has(plan.frontKey)) continue;
      if (plan.committed >= plan.needed * 1.35) continue;
      selected.push(plan);
      usedFronts.add(plan.frontKey);
    }

    if (!selected.length && plans[0]) selected.push(plans[0]);
    memory.commanderTargetIds = selected.map((p) => p.target.id);
    memory.commanderTargetId = memory.commanderTargetIds[0] || null;
    return selected;
  }

  function executeAttackPlan(plan, faction, params, ordersLeft, memory) {
    params = normalizeParams(params);
    let orders = 0;
    let assigned = finiteOr(plan.committed, 0);
    const target = plan.target;
    const acceptable = target.owner === "neutral" || plan.forceRatio >= 0.72 || game.simRng() < params.aggression + 0.18;
    if (!acceptable) return 0;

    const contributors = chooseSynchronizedContributors(plan, params);
    for (const item of contributors) {
      if (orders >= ordersLeft) break;
      const enoughMultiplier = target.owner === "neutral" ? 1.08 : 1.22;
      if (assigned >= plan.needed * enoughMultiplier) break;
      if (!Number.isFinite(item.available) || item.available < 2) continue;

      const source = item.source;
      const troops = finiteOr(source.troops, 0);
      if (troops < 1) continue;
      const liveAvailable = Math.min(item.available, Math.max(0, troops - sourceReserve(source, faction, params)));
      if (liveAvailable < 1) continue;
      const capped = troops >= finiteOr(source.maxTroops, 40) * 0.92;
      const desired = Math.min(
        liveAvailable,
        Math.max(2, finiteOr(plan.needed, 0) * 1.12 - assigned)
      );
      const baseRatio = difficultyRatio(params, 0.5);
      const ratio = capped
        ? Math.min(0.88, Math.max(baseRatio, safeRatio(desired, troops, baseRatio)))
        : clamp(safeRatio(desired, troops, baseRatio), 0.24, Math.max(baseRatio, 0.62), baseRatio);

      const count = Math.floor(troops * ratio);
      if (!Number.isFinite(count) || count < 1) continue;
      if (NW.sendArmy(source, target, ratio)) {
        assigned += count;
        reserveTarget(memory, target.id, count, Math.max(2.5, safeRatio(item.distance, CONFIG.armySpeed, 0) + 2));
        orders++;
      }
    }

    return orders;
  }

  function chooseSynchronizedContributors(plan, params) {
    const sources = plan.sources
      .filter((s) => s.source && Number.isFinite(s.available) && Number.isFinite(s.distance))
      .slice()
      .sort((a, b) => a.distance - b.distance);
    if (!sources.length) return [];
    if (sources.length <= 2) return sources;

    const windowDistance = (CONFIG.aiCommanderSyncWindow || 5.2) * CONFIG.armySpeed;
    let best = sources;
    let bestScore = -Infinity;

    for (let start = 0; start < sources.length; start++) {
      let force = 0;
      const group = [];
      const baseDistance = sources[start].distance;
      for (let i = start; i < sources.length; i++) {
        if (sources[i].distance - baseDistance > windowDistance) break;
        group.push(sources[i]);
        force += sources[i].available;
      }
      const enough = force + plan.committed >= plan.needed;
      const spread = group.length ? group[group.length - 1].distance - group[0].distance : 0;
      const score = (enough ? 180 : 0) + Math.min(force, plan.needed * 1.35) -
        spread * 0.18 + group.length * 10 - baseDistance * 0.025;
      if (score > bestScore) {
        bestScore = score;
        best = group;
      }
    }

    if (best.reduce((sum, item) => sum + item.available, 0) + plan.committed < plan.needed * 0.72) {
      return sources;
    }
    return best.sort((a, b) => b.distance - a.distance);
  }

  function chooseDefensePlan(faction, sources, params) {
    params = normalizeParams(params);
    let best = null;
    let bestScore = 0;

    for (const target of A.ownedCastles(faction)) {
      const pressure = borderPressure(target, faction);
      const need = pressure + params.threshold * 0.55 - finiteOr(target.troops, 0);
      if (need <= 3) continue;

      for (const source of sources) {
        if (source.castle === target || source.available < 3 || !NW.canAttack(source.castle, target)) continue;
        const score = need * 8 + A.castleValue(target) - deployDistance(source.castle, target) * 0.09;
        if (score > bestScore) {
          bestScore = score;
          best = { source: source.castle, target, need };
        }
      }
    }

    return best;
  }

  function frontSteps(start, faction) {
    if (A.adjacentHostileCount(start, faction) > 0) return 0;
    const seen = new Set([start.id]);
    const queue = [{ castle: start, steps: 0 }];

    for (let qi = 0; qi < queue.length; qi++) {
      const item = queue[qi];
      if (item.steps >= 7) continue;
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

  function chooseStagingTarget(source, faction) {
    const sourceSteps = frontSteps(source, faction);
    let best = null;
    let bestScore = -Infinity;

    for (const target of A.ownedCastles(faction)) {
      if (target === source || !NW.canAttack(source, target)) continue;
      const targetSteps = frontSteps(target, faction);
      const forward = sourceSteps - targetSteps;
      const front = A.adjacentHostileCount(target, faction);
      if (forward <= 0 && front === 0) continue;
      const overStack = Math.max(0, finiteOr(target.troops, 0) - finiteOr(target.maxTroops, 40));
      const score = forward * 90 + front * 74 + borderPressure(target, faction) * 3 -
        Math.min(60, overStack * 0.12) -
        deployDistance(source, target) * 0.035;
      if (score > bestScore) {
        bestScore = score;
        best = target;
      }
    }

    return bestScore > 0 ? best : null;
  }

  function stagingSendRatio(sourceInfo, faction, params) {
    const castle = sourceInfo.castle;
    const troops = finiteOr(castle.troops, 0);
    const cap = Math.max(1, finiteOr(castle.maxTroops, 40));
    const steps = frontSteps(castle, faction);
    const baseRatio = difficultyRatio(params, 0.5);
    if (steps > 3) return 1;
    const farBack = steps >= 5 ? 0.86 : steps >= 3 ? 0.76 : steps >= 2 ? 0.62 : 0.48;
    const productionBlocked = troops >= cap * 0.9;
    const desired = productionBlocked ? Math.max(farBack, baseRatio) : Math.max(farBack * 0.82, safeRatio(sourceInfo.available, troops, baseRatio));
    const upper = steps >= 3 ? 0.88 : 0.68;
    return clamp(desired, 0.28, upper, baseRatio);
  }

  function sourceTargetScore(source, target, faction, params) {
    params = normalizeParams(params);
    const defense = teamDefense(target, faction);
    const committed = sameTeamIncoming(target, faction);
    const available = availableForce(source, faction, params);
    const troops = finiteOr(source.troops, 0);
    const sendForce = Math.max(1, Math.floor(troops * overflowSendRatio(source, params)));
    const feasible = safeRatio(available + committed + sendForce * 0.45, Math.max(1, defense + 4), 0);
    const distance = deployDistance(source, target);
    const ownerBonus = target.owner === "neutral" ? neutralPhaseBonus() * 54 + 42 : 76 + ownerPriority(target.owner, faction) * 72;
    const capBonus = isProductionBlocked(source) ? 95 : 0;
    return finiteOr(targetValue(target, faction) + ownerBonus + Math.min(95, feasible * 52) + capBonus -
      defense * 1.45 -
      distance * 0.06 -
      (committed > defense * 1.45 && target.owner !== "neutral" ? 110 : 0), -Infinity);
  }

  function chooseOverflowAttackTarget(source, faction, params, usedFronts) {
    let best = null;
    let bestScore = -Infinity;

    for (const target of A.reachableTargets(source, faction)) {
      if (NW.sameTeam(target.owner, faction)) continue;
      const frontKey = planFrontKey(target, faction);
      const score = sourceTargetScore(source, target, faction, params) - (usedFronts && usedFronts.has(frontKey) ? 54 : 0);
      if (score > bestScore) {
        bestScore = score;
        best = target;
      }
    }

    return best;
  }

  function overflowSendRatio(source, params) {
    params = normalizeParams(params);
    const cap = Math.max(1, finiteOr(source.maxTroops, 40));
    const targetStock = cap * 0.62;
    const troops = finiteOr(source.troops, 0);
    const drain = Math.max(troops - targetStock, troops * 0.28);
    const base = safeRatio(drain, Math.max(1, troops), 0);
    const pressure = overflowPressure(source);
    const upper = troops > cap ? 0.82 : 0.68;
    const baseRatio = difficultyRatio(params, 0.5);
    return clamp(Math.max(base, baseRatio * 0.72, pressure > 0.2 ? 0.46 : 0.34), 0.24, upper, baseRatio);
  }

  function runOverflowOrders(faction, params, ordersLeft) {
    params = normalizeParams(params);
    let orders = 0;
    const usedFronts = new Set();
    const urgent = A.ownedCastles(faction)
      .filter((castle) => finiteOr(castle.troops, 0) > params.threshold && isProductionBlocked(castle))
      .sort((a, b) => overflowPressure(b) - overflowPressure(a) || finiteOr(b.troops, 0) - finiteOr(a.troops, 0));

    for (const source of urgent) {
      if (orders >= ordersLeft) break;
      if (finiteOr(source.troops, 0) <= params.threshold) continue;

      const ratio = overflowSendRatio(source, params);
      const attack = chooseOverflowAttackTarget(source, faction, params, usedFronts);
      if (attack && NW.sendArmy(source, attack, ratio)) {
        usedFronts.add(planFrontKey(attack, faction));
        orders++;
        continue;
      }

      const staging = chooseStagingTarget(source, faction);
      if (staging && NW.sendArmy(source, staging, Math.max(ratio, stagingSendRatio({ castle: source, available: availableForce(source, faction, params) }, faction, params)))) {
        orders++;
      }
    }

    return orders;
  }

  function shouldExpandFast(faction) {
    return neutralPhaseBonus() >= (CONFIG.aiCommanderExpansionNeutralRatio || 0.38) || hasReachableNeutral(faction);
  }

  function expansionTargetScore(source, target, faction, params, targetReserved, opening) {
    params = normalizeParams(params);
    if (target.owner !== "neutral") return -Infinity;
    const defense = teamDefense(target, faction);
    const committed = sameTeamIncoming(target, faction) + (targetReserved.get(target.id) || 0);
    const needed = defense * (opening ? 1.22 : 1.02) + (opening ? 5 : 3);
    if (committed >= needed * (opening ? 1.12 : 1.08)) return -Infinity;

    const available = expansionAvailableForce(source, faction, params, opening);
    const distance = deployDistance(source, target);
    const adj = adjacentCounts(target, faction);
    const gap = Math.max(0, needed - committed);
    const canTake = available + committed >= needed * (opening ? 1.0 : 0.72);
    let score = siteValue(target) + finiteOr(target.production, 0) * 18 + finiteOr(target.maxTroops, 40) * 0.18 +
      adj.friendly * 74 + adj.neutral * 10 + structuralValue(target) * 0.45 +
      (canTake ? 90 : 0) -
      defense * 1.35 -
      distance * 0.075;
    if (opening) {
      score += opening * (
        130 +
        adj.friendly * 52 +
        adj.neutral * 8 +
        (finiteOr(target.troops, 0) <= 12 ? 54 : 0) +
        (target.special ? 24 : 0) -
        Math.abs(available - gap) * 0.12 -
        defense * 0.42 -
        distance * 0.055
      );
    }
    return finiteOr(score, -Infinity);
  }

  function chooseExpansionTarget(source, faction, params, targetReserved, opening) {
    let best = null;
    let bestScore = -Infinity;

    for (const target of A.reachableTargets(source, faction)) {
      const score = expansionTargetScore(source, target, faction, params, targetReserved, opening);
      if (score > bestScore) {
        bestScore = score;
        best = target;
      }
    }

    return bestScore > (opening ? -140 : -60) ? best : null;
  }

  function openingNeutralPlans(faction, params) {
    params = normalizeParams(params);
    const byId = new Map();
    for (const source of A.ownedCastles(faction)) {
      const troops = finiteOr(source.troops, 0);
      if (troops < 2 || adjacentEnemyCount(source, faction)) continue;
      const reserve = openingReserve(source, faction, params, 1);
      const available = Math.max(0, troops - (reserve === null ? 1 : reserve));
      if (available < 2) continue;
      for (const target of A.reachableTargets(source, faction)) {
        if (target.owner !== "neutral") continue;
        const distance = deployDistance(source, target);
        if (!Number.isFinite(distance) || distance >= 9999) continue;
        let plan = byId.get(target.id);
        if (!plan) {
          const defense = teamDefense(target, faction);
          const needed = defense * 1.34 + 7;
          plan = {
            target,
            defense,
            needed,
            committed: sameTeamIncoming(target, faction),
            sources: [],
          };
          byId.set(target.id, plan);
        }
        plan.sources.push({ source, available, distance });
      }
    }

    const plans = Array.from(byId.values()).filter((plan) => plan.sources.length);
    for (const plan of plans) {
      plan.sources.sort((a, b) => a.distance - b.distance || finiteOr(b.source.troops, 0) - finiteOr(a.source.troops, 0));
      const targetTroops = finiteOr(plan.target.troops, 0);
      const troopPenalty = targetTroops * 36;
      const nearestDistance = finiteOr(plan.sources[0].distance, 9999);
      const captureReady = plan.sources.reduce((sum, s) => sum + s.available, 0) + plan.committed >= plan.needed;
      plan.score =
        (captureReady ? 180 : 0) +
        adjacentCounts(plan.target, faction).friendly * 110 +
        (targetTroops <= 10 ? 160 : targetTroops <= 14 ? 80 : 0) +
        siteValue(plan.target) * 0.25 -
        troopPenalty -
        plan.defense * 22 -
        nearestDistance * 0.38;
    }
    return plans.sort((a, b) => b.score - a.score);
  }

  function runOpeningExpansionOrders(faction, params, ordersLeft) {
    params = normalizeParams(params);
    let orders = 0;
    const plans = openingNeutralPlans(faction, params);

    for (const plan of plans) {
      if (orders >= ordersLeft) break;
      let assigned = finiteOr(plan.committed, 0);
      const targetNeed = plan.needed * 1.08;
      if (assigned >= targetNeed) continue;
      const livePotential = assigned + plan.sources.reduce((sum, item) => {
        const troops = finiteOr(item.source.troops, 0);
        const reserve = openingReserve(item.source, faction, params, 1);
        return sum + Math.max(0, troops - (reserve === null ? 1 : reserve));
      }, 0);
      if (livePotential < targetNeed * 0.92) continue;

      for (const item of plan.sources) {
        if (orders >= ordersLeft || assigned >= targetNeed) break;
        const source = item.source;
        const troops = finiteOr(source.troops, 0);
        if (troops < 2) continue;
        const reserve = openingReserve(source, faction, params, 1);
        const usable = Math.max(0, troops - (reserve === null ? 1 : reserve));
        if (usable < 1) continue;
        const gap = Math.max(2, targetNeed - assigned);
        const desired = Math.min(usable, Math.max(gap, Math.min(usable, troops * 0.72)));
        const ratio = clamp(safeRatio(desired, Math.max(1, troops), 0.72), 0.55, 0.98, 0.72);
        const count = Math.floor(troops * ratio);
        if (!Number.isFinite(count) || count < 1) continue;
        if (NW.sendArmy(source, plan.target, ratio)) {
          assigned += count;
          orders++;
        }
      }
    }

    return orders;
  }

  function runExpansionOrders(faction, params, ordersLeft) {
    params = normalizeParams(params);
    const opening = openingExpansionIntensity();
    const persistent = hasReachableNeutral(faction);
    if (!shouldExpandFast(faction) && !opening && !persistent) return 0;
    if (opening) return runOpeningExpansionOrders(faction, params, ordersLeft);
    let orders = 0;
    const targetReserved = new Map();
    const perCastleLimit = opening ? 1 : (CONFIG.aiCommanderExpansionOrdersPerCastle || 2);
    const minSourceTroops = Math.max(2, params.threshold * (opening ? 0.2 : persistent ? 0.45 : 0.72));
    const stopSourceTroops = Math.max(1, params.threshold * (opening ? 0.12 : persistent ? 0.28 : 0.55));
    const sources = A.ownedCastles(faction)
      .filter((castle) => finiteOr(castle.troops, 0) > minSourceTroops && (persistent ? reachableNeutralCount(castle, faction) > 0 : true))
      .sort((a, b) => {
        if (opening) {
          return reachableNeutralCount(b, faction) - reachableNeutralCount(a, faction) ||
            finiteOr(b.troops, 0) - finiteOr(a.troops, 0);
        }
        if (persistent) {
          return reachableNeutralCount(b, faction) - reachableNeutralCount(a, faction) ||
            finiteOr(b.troops, 0) - finiteOr(a.troops, 0);
        }
        return safeRatio(finiteOr(b.troops, 0), Math.max(1, finiteOr(b.maxTroops, 40)), 0) -
          safeRatio(finiteOr(a.troops, 0), Math.max(1, finiteOr(a.maxTroops, 40)), 0);
      });

    for (const source of sources) {
      if (orders >= ordersLeft) break;
      let sentFromSource = 0;
      while (orders < ordersLeft && sentFromSource < perCastleLimit && finiteOr(source.troops, 0) > stopSourceTroops) {
        const target = chooseExpansionTarget(source, faction, params, targetReserved, opening);
        if (!target) break;

        const defense = teamDefense(target, faction);
        const committed = sameTeamIncoming(target, faction) + (targetReserved.get(target.id) || 0);
        const needed = defense * (opening ? 1.28 : 1.04) + (opening ? 6 : 4);
        const desired = Math.max(2, needed * (opening ? 1.12 : 1.08) - committed);
        const troops = finiteOr(source.troops, 0);
        const capped = troops >= finiteOr(source.maxTroops, 40) * 0.82;
        let ratio;
        if (opening) {
          const reserve = openingReserve(source, faction, params, opening);
          const usable = Math.max(0, troops - (reserve === null ? sourceReserve(source, faction, params) : reserve));
          const decisiveCount = Math.max(desired, troops * 0.58);
          const desiredCount = Math.min(usable, decisiveCount);
          ratio = clamp(safeRatio(desiredCount, Math.max(1, troops), 0.58), 0.5, 0.96, 0.58);
        } else {
          const baseRatio = difficultyRatio(params, 0.5);
          ratio = capped
            ? clamp(Math.max(safeRatio(desired, troops, baseRatio), persistent ? 0.28 : 0.32), 0.2, persistent ? 0.72 : 0.64, baseRatio)
            : clamp(safeRatio(desired, troops, baseRatio), 0.16, persistent ? 0.58 : 0.48, baseRatio);
        }
        const count = Math.floor(troops * ratio);
        if (!Number.isFinite(count) || count < 1) break;
        if (!NW.sendArmy(source, target, ratio)) break;
        targetReserved.set(target.id, (targetReserved.get(target.id) || 0) + count);
        orders++;
        sentFromSource++;
      }
    }

    return orders;
  }

  function runCommanderAI(faction, params) {
    params = normalizeParams(params);
    const urgentCount = A.ownedCastles(faction).filter(isProductionBlocked).length;
    const configuredLimit = finiteOr(CONFIG.aiCommanderMaxOrders || CONFIG.aiMaxOrdersPerTick, 3);
    const orderLimit = Math.max(configuredLimit, urgentCount + 2);
    let orders = 0;
    const memory = A.memoryFor(faction);
    pruneReservations(memory);
    let sources = buildSources(faction, params);
    if (!sources.length) return 0;

    const defense = chooseDefensePlan(faction, sources, params);
    if (defense && orders < orderLimit) {
      const ratio = clamp(safeRatio(defense.need + 4, defense.source.troops, difficultyRatio(params, 0.5)), 0.25, 0.55);
      if (NW.sendArmy(defense.source, defense.target, ratio)) orders++;
    }

    if (orders < orderLimit) {
      orders += runOverflowOrders(faction, params, orderLimit - orders);
      sources = buildSources(faction, params);
    }

    if (orders < orderLimit) {
      orders += runExpansionOrders(faction, params, orderLimit - orders);
      sources = buildSources(faction, params);
    }

    let plans = candidateTargets(faction, sources, params, memory);
    const objectives = selectMultiFrontPlans(plans, memory);

    for (let i = 0; i < objectives.length && orders < orderLimit; i++) {
      const freshPlan = candidateTargets(faction, buildSources(faction, params), params, memory)
        .find((p) => p.target.id === objectives[i].target.id);
      if (!freshPlan) continue;
      const remainingFronts = objectives.length - i;
      const budget = Math.min(
        CONFIG.aiCommanderOrdersPerFront || 3,
        Math.max(1, Math.ceil((orderLimit - orders) / remainingFronts))
      );
      orders += executeAttackPlan(freshPlan, faction, params, budget, memory);
      sources = buildSources(faction, params);
      plans = candidateTargets(faction, sources, params, memory);
    }

    if (orders < orderLimit) {
      for (const source of sources) {
        if (orders >= orderLimit) break;
        const troops = finiteOr(source.castle.troops, 0);
        if (troops < finiteOr(source.castle.maxTroops, 40) * 0.9 && source.available < params.threshold) continue;
        const target = chooseStagingTarget(source.castle, faction);
        if (!target) continue;
        const ratio = stagingSendRatio(source, faction, params);
        if (NW.sendArmy(source.castle, target, ratio)) orders++;
      }
    }

    return orders;
  }

  function runCommanderOverflow(faction, params) {
    params = normalizeParams(params);
    const urgentCount = A.ownedCastles(faction).filter(isProductionBlocked).length;
    if (!urgentCount) return 0;
    return runOverflowOrders(faction, params, urgentCount);
  }

  function runCommanderExpansion(faction, params) {
    params = normalizeParams(params);
    const opening = openingExpansionIntensity();
    const persistent = hasReachableNeutral(faction);
    if (!shouldExpandFast(faction) && !opening && !persistent) return 0;
    const minSourceTroops = Math.max(2, params.threshold * (opening ? 0.2 : persistent ? 0.45 : 0.72));
    const sourceCount = A.ownedCastles(faction)
      .filter((castle) => finiteOr(castle.troops, 0) > minSourceTroops && (persistent ? reachableNeutralCount(castle, faction) > 0 : true)).length;
    if (!sourceCount) return 0;
    const perCastleLimit = opening ? 1 : (CONFIG.aiCommanderExpansionOrdersPerCastle || 2);
    const maxOrders = opening
      ? Math.max(CONFIG.aiCommanderMaxOrders || 10, sourceCount * perCastleLimit)
      : (CONFIG.aiCommanderMaxOrders || 10);
    return runExpansionOrders(faction, params, Math.min(sourceCount * perCastleLimit, maxOrders));
  }

  NW.ai.commander = {
    run: runCommanderAI,
    candidateTargets,
    chooseStagingTarget,
    chooseDefensePlan,
    deployDistance,
  };
  NW.runCommanderOverflow = runCommanderOverflow;
  NW.runCommanderExpansion = runCommanderExpansion;
})();
