(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;
  const game = NW.game;

  function clamp(v, lo, hi) {
    return Math.max(lo, Math.min(hi, v));
  }

  function finiteOr(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
  }

  function syncCastleUnits(castle) {
    if (!castle) return;
    castle.units = NW.normalizeUnits(castle.units, finiteOr(castle.troops, 0), "shield");
    castle.troops = NW.unitTotal(castle.units);
  }

  function syncArmyUnits(army) {
    if (!army) return;
    army.units = NW.normalizeUnits(army.units, finiteOr(army.count, 0), "shield");
    army.count = NW.unitTotal(army.units);
  }

  function validArmy(army) {
    return !!army &&
      !army.dead &&
      Number.isFinite(army.count) &&
      Number.isFinite(army.x) &&
      Number.isFinite(army.y) &&
      army.count >= 0.5;
  }

  function validDispatch(dispatch) {
    return !!dispatch &&
      Number.isFinite(dispatch.remaining) &&
      Number.isFinite(dispatch.timer) &&
      Number.isFinite(dispatch.interval) &&
      dispatch.remaining > 0;
  }

  function sanitizeCastles() {
    const maxLevel = CONFIG.maxCastleLevel || 4;
    for (const c of game.castles) {
      if (!Number.isFinite(c.troops) || c.troops < 0) c.troops = 0;
      syncCastleUnits(c);
      if (!Number.isFinite(c.level) || c.level < 1) c.level = 1;
      if (c.level > maxLevel) c.level = maxLevel;
    }
  }

  function sanitizeArmies() {
    let write = 0;
    for (let read = 0; read < game.armies.length; read++) {
      const army = game.armies[read];
      if (army) syncArmyUnits(army);
      if (!validArmy(army) || !army.target || !Array.isArray(army.points) || army.points.length < 2) {
        if (army) NW.releaseArmy(army);
        continue;
      }
      game.armies[write++] = army;
    }
    game.armies.length = write;
  }

  function sanitizeDispatches() {
    let write = 0;
    for (let read = 0; read < game.dispatches.length; read++) {
      const dispatch = game.dispatches[read];
      if (!validDispatch(dispatch) || !dispatch.target || !Array.isArray(dispatch.points) || dispatch.points.length < 2) continue;
      game.dispatches[write++] = dispatch;
    }
    game.dispatches.length = write;
  }

  function sanitizeSimulationState() {
    sanitizeCastles();
    sanitizeArmies();
    sanitizeDispatches();
  }

  function aiDifficultyParams() {
    const fallback = CONFIG.difficulty.normal || {
      threshold: 20,
      minInterval: 2.9,
      maxInterval: 5.6,
      ratio: 0.5,
      aggression: 0.28,
    };
    const raw = CONFIG.difficulty[game.settings.difficulty] || fallback;
    const minInterval = Math.max(0.1, finiteOr(raw.minInterval, fallback.minInterval));
    const maxInterval = Math.max(minInterval, finiteOr(raw.maxInterval, fallback.maxInterval));
    return {
      threshold: Math.max(0, finiteOr(raw.threshold, fallback.threshold)),
      minInterval,
      maxInterval,
      ratio: clamp(finiteOr(raw.ratio, fallback.ratio), 0.01, 1),
      aggression: clamp(finiteOr(raw.aggression, fallback.aggression), 0, 1),
    };
  }

  function newWorld() {
    NW.generateMap(game.settings.castleCount, game.settings.enemies, game.settings.seed);
    resetCamera();
    for (const army of game.armies) NW.releaseArmy(army);
    game.armies = [];
    game.dispatches = [];
    game.deployPathCache = new Map();
    game.flashes = [];
    game.skirmishes = [];
    game.battleZones = [];
    game.aiMemory = {};
    game.events = [];
    game.lastBattleEventTime = -99;
    game.selected = null;
    game.selectedGroup = [];
    game.inspectCastle = null;
    game.winner = null;
    game.winnerTeam = null;
    game.paused = false;
    game.speed = CONFIG.gameSpeedDefault;
    initStats();
    game.aiTimer = 0.45;
    game.aiOverflowTimer = CONFIG.aiCommanderOverflowInterval || 0.65;
    game.elapsed = 0;
    game.mouse.over = null;
    game.drag = { active: false, potential: false, sx: 0, sy: 0 };
    game.simRng = NW.rngFrom(game.settings.seed || "nodewars", "simulation");
    if (NW.renderBackgroundLayer) NW.renderBackgroundLayer();
    addEvent("match", null, "对局开始");
  }

  function resetCamera() {
    const cam = game.camera;
    if (!cam) return;
    const count = game.settings.castleCount || game.castles.length;
    const t = Math.max(0, Math.min(1, (count - 70) / 130));
    cam.zoom = 1 + t * 0.72;
    cam.x = CONFIG.W / 2 - CONFIG.W / cam.zoom / 2;
    cam.y = CONFIG.H / 2 - CONFIG.H / cam.zoom / 2;
    if (NW.clampCamera) NW.clampCamera();
  }

  function resetGame() {
    newWorld();
    game.sendRatio = CONFIG.sendRatioDefault;
    game.status = "playing";
    game.previousStatus = "playing";
    game.hasStarted = true;
    if (NW.updateRatioButtons) NW.updateRatioButtons();
    if (NW.updateSpeedButtons) NW.updateSpeedButtons();
  }

  function initStats() {
    game.stats = {};
    for (const f of activeFactions()) {
      game.stats[f] = {
        produced: 0,
        sent: 0,
        lost: 0,
        killed: 0,
        merit: 0,
        captures: 0,
        upgrades: 0,
        maxTroops: 0,
        maxCastles: 0,
      };
    }
  }

  function statFor(faction) {
    if (!game.stats[faction]) {
      game.stats[faction] = {
        produced: 0,
        sent: 0,
        lost: 0,
        killed: 0,
        merit: 0,
        captures: 0,
        upgrades: 0,
        maxTroops: 0,
        maxCastles: 0,
      };
    }
    return game.stats[faction];
  }

  function addStat(faction, key, value) {
    if (!faction || faction === "neutral" || !Number.isFinite(value) || value <= 0) return;
    const stats = statFor(faction);
    stats[key] = finiteOr(stats[key], 0) + value;
  }

  function recordLoss(owner, amount) {
    addStat(owner, "lost", amount);
  }

  function recordKill(owner, amount) {
    addStat(owner, "killed", amount);
    addStat(owner, "merit", amount);
  }

  function recordCapture(owner) {
    addStat(owner, "captures", 1);
  }

  function captureMeritValue(castle) {
    const table = CONFIG.captureMeritByLevel || {};
    const level = Math.max(1, Math.min(CONFIG.maxCastleLevel || 4, Math.floor(finiteOr(castle && castle.level, 1))));
    return finiteOr(table[level], level * 200);
  }

  function awardCaptureMerit(owner, previousOwner, castle) {
    if (!previousOwner || previousOwner === "neutral" || previousOwner === owner) return;
    addStat(owner, "merit", captureMeritValue(castle));
  }

  function addEvent(kind, faction, text) {
    game.events.push({ kind, faction, text, time: game.elapsed });
    if (game.events.length > CONFIG.maxEventLog) {
      game.events.splice(0, game.events.length - CONFIG.maxEventLog);
    }
  }

  function updateStatsPeaks() {
    for (const f of activeFactions()) {
      const totals = factionTotals(f);
      const stats = statFor(f);
      stats.maxTroops = Math.max(stats.maxTroops, totals.troops);
      stats.maxCastles = Math.max(stats.maxCastles, totals.castles);
    }
  }

  function activeFactions() {
    return ["player"].concat(NW.enemyList(game.settings.enemies));
  }

  function factionController(faction) {
    const controllers = game.settings.controllers || {};
    return controllers[faction] || (faction === "player" ? "human" : "ai");
  }

  function teamOf(faction) {
    if (!faction || faction === "neutral") return faction || "neutral";
    const teams = game.settings.teams || {};
    return teams[faction] || faction;
  }

  function teamLabel(team) {
    const members = activeFactions().filter((f) => teamOf(f) === team);
    if (members.length <= 1) return members[0] ? NW.factionResultLabel(members[0]) : "中立";
    return `队伍 ${team}`;
  }

  function sameTeam(a, b) {
    if (!a || !b || a === "neutral" || b === "neutral") return a === b;
    return teamOf(a) === teamOf(b);
  }

  function isHumanFaction(faction) {
    return factionController(faction) === "human";
  }

  function isAiFaction(faction) {
    return factionController(faction) === "ai";
  }

  function hasHumanFactions() {
    return activeFactions().some((f) => isHumanFaction(f));
  }

  function humanFactions() {
    return activeFactions().filter((f) => isHumanFaction(f));
  }

  function viewerSeesFullMap() {
    return game.settings.visibility !== "fog" || humanFactions().length !== 1;
  }

  function openSettings() {
    if (game.status !== "menu") game.previousStatus = game.status;
    game.status = "menu";
    game.selected = null;
    game.selectedGroup = [];
    game.inspectCastle = null;
    game.drag.active = false;
    game.drag.potential = false;
  }

  function closeSettings() {
    if (!game.hasStarted) return false;
    game.status = game.previousStatus && game.previousStatus !== "menu" ? game.previousStatus : "playing";
    return true;
  }

  function inView(faction, target) {
    if (game.settings.visibility === "full") return true;
    if (sameTeam(target.owner, faction)) return true;
    for (const id of target.adj) {
      if (sameTeam(game.castles[id].owner, faction)) return true;
    }
    for (const c of game.castles) {
      if (!sameTeam(c.owner, faction) || c.special !== "watch") continue;
      for (const id of c.adj) {
        if (id === target.id) return true;
        for (const next of game.castles[id].adj) if (next === target.id) return true;
      }
    }
    return false;
  }

  function adjacentDeployPath(source, target) {
    if (!source || !target || source === target) return null;
    if (!game.deployPathCache) game.deployPathCache = new Map();
    const cacheKey = source.id + ">" + target.id + ":" + source.owner + ":" + target.owner;
    if (game.deployPathCache.has(cacheKey)) {
      const cached = game.deployPathCache.get(cacheKey);
      return cached ? cached.slice() : null;
    }
    const n = game.castles.length;
    const prev = Array(n).fill(-1);
    const distTo = Array(n).fill(Infinity);
    const used = Array(n).fill(false);
    distTo[source.id] = 0;

    for (let iter = 0; iter < n; iter++) {
      let u = -1;
      let best = Infinity;
      for (let i = 0; i < n; i++) {
        if (!used[i] && distTo[i] < best) {
          best = distTo[i];
          u = i;
        }
      }
      if (u < 0 || u === target.id) break;
      used[u] = true;
      const current = game.castles[u];

      for (const id of current.adj) {
        const next = game.castles[id];
        if (!next) continue;
        if (id !== target.id && !sameTeam(next.owner, source.owner)) continue;
        const edge = game.edgeMap.get(NW.edgeKey(u, id));
        const step = edge ? edge.length : NW.dist(current, next);
        const nd = distTo[u] + step;
        if (nd < distTo[id]) {
          distTo[id] = nd;
          prev[id] = u;
        }
      }
    }

    if (!Number.isFinite(distTo[target.id])) {
      game.deployPathCache.set(cacheKey, null);
      return null;
    }
    const path = [];
    for (let at = target.id; at >= 0; at = prev[at]) {
      path.push(at);
      if (at === source.id) break;
    }
    path.reverse();
    const result = path[0] === source.id ? path : null;
    game.deployPathCache.set(cacheKey, result ? result.slice() : null);
    return result;
  }

  function deployPath(source, target) {
    if (!source || !target || source === target) return null;
    if (game.settings.attackRange === "adjacent" || sameTeam(source.owner, target.owner)) {
      return adjacentDeployPath(source, target);
    }
    if (!inView(source.owner, target)) return null;
    return NW.findRoadPath(source, target);
  }

  function canAttack(source, target) {
    return !!deployPath(source, target);
  }

  function sendArmy(source, target, ratio) {
    if (!source || !target || source === target) return false;
    if (!Number.isFinite(source.troops) || source.troops <= 0) return false;
    if (!Number.isFinite(ratio) || ratio <= 0) return false;
    const sendRatio = clamp(ratio, 0, 1);
    const pathIds = deployPath(source, target);
    if (!pathIds || pathIds.length < 2) return false;

    const count = Math.min(Math.floor(source.troops), Math.floor(source.troops * sendRatio));
    if (!Number.isFinite(count) || count < 1) return false;

    const points = NW.buildPathPoints(pathIds);
    if (points.length < 2) return false;

    const units = NW.takeUnits(source, count);
    addStat(source.owner, "sent", count);
    const site = source.special ? CONFIG.specialSites[source.special] : null;
    game.dispatches.push(new NW.Dispatch({
      owner: source.owner,
      source,
      target,
      count,
      units,
      points,
      pathIds,
      interval: source.special === "barracks" && site ? CONFIG.dispatchInterval * (1 - site.deploy) : CONFIG.dispatchInterval,
    }));
    return true;
  }

  function enemyHopDistances(faction) {
    const n = game.castles.length;
    const dist = Array(n).fill(Infinity);
    const queue = [];
    for (const c of game.castles) {
      if (!c || c.owner === "neutral" || sameTeam(c.owner, faction)) continue;
      dist[c.id] = 0;
      queue.push(c.id);
    }
    for (let qi = 0; qi < queue.length; qi++) {
      const c = game.castles[queue[qi]];
      if (!c) continue;
      for (const nextId of c.adj) {
        if (dist[nextId] <= dist[c.id] + 1) continue;
        dist[nextId] = dist[c.id] + 1;
        queue.push(nextId);
      }
    }
    return dist;
  }

  function gatherToCastle(target, faction) {
    if (!target || target.owner !== faction || !isHumanFaction(faction)) return 0;
    const enemyDist = enemyHopDistances(faction);
    const sources = game.castles
      .filter((c) => (
        c &&
        c !== target &&
        c.owner === faction &&
        finiteOr(c.troops, 0) >= 1 &&
        enemyDist[c.id] >= 2
      ))
      .sort((a, b) => {
        const da = NW.roadDistance ? NW.roadDistance(a, target) : NW.dist(a, target);
        const db = NW.roadDistance ? NW.roadDistance(b, target) : NW.dist(b, target);
        return da - db;
      });

    let sent = 0;
    for (const source of sources) {
      const before = finiteOr(source.troops, 0);
      if (sendArmy(source, target, 1)) sent += Math.max(0, before - finiteOr(source.troops, 0));
    }
    if (sent > 0) {
      addEvent("gather", faction, `${NW.factionResultLabel(faction)} 向城池 ${target.id + 1} 集结 ${Math.floor(sent)} 兵`);
      if (NW.syncDOM) NW.syncDOM();
    }
    return sent;
  }

  function attemptSend(source, target) {
    if (!canAttack(source, target)) {
      flashDenied(target);
      return false;
    }
    return sendArmy(source, target, game.sendRatio);
  }

  function resolveArrival(army) {
    const t = army.target;
    syncArmyUnits(army);
    syncCastleUnits(t);
    const count = finiteOr(army.count, 0);
    const troops = finiteOr(t.troops, 0);
    if (count < 1) return;

    if (sameTeam(t.owner, army.owner)) {
      NW.addUnits(t, army.units);
    } else {
      const defender = t.owner;
      const attackPower = NW.unitPower(army.units, "castle", t.units);
      const defendPower = NW.unitPower(t.units, "castle", army.units);
      if (attackPower > defendPower) {
        const attackerLoss = Math.min(count, count * (defendPower / Math.max(1, attackPower)));
        NW.removeUnits(army, attackerLoss);
        recordLoss(army.owner, attackerLoss);
        recordKill(defender, attackerLoss);
        recordLoss(defender, troops);
        recordKill(army.owner, troops);
        t.owner = army.owner;
        t.units = NW.normalizeUnits(army.units, army.count, "shield");
        t.troops = army.count;
        recordCapture(army.owner);
        awardCaptureMerit(army.owner, defender, t);
        addEvent("capture", army.owner, `${NW.factionResultLabel(army.owner)} 占领了城池 ${t.id + 1}`);
      } else {
        const defenderLoss = Math.min(troops, troops * (attackPower / Math.max(1, defendPower)));
        recordLoss(army.owner, count);
        recordKill(t.owner, count);
        recordLoss(t.owner, defenderLoss);
        recordKill(army.owner, defenderLoss);
        NW.removeUnits(t, defenderLoss);
      }
    }
  }

  function combatLoss(aCount, bCount, base, scale, dt) {
    aCount = finiteOr(aCount, 0);
    bCount = finiteOr(bCount, 0);
    base = finiteOr(base, 0);
    scale = finiteOr(scale, 0);
    dt = finiteOr(dt, 0);
    if (aCount < 0.5 || bCount < 0.5) return Math.min(aCount, bCount);
    return Math.min(aCount, (base + bCount * scale) * dt);
  }

  function poweredCasualties(realCount, ownPower, enemyPower, base, scale, dt) {
    realCount = finiteOr(realCount, 0);
    ownPower = finiteOr(ownPower, 0);
    enemyPower = finiteOr(enemyPower, 0);
    if (realCount <= 0 || ownPower <= 0 || enemyPower <= 0) return 0;
    const lostPower = combatLoss(ownPower, enemyPower, base, scale, dt);
    return Math.min(realCount, realCount * (lostPower / ownPower));
  }

  function occupyCastleFromArmy(army, castle) {
    const previousOwner = castle.owner;
    castle.owner = army.owner;
    if (previousOwner !== army.owner) {
      recordCapture(army.owner);
      awardCaptureMerit(army.owner, previousOwner, castle);
      addEvent("capture", army.owner, `${NW.factionResultLabel(army.owner)} 占领了城池 ${castle.id + 1}`);
    }

    if (castle.id === army.target.id) {
      syncArmyUnits(army);
      castle.units = NW.normalizeUnits(army.units, army.count, "shield");
      castle.troops = Math.max(0, finiteOr(army.count, 0));
      army.count = 0;
      army.dead = true;
      army.arrived = true;
      army.siegeCastleId = null;
      return;
    }

    const reserve = Math.min(
      finiteOr(army.count, 0),
      Math.max(1, Math.ceil(finiteOr(army.count, 0) * finiteOr(CONFIG.transitGarrisonRatio, 0.25)))
    );
    const reserveUnits = NW.takeUnits(army, reserve);
    castle.troops = reserve;
    castle.units = NW.normalizeUnits(reserveUnits, reserve, "shield");
    army.siegeCastleId = null;
    army.nodeReached = null;
    army.hold = CONFIG.skirmishHold * 0.5;
    if (army.count < 0.5) army.dead = true;
  }

  function handleCastleNode(army) {
    if (army.nodeReached === null || army.nodeReached === undefined || army.dead) return;
    const castle = game.castles[army.nodeReached];
    if (!castle) {
      army.nodeReached = null;
      return;
    }

    if (sameTeam(castle.owner, army.owner)) {
      if (castle.id === army.target.id) {
        NW.addUnits(castle, army.units);
        army.count = 0;
        army.dead = true;
        army.arrived = true;
      }
      army.nodeReached = null;
      return;
    }

    army.siegeCastleId = castle.id;
    army.hold = 0;
    flashSkirmish(castle.x, castle.y);
  }

  function resolveCastleSiege(army, dt) {
    if (army.siegeCastleId === null || army.dead) return;
    const castle = game.castles[army.siegeCastleId];
    if (!castle) {
      army.siegeCastleId = null;
      return;
    }

    if (sameTeam(castle.owner, army.owner)) {
      if (castle.id === army.target.id) {
        castle.troops = finiteOr(castle.troops, 0) + finiteOr(army.count, 0);
        army.count = 0;
        army.dead = true;
        army.arrived = true;
      } else {
        army.siegeCastleId = null;
        army.nodeReached = null;
      }
      return;
    }

    if (finiteOr(castle.troops, 0) < 0.5) {
      occupyCastleFromArmy(army, castle);
      return;
    }

    const defender = castle.owner;
    const site = castle.special ? CONFIG.specialSites[castle.special] : null;
    const defense = site ? finiteOr(site.defense, 0) : 0;
    syncArmyUnits(army);
    syncCastleUnits(castle);
    const armyPower = NW.unitPower(army.units, "castle", castle.units);
    const castlePower = NW.unitPower(castle.units, "castle", army.units);
    const armyLoss = poweredCasualties(army.count, armyPower, castlePower, CONFIG.siegeBaseDps, CONFIG.siegeScaleDps, dt);
    const castleLoss = poweredCasualties(castle.troops, castlePower, armyPower, CONFIG.siegeBaseDps, CONFIG.siegeScaleDps, dt) * (1 - defense);
    NW.removeUnits(army, armyLoss);
    NW.removeUnits(castle, castleLoss);
    recordLoss(army.owner, armyLoss);
    recordKill(defender, armyLoss);
    recordLoss(defender, castleLoss);
    recordKill(army.owner, castleLoss);
    army.hold = CONFIG.skirmishHold;

    if (game.simRng() < 0.45) {
      flashSkirmish(
        castle.x + (game.simRng() - 0.5) * castle.radius,
        castle.y + (game.simRng() - 0.5) * castle.radius
      );
    }

    if (army.count < 0.5) {
      army.count = 0;
      army.dead = true;
      army.siegeCastleId = null;
      castle.troops = Math.max(0, finiteOr(castle.troops, 0));
      return;
    }

    if (finiteOr(castle.troops, 0) < 0.5) {
      castle.troops = 0;
      occupyCastleFromArmy(army, castle);
    }
  }

  function flashDenied(c) {
    game.flashes.push({ x: c.x, y: c.y, t0: game.now, kind: "denied" });
  }

  function flashSkirmish(x, y) {
    game.skirmishes.push({ x, y, t0: game.now });
    if (game.skirmishes.length > CONFIG.maxSkirmishEffects) {
      game.skirmishes.splice(0, game.skirmishes.length - CONFIG.maxSkirmishEffects);
    }
  }

  function addBattleZone(x, y) {
    for (const z of game.battleZones) {
      if (Math.hypot(z.x - x, z.y - y) <= CONFIG.battleZoneRadius * 0.7) {
        z.x = (z.x + x) / 2;
        z.y = (z.y + y) / 2;
        z.ttl = CONFIG.battleZoneTtl;
        return z;
      }
    }
    const zone = { x, y, ttl: CONFIG.battleZoneTtl };
    game.battleZones.push(zone);
    if (game.elapsed - (game.lastBattleEventTime || -99) > 4) {
      addEvent("battle", null, "道路遭遇战爆发");
      game.lastBattleEventTime = game.elapsed;
    }
    return zone;
  }

  function spatialKey(cx, cy) {
    return cx + "," + cy;
  }

  function buildArmySpatialGrid(cellSize) {
    const grid = new Map();
    const active = [];

    for (let i = 0; i < game.armies.length; i++) {
      const army = game.armies[i];
      if (army.dead || army.arrived || army.count < 0.5) continue;
      const cx = Math.floor(army.x / cellSize);
      const cy = Math.floor(army.y / cellSize);
      active.push(i);

      const key = spatialKey(cx, cy);
      let bucket = grid.get(key);
      if (!bucket) {
        bucket = [];
        grid.set(key, bucket);
      }
      bucket.push(i);
    }

    return { grid, active, cellSize };
  }

  function eachNearbyArmy(spatial, x, y, radius, fn) {
    const cellSize = spatial.cellSize;
    const minX = Math.floor((x - radius) / cellSize);
    const maxX = Math.floor((x + radius) / cellSize);
    const minY = Math.floor((y - radius) / cellSize);
    const maxY = Math.floor((y + radius) / cellSize);

    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        const bucket = spatial.grid.get(spatialKey(cx, cy));
        if (!bucket) continue;
        for (const index of bucket) fn(index);
      }
    }
  }

  function seedBattleZones(spatial) {
    const trigger = CONFIG.collisionRadius;
    const trigger2 = trigger * trigger;

    for (const currentIndex of spatial.active) {
      const a = game.armies[currentIndex];
      if (a.dead || a.arrived || a.count < 1) continue;
      eachNearbyArmy(spatial, a.x, a.y, trigger, (candidateIndex) => {
        if (candidateIndex <= currentIndex) return;
        const b = game.armies[candidateIndex];
        if (b.dead || b.arrived || b.count < 1 || sameTeam(a.owner, b.owner)) return;

        const dx = a.x - b.x;
        const dy = a.y - b.y;
        if (dx * dx + dy * dy <= trigger2) addBattleZone((a.x + b.x) / 2, (a.y + b.y) / 2);
      });
    }
  }

  function resolveBattleZones(dt) {
    const spatial = buildArmySpatialGrid(CONFIG.spatialCellSize);
    seedBattleZones(spatial);
    const r = CONFIG.battleZoneRadius;
    const r2 = r * r;

    for (const z of game.battleZones) {
      const members = [];
      const totals = new Map();
      const unitTotals = new Map();

      eachNearbyArmy(spatial, z.x, z.y, r, (armyIndex) => {
        const a = game.armies[armyIndex];
        if (!validArmy(a) || a.arrived) return;
        const dx = a.x - z.x;
        const dy = a.y - z.y;
        if (dx * dx + dy * dy > r2) return;
        members.push(a);
        totals.set(a.owner, (totals.get(a.owner) || 0) + finiteOr(a.count, 0));
        const bucket = unitTotals.get(a.owner) || { shield: 0, cavalry: 0, archer: 0 };
        syncArmyUnits(a);
        for (const key of NW.UNIT_KEYS) bucket[key] += finiteOr(a.units[key], 0);
        unitTotals.set(a.owner, bucket);
      });

      if (totals.size < 2) {
        z.ttl -= dt;
        continue;
      }

      const owners = Array.from(totals.keys());
      let hasHostility = false;
      for (let i = 0; i < owners.length && !hasHostility; i++) {
        for (let j = i + 1; j < owners.length; j++) {
          if (!sameTeam(owners[i], owners[j])) {
            hasHostility = true;
            break;
          }
        }
      }
      if (!hasHostility) {
        z.ttl -= dt;
        continue;
      }

      z.ttl = CONFIG.battleZoneTtl;
      for (const a of members) {
        syncArmyUnits(a);
        let enemyTotal = 0;
        let enemyPower = 0;
        const enemyPowers = new Map();
        const enemyUnits = { shield: 0, cavalry: 0, archer: 0 };
        totals.forEach((total, owner) => {
          if (!sameTeam(owner, a.owner)) {
            enemyTotal += total;
            const ownerUnits = unitTotals.get(owner) || { shield: 0, cavalry: 0, archer: 0 };
            for (const key of NW.UNIT_KEYS) enemyUnits[key] += finiteOr(ownerUnits[key], 0);
            const power = NW.unitPower(ownerUnits, "field", a.units);
            enemyPowers.set(owner, power);
            enemyPower += power;
          }
        });
        if (!Number.isFinite(enemyTotal) || enemyTotal <= 0) continue;
        const ownPower = NW.unitPower(a.units, "field", enemyUnits);
        const loss = poweredCasualties(a.count, ownPower, enemyPower, CONFIG.skirmishBaseDps, CONFIG.skirmishScaleDps, dt);
        NW.removeUnits(a, loss);
        recordLoss(a.owner, loss);
        enemyPowers.forEach((power, owner) => {
          if (enemyPower > 0) recordKill(owner, loss * finiteOr(power / enemyPower, 0));
        });
        a.hold = Math.max(finiteOr(a.hold, 0), finiteOr(CONFIG.skirmishHold, 0.34));
        if (a.count < 0.5) a.dead = true;
      }

      if (game.simRng() < 0.9) {
        flashSkirmish(
          z.x + (game.simRng() - 0.5) * r * 0.45,
          z.y + (game.simRng() - 0.5) * r * 0.45
        );
      }
    }

    game.battleZones = game.battleZones.filter((z) => z.ttl > 0);
  }

  function mergeFriendlyArmies() {
    if (game.armies.length < CONFIG.mergeArmyThreshold) return;

    const cellSize = CONFIG.mergeCellSize;
    const buckets = new Map();
    const keep = [];

    for (const army of game.armies) {
      if (army.dead || army.arrived || army.siegeCastleId !== null || army.count >= CONFIG.maxMergedArmyCount) {
        keep.push(army);
        continue;
      }

      const cx = Math.floor(army.x / cellSize);
      const cy = Math.floor(army.y / cellSize);
      const targetId = army.target && army.target.id !== undefined ? army.target.id : "point";
      const key = army.owner + "|" + targetId + "|" + army.pathKey + "|" + army.segment + "|" + cx + "|" + cy;
      const existing = buckets.get(key);

      if (!existing || existing.count + army.count > CONFIG.maxMergedArmyCount) {
        buckets.set(key, army);
        keep.push(army);
        continue;
      }

      const total = finiteOr(existing.count, 0) + finiteOr(army.count, 0);
      if (!Number.isFinite(total) || total <= 0) {
        army.dead = true;
        NW.releaseArmy(army);
        continue;
      }
      existing.x = (existing.x * existing.count + army.x * army.count) / total;
      existing.y = (existing.y * existing.count + army.y * army.count) / total;
      existing.units = NW.normalizeUnits(existing.units, existing.count, "shield");
      army.units = NW.normalizeUnits(army.units, army.count, "shield");
      for (const key of NW.UNIT_KEYS) existing.units[key] += finiteOr(army.units[key], 0);
      existing.count = total;
      existing.hold = Math.max(finiteOr(existing.hold, 0), finiteOr(army.hold, 0));
      existing.lane = (finiteOr(existing.lane, 0) + finiteOr(army.lane, 0)) * 0.5;
      army.dead = true;
      NW.releaseArmy(army);
    }

    let write = 0;
    for (let read = 0; read < keep.length; read++) {
      const army = keep[read];
      if (!army.dead) keep[write++] = army;
    }
    keep.length = write;
    game.armies = keep;
  }

  function update(dt) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    sanitizeSimulationState();
    if (game.deployPathCache) game.deployPathCache.clear();
    game.elapsed += dt;

    const besiegedCastles = new Set();
    for (const a of game.armies) {
      if (!validArmy(a) || a.siegeCastleId === null || a.siegeCastleId === undefined) continue;
      const castle = game.castles[a.siegeCastleId];
      if (castle && !sameTeam(castle.owner, a.owner)) besiegedCastles.add(castle.id);
    }

    for (const c of game.castles) {
      if (besiegedCastles.has(c.id)) continue;
      const before = c.troops;
      c.produce(dt);
      addStat(c.owner, "produced", c.troops - before);
    }
    applyShrineAuras(dt);

    for (let i = game.dispatches.length - 1; i >= 0; i--) {
      if (game.dispatches[i].update(dt)) game.dispatches.splice(i, 1);
    }
    sanitizeSimulationState();

    for (const a of game.armies) resolveCastleSiege(a, dt);
    for (const a of game.armies) a.update(dt);
    for (const a of game.armies) handleCastleNode(a);
    mergeFriendlyArmies();
    resolveBattleZones(dt);

    let write = 0;
    for (let read = 0; read < game.armies.length; read++) {
      const a = game.armies[read];
      if (!validArmy(a)) {
        NW.releaseArmy(a);
        continue;
      }
      if (a.arrived) {
        resolveArrival(a);
        NW.releaseArmy(a);
        continue;
      }
      game.armies[write++] = a;
    }
    game.armies.length = write;
    sanitizeSimulationState();

    game.aiTimer -= dt;
    game.aiOverflowTimer -= dt;
    if (game.aiOverflowTimer <= 0) {
      const p = aiDifficultyParams();
      const strategies = game.settings.aiStrategies || {};
      for (const f of activeFactions()) {
        if (!isAiFaction(f)) continue;
        const strategy = strategies[f] || "strategic";
        const runner = NW.ai && NW.ai[strategy];
        if (runner && runner.fastRun) {
          runner.fastRun(f, p);
          continue;
        }
        if (strategy === "commander" && NW.runCommanderOverflow) {
          NW.runCommanderOverflow(f, p);
        }
        if (strategy === "commander" && NW.runCommanderExpansion) {
          NW.runCommanderExpansion(f, p);
        }
      }
      game.aiOverflowTimer = CONFIG.aiCommanderOverflowInterval || 0.65;
    }

    if (game.aiTimer <= 0) {
      const p = aiDifficultyParams();
      for (const f of activeFactions()) {
        if (isAiFaction(f)) autoUpgrade(f, p);
        if (isAiFaction(f)) NW.runAI(f, p);
      }
      game.aiTimer = p.minInterval + game.simRng() * (p.maxInterval - p.minInterval);
    }
    sanitizeSimulationState();

    checkVictory();
    updateStatsPeaks();
  }

  function upgradeCost(castle) {
    if (!castle || castle.level >= (CONFIG.maxCastleLevel || 4)) return Infinity;
    return CONFIG.castleUpgradeMeritCost || 3000;
  }

  function canUpgradeCastle(castle, faction) {
    if (!castle || castle.owner !== faction || castle.level >= (CONFIG.maxCastleLevel || 4)) return false;
    const cost = upgradeCost(castle);
    return Number.isFinite(cost) && finiteOr(statFor(faction).merit, 0) >= cost;
  }

  function upgradeCastle(castle, faction) {
    if (!canUpgradeCastle(castle, faction)) return false;
    const cost = upgradeCost(castle);
    if (!Number.isFinite(cost)) return false;
    const stats = statFor(faction);
    stats.merit = Math.max(0, finiteOr(stats.merit, 0) - cost);
    castle.level++;
    addStat(faction, "upgrades", 1);
    addEvent("upgrade", faction, `${NW.factionResultLabel(faction)} 将城池 ${castle.id + 1} 升到 ${castle.level} 级`);
    return true;
  }

  function applyShrineAuras(dt) {
    const site = CONFIG.specialSites.shrine;
    if (!site) return;
    for (const c of game.castles) {
      if (c.owner === "neutral" || c.special !== "shrine") continue;
      for (const id of c.adj) {
        const target = game.castles[id];
        const cap = finiteOr(target && target.productionCap, 40);
        if (!target || target.owner !== c.owner || finiteOr(target.troops, 0) >= cap) continue;
        const before = finiteOr(target.troops, 0);
        const gain = Math.min(cap - before, finiteOr(site.aura, 0) * dt);
        const mix = NW.normalizeMix(target.productionMix);
        NW.addUnits(target, {
          shield: gain * mix.shield,
          cavalry: gain * mix.cavalry,
          archer: gain * mix.archer,
        });
        addStat(target.owner, "produced", target.troops - before);
      }
    }
  }

  function autoUpgrade(faction, params) {
    void params;
    const candidates = game.castles
      .filter((c) => c.owner === faction && c.level < (CONFIG.maxCastleLevel || 4))
      .sort((a, b) => {
        const av = (a.special ? 60 : 0) + a.adj.size * 12 + a.troops;
        const bv = (b.special ? 60 : 0) + b.adj.size * 12 + b.troops;
        return bv - av;
      });

    for (const c of candidates) {
      if (canUpgradeCastle(c, faction)) {
        upgradeCastle(c, faction);
        return true;
      }
    }
    return false;
  }

  function setPaused(paused) {
    game.paused = !!paused;
    if (NW.syncDOM) NW.syncDOM();
  }

  function togglePause() {
    setPaused(!game.paused);
  }

  function setGameSpeed(speed) {
    const value = Number(speed);
    game.speed = CONFIG.gameSpeeds.includes(value) ? value : CONFIG.gameSpeedDefault;
    if (NW.updateSpeedButtons) NW.updateSpeedButtons();
  }

  function hasFactionPresence(faction) {
    return game.castles.some((c) => c.owner === faction) ||
      game.armies.some((a) => a.owner === faction) ||
      game.dispatches.some((d) => d.owner === faction && d.remaining > 0);
  }

  function hasTeamPresence(team) {
    return activeFactions().some((f) => teamOf(f) === team && hasFactionPresence(f));
  }

  function checkVictory() {
    if (game.status !== "playing") return;
    const teams = [];
    for (const f of activeFactions()) {
      const team = teamOf(f);
      if (!teams.includes(team) && hasTeamPresence(team)) teams.push(team);
    }
    if (teams.length > 1) return;

    game.winnerTeam = teams[0] || null;
    game.winner = activeFactions().find((f) => teamOf(f) === game.winnerTeam && hasFactionPresence(f)) || null;
    const humanWon = activeFactions().some((f) => teamOf(f) === game.winnerTeam && isHumanFaction(f));
    game.status = humanWon ? "won" : "lost";
    addEvent("result", game.winner, game.winnerTeam ? `${teamLabel(game.winnerTeam)} 获胜` : "无人获胜");
  }

  function updateVisibility() {
    if (viewerSeesFullMap()) {
      for (const c of game.castles) c._vis = true;
      return;
    }

    const viewerFaction = humanFactions()[0];
    for (const c of game.castles) c._vis = sameTeam(c.owner, viewerFaction);
    for (const c of game.castles) {
      if (!sameTeam(c.owner, viewerFaction)) continue;
      for (const id of c.adj) game.castles[id]._vis = true;
      if (c.special === "watch") {
        for (const id of c.adj) {
          for (const next of game.castles[id].adj) game.castles[next]._vis = true;
        }
      }
    }
  }

  function factionTotals(faction) {
    let castles = 0;
    let troops = 0;
    for (const c of game.castles) {
      if (c.owner === faction) { castles++; troops += finiteOr(c.troops, 0); }
    }
    for (const a of game.armies) if (a.owner === faction) troops += finiteOr(a.count, 0);
    for (const d of game.dispatches) if (d.owner === faction) troops += finiteOr(d.remaining, 0);
    return { castles, troops: Math.floor(troops) };
  }

  function incomingTroops(target, owner) {
    let troops = 0;
    for (const a of game.armies) {
      if (!target || !a.target || a.dead || a.arrived) continue;
      if (a.target.id === target.id && (owner === undefined || a.owner === owner)) troops += finiteOr(a.count, 0);
    }
    for (const d of game.dispatches) {
      if (!target || !d.target) continue;
      if (d.target.id === target.id && (owner === undefined || d.owner === owner)) troops += finiteOr(d.remaining, 0);
    }
    return troops;
  }

  function hostileIncomingTroops(target, faction) {
    let troops = 0;
    for (const a of game.armies) {
      if (!target || !a.target || a.dead || a.arrived) continue;
      if (a.target.id === target.id && !sameTeam(a.owner, faction)) troops += finiteOr(a.count, 0);
    }
    for (const d of game.dispatches) {
      if (!target || !d.target) continue;
      if (d.target.id === target.id && !sameTeam(d.owner, faction)) troops += finiteOr(d.remaining, 0);
    }
    return troops;
  }

  function enemiesTotals() {
    let castles = 0;
    let troops = 0;
    for (const f of NW.enemyList(game.settings.enemies)) {
      const t = factionTotals(f);
      castles += t.castles;
      troops += t.troops;
    }
    return { castles, troops };
  }

  NW.newWorld = newWorld;
  NW.resetGame = resetGame;
  NW.openSettings = openSettings;
  NW.closeSettings = closeSettings;
  NW.activeFactions = activeFactions;
  NW.factionController = factionController;
  NW.teamOf = teamOf;
  NW.teamLabel = teamLabel;
  NW.sameTeam = sameTeam;
  NW.isHumanFaction = isHumanFaction;
  NW.isAiFaction = isAiFaction;
  NW.hasHumanFactions = hasHumanFactions;
  NW.humanFactions = humanFactions;
  NW.viewerSeesFullMap = viewerSeesFullMap;
  NW.aiDifficultyParams = aiDifficultyParams;
  NW.inView = inView;
  NW.adjacentDeployPath = adjacentDeployPath;
  NW.deployPath = deployPath;
  NW.canAttack = canAttack;
  NW.sendArmy = sendArmy;
  NW.gatherToCastle = gatherToCastle;
  NW.attemptSend = attemptSend;
  NW.update = update;
  NW.setPaused = setPaused;
  NW.togglePause = togglePause;
  NW.setGameSpeed = setGameSpeed;
  NW.upgradeCost = upgradeCost;
  NW.canUpgradeCastle = canUpgradeCastle;
  NW.upgradeCastle = upgradeCastle;
  NW.addEvent = addEvent;
  NW.updateVisibility = updateVisibility;
  NW.factionTotals = factionTotals;
  NW.incomingTroops = incomingTroops;
  NW.hostileIncomingTroops = hostileIncomingTroops;
  NW.enemiesTotals = enemiesTotals;
})();
