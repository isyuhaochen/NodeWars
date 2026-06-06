(function () {
  "use strict";

  const NW = window.NodeWars;
  const CONFIG = NW.CONFIG;

  function finiteOr(value, fallback) {
    return Number.isFinite(value) ? value : fallback;
  }

  const UNIT_KEYS = ["shield", "cavalry", "archer"];

  function unitTotal(units) {
    if (!units) return 0;
    return UNIT_KEYS.reduce((sum, key) => sum + Math.max(0, finiteOr(units[key], 0)), 0);
  }

  function normalizeUnits(units, total, fallbackType) {
    const result = { shield: 0, cavalry: 0, archer: 0 };
    const targetTotal = Math.max(0, finiteOr(total, 0));
    if (units) {
      for (const key of UNIT_KEYS) result[key] = Math.max(0, finiteOr(units[key], 0));
    }
    const current = unitTotal(result);
    if (current <= 0) {
      result[fallbackType || "shield"] = targetTotal;
      return result;
    }
    if (Math.abs(current - targetTotal) > 0.001) {
      const scale = targetTotal / current;
      for (const key of UNIT_KEYS) result[key] *= scale;
    }
    return result;
  }

  function normalizeMix(mix) {
    const result = { shield: 0, cavalry: 0, archer: 0 };
    if (mix) {
      for (const key of UNIT_KEYS) result[key] = Math.max(0, finiteOr(mix[key], 0));
    }
    const total = unitTotal(result);
    if (total <= 0) {
      result.shield = 1;
      return result;
    }
    for (const key of UNIT_KEYS) result[key] /= total;
    return result;
  }

  function addUnits(entity, units) {
    entity.units = normalizeUnits(entity.units, finiteOr(entity.troops !== undefined ? entity.troops : entity.count, 0), "shield");
    for (const key of UNIT_KEYS) entity.units[key] += Math.max(0, finiteOr(units && units[key], 0));
    const total = unitTotal(entity.units);
    if (entity.troops !== undefined) entity.troops = total;
    else entity.count = total;
  }

  function removeUnits(entity, amount) {
    const field = entity.troops !== undefined ? "troops" : "count";
    const total = Math.max(0, finiteOr(entity[field], 0));
    const loss = Math.min(total, Math.max(0, finiteOr(amount, 0)));
    entity.units = normalizeUnits(entity.units, total, "shield");
    if (loss <= 0 || total <= 0) return { shield: 0, cavalry: 0, archer: 0 };
    const removed = { shield: 0, cavalry: 0, archer: 0 };
    for (const key of UNIT_KEYS) {
      removed[key] = entity.units[key] * (loss / total);
      entity.units[key] = Math.max(0, entity.units[key] - removed[key]);
    }
    entity[field] = unitTotal(entity.units);
    return removed;
  }

  function takeUnits(entity, amount) {
    const before = entity.troops !== undefined ? entity.troops : entity.count;
    const total = Math.max(0, finiteOr(before, 0));
    const take = Math.min(total, Math.max(0, finiteOr(amount, 0)));
    entity.units = normalizeUnits(entity.units, total, "shield");
    const result = { shield: 0, cavalry: 0, archer: 0 };
    if (take <= 0 || total <= 0) return result;
    for (const key of UNIT_KEYS) {
      result[key] = entity.units[key] * (take / total);
      entity.units[key] = Math.max(0, entity.units[key] - result[key]);
    }
    if (entity.troops !== undefined) entity.troops = unitTotal(entity.units);
    else entity.count = unitTotal(entity.units);
    return result;
  }

  function unitPower(units, context, enemyUnits) {
    const own = normalizeUnits(units, unitTotal(units), "shield");
    const enemyArchers = Math.max(0, finiteOr(enemyUnits && enemyUnits.archer, 0));
    let power = 0;
    power += own.shield * (enemyArchers > 0 ? 2 : 1);
    power += own.cavalry * (context === "field" ? 2 : 1);
    power += own.archer * (context === "castle" ? 2 : 1);
    return power;
  }

  function unitSpeedMultiplier(units) {
    const total = unitTotal(units);
    if (total <= 0) return 1;
    const normalized = normalizeUnits(units, total, "shield");
    const speeds = CONFIG.unitSpeed || {};
    let speed = 0;
    for (const key of UNIT_KEYS) speed += normalized[key] * finiteOr(speeds[key], 1);
    return Math.max(0.1, speed / total);
  }

  function unitSummary(units) {
    const normalized = normalizeUnits(units, unitTotal(units), "shield");
    return UNIT_KEYS
      .filter((key) => normalized[key] >= 0.5)
      .map((key) => `${CONFIG.unitTypes[key].label}${Math.floor(normalized[key])}`)
      .join(" ");
  }

  class Castle {
    constructor(opts) {
      this.id = opts.id;
      this.owner = opts.owner;
      this.troops = Math.max(0, finiteOr(opts.troops, 0));
      this.units = normalizeUnits(opts.units, this.troops, opts.productionType || "shield");
      this.productionMix = normalizeMix(opts.productionMix || { shield: 1 });
      this.level = Math.max(1, Math.min(CONFIG.maxCastleLevel || 4, finiteOr(opts.level, 1)));
      this.special = opts.special || null;
      this.x = opts.x;
      this.y = opts.y;
      this.adj = new Set();
      this._vis = true;
    }

    get radius() {
      const game = NW.game;
      const count = game ? (game.castles.length || game.settings.castleCount || 0) : 0;
      const dense = Math.max(0, Math.min(1, (count - 70) / 130));
      return Math.max(12, (16 + this.level * 4) * (1 - dense * 0.34));
    }

    get production() {
      const base = CONFIG.production[this.level] || 1;
      const site = this.special ? CONFIG.specialSites[this.special] : null;
      return site ? base * (1 + site.production) : base;
    }

    get productionCap() {
      const base = CONFIG.maxTroops[this.level] || 40;
      const site = this.special ? CONFIG.specialSites[this.special] : null;
      return base + (site ? site.capacity : 0);
    }

    get maxTroops() {
      return this.productionCap;
    }

    get garrisonCap() {
      return Infinity;
    }

    produce(dt) {
      if (this.owner === "neutral") return;
      if (!Number.isFinite(dt) || dt <= 0) return;
      if (!Number.isFinite(this.troops) || this.troops < 0) this.troops = 0;
      this.units = normalizeUnits(this.units, this.troops, "shield");
      if (this.troops < this.productionCap) {
        const gain = Math.min(this.productionCap - this.troops, finiteOr(this.production, 0) * dt);
        const mix = normalizeMix(this.productionMix);
        addUnits(this, {
          shield: gain * mix.shield,
          cavalry: gain * mix.cavalry,
          archer: gain * mix.archer,
        });
      }
    }
  }

  class Army {
    constructor(opts) {
      this.init(opts);
    }

    init(opts) {
      const rng = opts.rng || Math.random;
      this.owner = opts.owner;
      this.count = Math.max(0, finiteOr(opts.count, 0));
      this.units = normalizeUnits(opts.units, this.count, "shield");
      this.target = opts.target;
      this.pathIds = opts.pathIds || [];
      this.pathKey = this.pathIds.join(">");
      this.points = opts.points.map((p) => ({ x: p.x, y: p.y, nodeId: p.nodeId }));
      this.segment = 0;
      this.x = this.points[0].x;
      this.y = this.points[0].y;
      this.arrived = false;
      this.dead = false;
      this.nodeReached = null;
      this.siegeCastleId = null;
      this.hold = 0;
      this.speed = finiteOr(CONFIG.armySpeed, 56);
      this.lane = (finiteOr(rng(), 0.5) - 0.5) * 10;
      this.updateSegmentCache();
      return this;
    }

    updateSegmentCache() {
      const a = this.points[Math.min(this.segment, this.points.length - 1)];
      const b = this.points[Math.min(this.segment + 1, this.points.length - 1)] || a;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1;
      this.dirx = dx / d;
      this.diry = dy / d;
      this.normx = -dy / d;
      this.normy = dx / d;
      this._angle = Math.atan2(dy, dx);
      return { a, b };
    }

    get currentSegment() {
      const a = this.points[Math.min(this.segment, this.points.length - 1)];
      const b = this.points[Math.min(this.segment + 1, this.points.length - 1)] || a;
      return { a, b };
    }

    get angle() {
      return this._angle;
    }

    get rx() {
      return this.x + this.normx * this.lane;
    }

    get ry() {
      return this.y + this.normy * this.lane;
    }

    normal() {
      return { x: this.normx, y: this.normy };
    }

    update(dt) {
      if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(this.count) || !Number.isFinite(this.x) || !Number.isFinite(this.y)) {
        this.dead = true;
        return;
      }
      this.nodeReached = null;
      if (this.dead || this.arrived || this.siegeCastleId !== null) return;
      if (this.hold > 0) {
        this.hold = Math.max(0, this.hold - dt);
        return;
      }

      let remaining = this.speed * unitSpeedMultiplier(this.units) * dt;

      while (remaining > 0 && this.segment < this.points.length - 1) {
        const next = this.points[this.segment + 1];
        const dx = next.x - this.x;
        const dy = next.y - this.y;
        const d = Math.hypot(dx, dy);

        if (d < 0.001) {
          this.segment++;
          this.updateSegmentCache();
          continue;
        }

        if (remaining >= d) {
          this.x = next.x;
          this.y = next.y;
          this.segment++;
          this.updateSegmentCache();
          if (next.nodeId !== undefined && next.nodeId !== this.pathIds[0]) {
            this.nodeReached = next.nodeId;
            return;
          }
          remaining -= d;
        } else {
          const k = remaining / d;
          this.x += dx * k;
          this.y += dy * k;
          remaining = 0;
        }
      }

      if (this.segment >= this.points.length - 1) {
        this.arrived = true;
        this.x = this.target.x;
        this.y = this.target.y;
      }
    }
  }

  class Dispatch {
    constructor(opts) {
      this.owner = opts.owner;
      this.source = opts.source;
      this.target = opts.target;
      this.pathIds = opts.pathIds;
      this.points = opts.points;
      this.remaining = Math.max(0, finiteOr(opts.count, 0));
      this.units = normalizeUnits(opts.units, this.remaining, "shield");
      this.pulseSize = Math.max(1, Math.ceil(this.remaining / Math.max(1, finiteOr(CONFIG.dispatchSquads, 10))));
      this.interval = Math.max(0.01, finiteOr(opts.interval || CONFIG.dispatchInterval, CONFIG.dispatchInterval || 0.14));
      this.timer = 0;
    }

    update(dt) {
      const game = NW.game;
      if (!Number.isFinite(dt) || dt <= 0 || !Number.isFinite(this.remaining) || this.remaining <= 0) return true;
      if (!Number.isFinite(this.pulseSize) || this.pulseSize <= 0 || !Number.isFinite(this.interval) || this.interval <= 0) return true;
      if (!this.target || !Array.isArray(this.points) || this.points.length < 2) return true;
      if (this.remaining <= 0) return true;
      this.timer -= dt;

      while (this.timer <= 0 && this.remaining > 0) {
        const size = Math.min(this.pulseSize, this.remaining);
        const units = { shield: 0, cavalry: 0, archer: 0 };
        const total = Math.max(1, finiteOr(this.remaining, 0));
        for (const key of UNIT_KEYS) {
          units[key] = Math.max(0, finiteOr(this.units[key], 0)) * (size / total);
          this.units[key] = Math.max(0, finiteOr(this.units[key], 0) - units[key]);
        }
        this.remaining -= size;
        game.armies.push(NW.acquireArmy({
          owner: this.owner,
          count: size,
          units,
          target: this.target,
          points: this.points,
          pathIds: this.pathIds,
          rng: game.simRng,
        }));
        this.timer += this.interval;
      }

      return this.remaining <= 0;
    }
  }

  function acquireArmy(opts) {
    const game = NW.game;
    const army = game.armyPool.pop();
    return army ? army.init(opts) : new Army(opts);
  }

  function releaseArmy(army) {
    const game = NW.game;
    if (game.armyPool.length >= 600) return;
    army.dead = true;
    army.points = [];
    army.pathIds = [];
    army.target = null;
    game.armyPool.push(army);
  }

  NW.Castle = Castle;
  NW.Army = Army;
  NW.Dispatch = Dispatch;
  NW.UNIT_KEYS = UNIT_KEYS;
  NW.unitTotal = unitTotal;
  NW.normalizeUnits = normalizeUnits;
  NW.normalizeMix = normalizeMix;
  NW.addUnits = addUnits;
  NW.removeUnits = removeUnits;
  NW.takeUnits = takeUnits;
  NW.unitPower = unitPower;
  NW.unitSpeedMultiplier = unitSpeedMultiplier;
  NW.unitSummary = unitSummary;
  NW.acquireArmy = acquireArmy;
  NW.releaseArmy = releaseArmy;
})();
