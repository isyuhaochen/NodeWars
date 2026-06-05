(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;
  const game = NW.game;

  function newWorld() {
    NW.generateMap(game.settings.castleCount, game.settings.enemies, game.settings.seed);
    for (const army of game.armies) NW.releaseArmy(army);
    game.armies = [];
    game.dispatches = [];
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
    game.aiTimer = 3;
    game.elapsed = 0;
    game.mouse.over = null;
    game.drag = { active: false, potential: false, sx: 0, sy: 0 };
    game.simRng = NW.rngFrom(game.settings.seed || "nodewars", "simulation");
    if (NW.renderBackgroundLayer) NW.renderBackgroundLayer();
    addEvent("match", null, "对局开始");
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
    statFor(faction)[key] += value;
  }

  function recordLoss(owner, amount) {
    addStat(owner, "lost", amount);
  }

  function recordKill(owner, amount) {
    addStat(owner, "killed", amount);
  }

  function recordCapture(owner) {
    addStat(owner, "captures", 1);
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
    if (target.owner === faction) return true;
    for (const id of target.adj) {
      if (game.castles[id].owner === faction) return true;
    }
    for (const c of game.castles) {
      if (c.owner !== faction || c.special !== "watch") continue;
      for (const id of c.adj) {
        if (id === target.id) return true;
        for (const next of game.castles[id].adj) if (next === target.id) return true;
      }
    }
    return false;
  }

  function canAttack(source, target) {
    if (!source || !target || source === target) return false;
    if (sameTeam(source.owner, target.owner)) return false;
    if (game.settings.attackRange === "adjacent") return source.adj.has(target.id);
    return inView(source.owner, target) && !!NW.findRoadPath(source, target);
  }

  function sendArmy(source, target, ratio) {
    if (!source || !target || source === target) return false;
    if (!canAttack(source, target)) return false;

    const pathIds = NW.findRoadPath(source, target);
    if (!pathIds || pathIds.length < 2) return false;

    const count = Math.floor(source.troops * ratio);
    if (count < 1) return false;

    const points = NW.buildPathPoints(pathIds);
    if (points.length < 2) return false;

    source.troops -= count;
    addStat(source.owner, "sent", count);
    const site = source.special ? CONFIG.specialSites[source.special] : null;
    game.dispatches.push(new NW.Dispatch({
      owner: source.owner,
      source,
      target,
      count,
      points,
      pathIds,
      interval: source.special === "barracks" && site ? CONFIG.dispatchInterval * (1 - site.deploy) : CONFIG.dispatchInterval,
    }));
    return true;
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
    if (army.count < 1) return;

    if (sameTeam(t.owner, army.owner)) {
      t.troops += army.count;
    } else if (army.count > t.troops) {
      const defender = t.owner;
      recordLoss(defender, t.troops);
      recordKill(army.owner, t.troops);
      t.owner = army.owner;
      t.troops = army.count - t.troops;
      recordCapture(army.owner);
      addEvent("capture", army.owner, `${NW.factionResultLabel(army.owner)} 占领了城池 ${t.id + 1}`);
    } else {
      recordLoss(army.owner, army.count);
      recordKill(t.owner, army.count);
      t.troops -= army.count;
    }
  }

  function combatLoss(aCount, bCount, base, scale, dt) {
    if (aCount < 0.5 || bCount < 0.5) return Math.min(aCount, bCount);
    return Math.min(aCount, bCount, (base + Math.min(aCount, bCount) * scale) * dt);
  }

  function occupyCastleFromArmy(army, castle) {
    const previousOwner = castle.owner;
    castle.owner = army.owner;
    if (previousOwner !== army.owner) {
      recordCapture(army.owner);
      addEvent("capture", army.owner, `${NW.factionResultLabel(army.owner)} 占领了城池 ${castle.id + 1}`);
    }

    if (castle.id === army.target.id) {
      castle.troops = Math.max(0, army.count);
      army.count = 0;
      army.dead = true;
      army.arrived = true;
      army.siegeCastleId = null;
      return;
    }

    const reserve = Math.min(
      army.count,
      Math.max(1, Math.ceil(army.count * CONFIG.transitGarrisonRatio))
    );
    castle.troops = reserve;
    army.count -= reserve;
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
        castle.troops += army.count;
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
        castle.troops += army.count;
        army.count = 0;
        army.dead = true;
        army.arrived = true;
      } else {
        army.siegeCastleId = null;
        army.nodeReached = null;
      }
      return;
    }

    if (castle.troops < 0.5) {
      occupyCastleFromArmy(army, castle);
      return;
    }

    const defender = castle.owner;
    const site = castle.special ? CONFIG.specialSites[castle.special] : null;
    const defense = site ? site.defense : 0;
    const loss = combatLoss(army.count, castle.troops, CONFIG.siegeBaseDps, CONFIG.siegeScaleDps, dt);
    army.count -= loss;
    castle.troops -= loss * (1 - defense);
    recordLoss(army.owner, loss);
    recordKill(defender, loss);
    recordLoss(defender, loss * (1 - defense));
    recordKill(army.owner, loss * (1 - defense));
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
      castle.troops = Math.max(0, castle.troops);
      return;
    }

    if (castle.troops < 0.5) {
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

      eachNearbyArmy(spatial, z.x, z.y, r, (armyIndex) => {
        const a = game.armies[armyIndex];
        if (a.dead || a.arrived || a.count < 0.5) return;
        const dx = a.x - z.x;
        const dy = a.y - z.y;
        if (dx * dx + dy * dy > r2) return;
        members.push(a);
        totals.set(a.owner, (totals.get(a.owner) || 0) + a.count);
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
        let enemyTotal = 0;
        totals.forEach((total, owner) => {
          if (!sameTeam(owner, a.owner)) enemyTotal += total;
        });
        if (enemyTotal <= 0) continue;
        const loss = combatLoss(a.count, enemyTotal, CONFIG.skirmishBaseDps, CONFIG.skirmishScaleDps, dt);
        a.count -= loss;
        recordLoss(a.owner, loss);
        totals.forEach((total, owner) => {
          if (!sameTeam(owner, a.owner) && enemyTotal > 0) recordKill(owner, loss * (total / enemyTotal));
        });
        a.hold = Math.max(a.hold, CONFIG.skirmishHold);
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

      const total = existing.count + army.count;
      existing.x = (existing.x * existing.count + army.x * army.count) / total;
      existing.y = (existing.y * existing.count + army.y * army.count) / total;
      existing.count = total;
      existing.hold = Math.max(existing.hold, army.hold);
      existing.lane = (existing.lane + army.lane) * 0.5;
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
    game.elapsed += dt;

    for (const c of game.castles) {
      const before = c.troops;
      c.produce(dt);
      addStat(c.owner, "produced", c.troops - before);
    }
    applyShrineAuras(dt);

    for (let i = game.dispatches.length - 1; i >= 0; i--) {
      if (game.dispatches[i].update(dt)) game.dispatches.splice(i, 1);
    }

    for (const a of game.armies) resolveCastleSiege(a, dt);
    for (const a of game.armies) a.update(dt);
    for (const a of game.armies) handleCastleNode(a);
    mergeFriendlyArmies();
    resolveBattleZones(dt);

    let write = 0;
    for (let read = 0; read < game.armies.length; read++) {
      const a = game.armies[read];
      if (a.dead || a.count < 0.5) {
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

    game.aiTimer -= dt;
    if (game.aiTimer <= 0) {
      const p = CONFIG.difficulty[game.settings.difficulty];
      for (const f of activeFactions()) {
        if (isAiFaction(f)) autoUpgrade(f, p);
        if (isAiFaction(f)) NW.runAI(f, p);
      }
      game.aiTimer = p.minInterval + game.simRng() * (p.maxInterval - p.minInterval);
    }

    checkVictory();
    updateStatsPeaks();
  }

  function upgradeCost(castle) {
    if (!castle || castle.level >= 3) return Infinity;
    const base = CONFIG.castleUpgradeCosts[castle.level + 1] || Infinity;
    const site = castle.special ? CONFIG.specialSites[castle.special] : null;
    return Math.ceil(base * (1 - (site && site.upgradeDiscount ? site.upgradeDiscount : 0)));
  }

  function canUpgradeCastle(castle, faction) {
    if (!castle || castle.owner !== faction || castle.level >= 3) return false;
    return castle.troops >= upgradeCost(castle);
  }

  function upgradeCastle(castle, faction) {
    if (!canUpgradeCastle(castle, faction)) return false;
    const cost = upgradeCost(castle);
    castle.troops -= cost;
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
        if (!target || target.owner !== c.owner || target.troops >= target.maxTroops) continue;
        const before = target.troops;
        target.troops = Math.min(target.maxTroops, target.troops + site.aura * dt);
        addStat(target.owner, "produced", target.troops - before);
      }
    }
  }

  function autoUpgrade(faction, params) {
    const candidates = game.castles
      .filter((c) => c.owner === faction && c.level < 3)
      .sort((a, b) => {
        const av = (a.special ? 60 : 0) + a.adj.size * 12 + a.troops;
        const bv = (b.special ? 60 : 0) + b.adj.size * 12 + b.troops;
        return bv - av;
      });

    for (const c of candidates) {
      const cost = upgradeCost(c);
      if (c.troops >= cost + CONFIG.aiUpgradeReserve) {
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
    for (const c of game.castles) c._vis = c.owner === viewerFaction;
    for (const c of game.castles) {
      if (c.owner !== viewerFaction) continue;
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
      if (c.owner === faction) { castles++; troops += c.troops; }
    }
    for (const a of game.armies) if (a.owner === faction) troops += a.count;
    for (const d of game.dispatches) if (d.owner === faction) troops += d.remaining;
    return { castles, troops: Math.floor(troops) };
  }

  function incomingTroops(target, owner) {
    let troops = 0;
    for (const a of game.armies) {
      if (!target || !a.target || a.dead || a.arrived) continue;
      if (a.target.id === target.id && (owner === undefined || a.owner === owner)) troops += a.count;
    }
    for (const d of game.dispatches) {
      if (!target || !d.target) continue;
      if (d.target.id === target.id && (owner === undefined || d.owner === owner)) troops += d.remaining;
    }
    return troops;
  }

  function hostileIncomingTroops(target, faction) {
    let troops = 0;
    for (const a of game.armies) {
      if (!target || !a.target || a.dead || a.arrived) continue;
      if (a.target.id === target.id && !sameTeam(a.owner, faction)) troops += a.count;
    }
    for (const d of game.dispatches) {
      if (!target || !d.target) continue;
      if (d.target.id === target.id && !sameTeam(d.owner, faction)) troops += d.remaining;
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
  NW.inView = inView;
  NW.canAttack = canAttack;
  NW.sendArmy = sendArmy;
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
